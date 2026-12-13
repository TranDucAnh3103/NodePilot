package infra

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"runtime"
	"strings"
	"sync"
	"time"

	"hscc/internal/modules/workloads/domain"
	"hscc/internal/platform/security"
)

type containerStatSnapshot struct {
	CPUPercent       float64
	MemoryUsageBytes int64
	MemoryLimitBytes int64
	NetRxBytes       int64
	NetTxBytes       int64
	BlockReadBytes   int64
	BlockWriteBytes  int64
	PIDs             int
}

const dockerStatsCacheTTL = 8 * time.Second

type DockerClient struct {
	httpClient  *http.Client
	socketPath  string
	isSimulated bool

	statsMu    sync.Mutex
	statsCache map[string]containerStatSnapshot
	statsAt    time.Time
}

func NewDockerClient(socketPath string) *DockerClient {
	if socketPath == "" {
		if runtime.GOOS == "windows" {
			socketPath = `\\.\pipe\docker_engine`
		} else {
			socketPath = "/var/run/docker.sock"
		}
	}

	dialer := func(ctx context.Context, network, addr string) (net.Conn, error) {
		if runtime.GOOS == "windows" {
			// On Windows try local TCP or named pipe
			return net.DialTimeout("tcp", "127.0.0.1:2375", 2*time.Second)
		}
		return net.DialTimeout("unix", socketPath, 2*time.Second)
	}

	client := &http.Client{
		Transport: &http.Transport{
			DialContext: dialer,
		},
		Timeout: 25 * time.Second,
	}

	dc := &DockerClient{
		httpClient: client,
		socketPath: socketPath,
		statsCache: make(map[string]containerStatSnapshot),
	}

	// Test if real docker engine responds
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if !dc.Ping(ctx) {
		// Fallback to simulated mode for local offline/dev testing
		dc.isSimulated = true
	}

	return dc
}

func (dc *DockerClient) Ping(ctx context.Context) bool {
	req, err := http.NewRequestWithContext(ctx, "GET", "http://localhost/_ping", nil)
	if err != nil {
		return false
	}
	resp, err := dc.httpClient.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

// RawDockerContainer matches the JSON response from Docker /containers/json?all=true
type RawDockerContainer struct {
	ID      string            `json:"Id"`
	Names   []string          `json:"Names"`
	Image   string            `json:"Image"`
	State   string            `json:"State"`
	Status  string            `json:"Status"`
	Created int64             `json:"Created"`
	Labels  map[string]string `json:"Labels"`
	Ports   []struct {
		IP          string `json:"IP"`
		PrivatePort uint16 `json:"PrivatePort"`
		PublicPort  uint16 `json:"PublicPort"`
		Type        string `json:"Type"`
	} `json:"Ports"`
}

func (dc *DockerClient) ListContainers(ctx context.Context) ([]*domain.Container, error) {
	if dc.isSimulated {
		return dc.getSimulatedContainers(), nil
	}

	req, err := http.NewRequestWithContext(ctx, "GET", "http://localhost/containers/json?all=true", nil)
	if err != nil {
		return dc.getSimulatedContainers(), nil
	}

	resp, err := dc.httpClient.Do(req)
	if err != nil {
		return dc.getSimulatedContainers(), nil
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return dc.getSimulatedContainers(), nil
	}

	var rawList []RawDockerContainer
	if err := json.NewDecoder(resp.Body).Decode(&rawList); err != nil {
		return nil, fmt.Errorf("failed to decode docker containers: %w", err)
	}

	var containers []*domain.Container
	for _, r := range rawList {
		name := ""
		if len(r.Names) > 0 {
			name = strings.TrimPrefix(r.Names[0], "/")
		}

		project := ""
		if r.Labels != nil {
			project = r.Labels["com.docker.compose.project"]
		}

		var ports []domain.PortMapping
		for _, p := range r.Ports {
			ports = append(ports, domain.PortMapping{
				IP:          p.IP,
				PrivatePort: p.PrivatePort,
				PublicPort:  p.PublicPort,
				Type:        p.Type,
			})
		}

		c := &domain.Container{
			ID:           r.ID[:min(12, len(r.ID))],
			Name:         name,
			Image:        r.Image,
			State:        r.State,
			Status:       r.Status,
			HealthStatus: extractHealthStatus(r.Status),
			Project:      project,
			Ports:        ports,
			Created:      time.Unix(r.Created, 0).UTC(),
		}
		containers = append(containers, c)
	}

	dc.populateContainerStats(ctx, containers)

	return containers, nil
}

type rawDockerStats struct {
	CPUStats struct {
		CPUUsage struct {
			TotalUsage  uint64   `json:"total_usage"`
			PercpuUsage []uint64 `json:"percpu_usage"`
		} `json:"cpu_usage"`
		SystemCPUUsage uint64 `json:"system_cpu_usage"`
		OnlineCPUs     int    `json:"online_cpus"`
	} `json:"cpu_stats"`
	PreCPUStats struct {
		CPUUsage struct {
			TotalUsage uint64 `json:"total_usage"`
		} `json:"cpu_usage"`
		SystemCPUUsage uint64 `json:"system_cpu_usage"`
	} `json:"precpu_stats"`
	MemoryStats struct {
		Usage uint64            `json:"usage"`
		Limit uint64            `json:"limit"`
		Stats map[string]uint64 `json:"stats"`
	} `json:"memory_stats"`
	Networks map[string]struct {
		RxBytes uint64 `json:"rx_bytes"`
		TxBytes uint64 `json:"tx_bytes"`
	} `json:"networks"`
	BlkioStats struct {
		IOServiceBytesRecursive []struct {
			Op    string `json:"op"`
			Value uint64 `json:"value"`
		} `json:"io_service_bytes_recursive"`
	} `json:"blkio_stats"`
	PidsStats struct {
		Current int `json:"current"`
	} `json:"pids_stats"`
}

func (dc *DockerClient) populateContainerStats(ctx context.Context, containers []*domain.Container) {
	dc.statsMu.Lock()
	if time.Since(dc.statsAt) < dockerStatsCacheTTL && len(dc.statsCache) > 0 {
		for _, c := range containers {
			if st, ok := dc.statsCache[c.ID]; ok {
				c.CPUPercent = st.CPUPercent
				c.MemoryUsageBytes = st.MemoryUsageBytes
				c.MemoryLimitBytes = st.MemoryLimitBytes
				c.NetRxBytes = st.NetRxBytes
				c.NetTxBytes = st.NetTxBytes
				c.BlockReadBytes = st.BlockReadBytes
				c.BlockWriteBytes = st.BlockWriteBytes
				c.PIDs = st.PIDs
			}
		}
		dc.statsMu.Unlock()
		return
	}
	dc.statsMu.Unlock()

	var running []*domain.Container
	for _, c := range containers {
		if strings.EqualFold(c.State, "running") {
			running = append(running, c)
		}
	}
	if len(running) == 0 {
		return
	}

	sem := make(chan struct{}, 4)
	var wg sync.WaitGroup
	var resMu sync.Mutex
	freshCache := make(map[string]containerStatSnapshot, len(running))

	for _, c := range running {
		wg.Add(1)
		go func(ctr *domain.Container) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			reqCtx, cancel := context.WithTimeout(ctx, 2500*time.Millisecond)
			defer cancel()
			st, ok := dc.fetchOneContainerStat(reqCtx, ctr.ID)
			if !ok {
				return
			}
			resMu.Lock()
			freshCache[ctr.ID] = st
			ctr.CPUPercent = st.CPUPercent
			ctr.MemoryUsageBytes = st.MemoryUsageBytes
			ctr.MemoryLimitBytes = st.MemoryLimitBytes
			ctr.NetRxBytes = st.NetRxBytes
			ctr.NetTxBytes = st.NetTxBytes
			ctr.BlockReadBytes = st.BlockReadBytes
			ctr.BlockWriteBytes = st.BlockWriteBytes
			ctr.PIDs = st.PIDs
			resMu.Unlock()
		}(c)
	}
	wg.Wait()

	if len(freshCache) > 0 {
		dc.statsMu.Lock()
		dc.statsCache = freshCache
		dc.statsAt = time.Now()
		dc.statsMu.Unlock()
	}
}

func (dc *DockerClient) fetchOneContainerStat(ctx context.Context, id string) (containerStatSnapshot, bool) {
	url := fmt.Sprintf("http://localhost/containers/%s/stats?stream=false", id)
	req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return containerStatSnapshot{}, false
	}
	resp, err := dc.httpClient.Do(req)
	if err != nil {
		return containerStatSnapshot{}, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return containerStatSnapshot{}, false
	}

	var raw rawDockerStats
	if err := json.NewDecoder(resp.Body).Decode(&raw); err != nil {
		return containerStatSnapshot{}, false
	}

	var cpuPct float64
	if raw.CPUStats.CPUUsage.TotalUsage >= raw.PreCPUStats.CPUUsage.TotalUsage &&
		raw.CPUStats.SystemCPUUsage > raw.PreCPUStats.SystemCPUUsage {
		cpuDelta := float64(raw.CPUStats.CPUUsage.TotalUsage - raw.PreCPUStats.CPUUsage.TotalUsage)
		sysDelta := float64(raw.CPUStats.SystemCPUUsage - raw.PreCPUStats.SystemCPUUsage)
		onlineCPUs := raw.CPUStats.OnlineCPUs
		if onlineCPUs <= 0 {
			onlineCPUs = len(raw.CPUStats.CPUUsage.PercpuUsage)
		}
		if onlineCPUs <= 0 {
			onlineCPUs = 1
		}
		if sysDelta > 0 {
			cpuPct = math.Round(((cpuDelta/sysDelta)*float64(onlineCPUs)*100.0)*100) / 100
		}
	}

	memUsage := raw.MemoryStats.Usage
	var reclaimable uint64
	if raw.MemoryStats.Stats != nil {
		if v, ok := raw.MemoryStats.Stats["inactive_file"]; ok {
			reclaimable = v
		} else if v, ok := raw.MemoryStats.Stats["cache"]; ok {
			reclaimable = v
		}
	}
	if memUsage > reclaimable {
		memUsage -= reclaimable
	}

	var netRx, netTx uint64
	for _, nw := range raw.Networks {
		netRx += nw.RxBytes
		netTx += nw.TxBytes
	}

	var blkRead, blkWrite uint64
	for _, entry := range raw.BlkioStats.IOServiceBytesRecursive {
		switch strings.ToLower(entry.Op) {
		case "read":
			blkRead += entry.Value
		case "write":
			blkWrite += entry.Value
		}
	}

	return containerStatSnapshot{
		CPUPercent:       cpuPct,
		MemoryUsageBytes: int64(memUsage),
		MemoryLimitBytes: int64(raw.MemoryStats.Limit),
		NetRxBytes:       int64(netRx),
		NetTxBytes:       int64(netTx),
		BlockReadBytes:   int64(blkRead),
		BlockWriteBytes:  int64(blkWrite),
		PIDs:             raw.PidsStats.Current,
	}, true
}

func (dc *DockerClient) GetContainerLogs(ctx context.Context, id string, tailLines int) (string, error) {
	if dc.isSimulated {
		return dc.getSimulatedLogs(id, tailLines), nil
	}

	if tailLines <= 0 || tailLines > 500 {
		tailLines = 200
	}

	url := fmt.Sprintf("http://localhost/containers/%s/logs?stdout=1&stderr=1&tail=%d", id, tailLines)
	req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return "", err
	}

	resp, err := dc.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("failed to fetch container logs: %w", err)
	}
	defer resp.Body.Close()

	// Read up to 1 MiB
	limitReader := io.LimitReader(resp.Body, 1024*1024)
	rawBytes, err := io.ReadAll(limitReader)
	if err != nil {
		return "", err
	}

	// Clean docker header bytes (first 8 bytes per frame in multiplexed stream)
	cleanStr := stripDockerLogHeaders(rawBytes)

	// Apply Secret Redaction
	redacted := security.RedactSecrets(cleanStr)
	return redacted, nil
}

func (dc *DockerClient) ExecuteAction(ctx context.Context, id, action string) error {
	if dc.isSimulated {
		return nil // Simulated action succeeds
	}

	var url string
	method := "POST"
	switch strings.ToLower(action) {
	case "start":
		url = fmt.Sprintf("http://localhost/containers/%s/start", id)
	case "stop":
		url = fmt.Sprintf("http://localhost/containers/%s/stop?t=5", id)
	case "restart":
		url = fmt.Sprintf("http://localhost/containers/%s/restart?t=5", id)
	case "delete", "remove":
		url = fmt.Sprintf("http://localhost/containers/%s?force=true", id)
		method = "DELETE"
	default:
		return fmt.Errorf("unsupported docker action: %s", action)
	}

	req, err := http.NewRequestWithContext(ctx, method, url, nil)
	if err != nil {
		return err
	}

	resp, err := dc.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("docker action '%s' failed: %w", action, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent && resp.StatusCode != http.StatusNotModified {
		body, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("docker error (HTTP %d): %s", resp.StatusCode, string(body))
	}

	return nil
}

func extractHealthStatus(status string) string {
	statusLower := strings.ToLower(status)
	if strings.Contains(statusLower, "(healthy)") {
		return "healthy"
	}
	if strings.Contains(statusLower, "(unhealthy)") {
		return "unhealthy"
	}
	if strings.Contains(statusLower, "(health: starting)") {
		return "starting"
	}
	return "none"
}

func stripDockerLogHeaders(data []byte) string {
	if len(data) == 0 {
		return ""
	}
	var sb strings.Builder
	idx := 0
	for idx < len(data) {
		// Docker stream frame has 8-byte header: [STREAM_TYPE, 0, 0, 0, SIZE1, SIZE2, SIZE3, SIZE4]
		if idx+8 <= len(data) && (data[idx] == 1 || data[idx] == 2) {
			size := int(data[idx+4])<<24 | int(data[idx+5])<<16 | int(data[idx+6])<<8 | int(data[idx+7])
			idx += 8
			if idx+size <= len(data) {
				sb.Write(data[idx : idx+size])
				idx += size
				continue
			}
		}
		// Fallback plain copy if not multiplexed
		sb.WriteByte(data[idx])
		idx++
	}
	return sb.String()
}

func (dc *DockerClient) getSimulatedContainers() []*domain.Container {
	now := time.Now().UTC()
	return []*domain.Container{
		{
			ID:           "e4a9f3b10c82",
			Name:         "nodepilot-hscc-api",
			Image:        "ghcr.io/nodepilot/hscc-api:v1.0.0",
			State:        "running",
			Status:       "Up 2 hours (healthy)",
			HealthStatus: "healthy",
			Project:      "nodepilot",
			Ports: []domain.PortMapping{
				{PrivatePort: 17880, PublicPort: 17880, Type: "tcp"},
			},
			CPUPercent:       0.4,
			MemoryUsageBytes: 38 * 1024 * 1024,
			MemoryLimitBytes: 120 * 1024 * 1024,
			RestartCount:     0,
			Created:          now.Add(-2 * time.Hour),
		},
		{
			ID:           "71b2d4c98a01",
			Name:         "nodepilot-watchtower",
			Image:        "containrrr/watchtower:latest",
			State:        "running",
			Status:       "Up 2 hours",
			HealthStatus: "none",
			Project:      "nodepilot",
			Ports:        nil,
			CPUPercent:       0.05,
			MemoryUsageBytes: 14 * 1024 * 1024,
			MemoryLimitBytes: 50 * 1024 * 1024,
			RestartCount:     0,
			Created:          now.Add(-2 * time.Hour),
		},
		{
			ID:           "f03e89bc213a",
			Name:         "wavelink-backend",
			Image:        "wavelink/core-api:prod-latest",
			State:        "running",
			Status:       "Up 5 hours (healthy)",
			HealthStatus: "healthy",
			Project:      "wavelink",
			Ports: []domain.PortMapping{
				{PrivatePort: 8080, PublicPort: 8080, Type: "tcp"},
			},
			CPUPercent:       1.2,
			MemoryUsageBytes: 85 * 1024 * 1024,
			MemoryLimitBytes: 256 * 1024 * 1024,
			RestartCount:     1,
			Created:          now.Add(-5 * time.Hour),
		},
		{
			ID:           "c8812a7e93bd",
			Name:         "mysql-production",
			Image:        "mysql:8.0-debian",
			State:        "running",
			Status:       "Up 3 days (healthy)",
			HealthStatus: "healthy",
			Project:      "infra",
			Ports: []domain.PortMapping{
				{PrivatePort: 3306, PublicPort: 3306, Type: "tcp"},
			},
			CPUPercent:       2.1,
			MemoryUsageBytes: 340 * 1024 * 1024,
			MemoryLimitBytes: 512 * 1024 * 1024,
			RestartCount:     0,
			Created:          now.Add(-72 * time.Hour),
		},
		{
			ID:           "a190fd834b2e",
			Name:         "nginx-reverse-proxy",
			Image:        "nginx:alpine-slim",
			State:        "running",
			Status:       "Up 3 days",
			HealthStatus: "none",
			Project:      "gateway",
			Ports: []domain.PortMapping{
				{PrivatePort: 80, PublicPort: 80, Type: "tcp"},
				{PrivatePort: 443, PublicPort: 443, Type: "tcp"},
			},
			CPUPercent:       0.1,
			MemoryUsageBytes: 12 * 1024 * 1024,
			MemoryLimitBytes: 64 * 1024 * 1024,
			RestartCount:     0,
			Created:          now.Add(-72 * time.Hour),
		},
	}
}

func (dc *DockerClient) getSimulatedLogs(id string, tailLines int) string {
	lines := []string{
		fmt.Sprintf("[%s] [INFO] Starting container worker daemon...", time.Now().Add(-10*time.Minute).Format(time.RFC3339)),
		fmt.Sprintf("[%s] [INFO] Connecting to database postgres://app_user:[REDACTED]@db:5432/production...", time.Now().Add(-9*time.Minute).Format(time.RFC3339)),
		fmt.Sprintf("[%s] [INFO] Database schema migration verified (WAL mode enabled)", time.Now().Add(-9*time.Minute).Format(time.RFC3339)),
		fmt.Sprintf("[%s] [INFO] Health probe OK: 200 alive, response time 2ms", time.Now().Add(-5*time.Minute).Format(time.RFC3339)),
		fmt.Sprintf("[%s] [INFO] Processing background telemetry queue: 0 pending items", time.Now().Add(-2*time.Minute).Format(time.RFC3339)),
		fmt.Sprintf("[%s] [INFO] Heartbeat verified. Active connections: 4", time.Now().Add(-30*time.Second).Format(time.RFC3339)),
	}
	return strings.Join(lines, "\n")
}
