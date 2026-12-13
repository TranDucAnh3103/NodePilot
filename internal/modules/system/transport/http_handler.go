package transport

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gofiber/fiber/v3"
	"hscc/internal/modules/alerts"
	systemInfra "hscc/internal/modules/system/infra"
	"hscc/internal/modules/telemetry"
	"hscc/internal/platform/logging"
)

type SystemHandler struct {
	telemetrySvc  *telemetry.TelemetryService
	updateSvc     *systemInfra.UpdateService
	procCollector *systemInfra.ProcessCollector
	historyStore  *telemetry.HistoryStore
	alertsEngine  *alerts.Engine

	tsMu    sync.Mutex
	tsCache *TailscaleInfo
	tsAt    time.Time
}

func NewSystemHandler(
	telemetrySvc *telemetry.TelemetryService,
	updateSvc *systemInfra.UpdateService,
	procCollector *systemInfra.ProcessCollector,
	historyStore *telemetry.HistoryStore,
	alertsEngine *alerts.Engine,
) *SystemHandler {
	return &SystemHandler{
		telemetrySvc:  telemetrySvc,
		updateSvc:     updateSvc,
		procCollector: procCollector,
		historyStore:  historyStore,
		alertsEngine:  alertsEngine,
	}
}

func (h *SystemHandler) RegisterRoutes(router fiber.Router, authMiddleware fiber.Handler, processesEditMiddleware fiber.Handler) {
	sysGroup := router.Group("/system", authMiddleware)
	sysGroup.Get("/summary", h.Summary)
	sysGroup.Get("/disks", h.Disks)
	sysGroup.Get("/networks", h.Networks)
	sysGroup.Get("/history", h.History)
	sysGroup.Get("/history/series", h.HistorySeries)
	sysGroup.Get("/processes", h.Processes)
	sysGroup.Post("/processes/:pid/kill", processesEditMiddleware, h.KillProcess)
	sysGroup.Get("/power-status", h.PowerStatus)
	sysGroup.Get("/tailscale", h.Tailscale)
	sysGroup.Get("/info", h.ServerInfo)
	sysGroup.Get("/version", h.Version)
	sysGroup.Get("/update/check", h.CheckUpdate)
	sysGroup.Post("/update/trigger", h.TriggerUpdate)

	alertsGroup := router.Group("/alerts", authMiddleware)
	alertsGroup.Get("", h.Alerts)
}

func (h *SystemHandler) PowerStatus(c fiber.Ctx) error {
	st := h.telemetrySvc.Status()
	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data":  st,
		"error": nil,
		"meta":  fiber.Map{"requestId": getReqID(c)},
	})
}

func (h *SystemHandler) Processes(c fiber.Ctx) error {
	sortBy := c.Query("sort", "cpu") // "cpu", "memory", "pid"
	limit, _ := strconv.Atoi(c.Query("limit", "50"))

	procs, err := h.procCollector.ListProcesses(c.Context(), sortBy, limit)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "PROCESSES_FAILED", "message": err.Error()},
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data":  procs,
		"error": nil,
		"meta":  fiber.Map{"requestId": getReqID(c), "count": len(procs)},
	})
}

func (h *SystemHandler) KillProcess(c fiber.Ctx) error {
	role, _ := c.Locals("role").(string)
	user, _ := c.Locals("username").(string)
	if role != "root" && role != "admin" && user != "stephen3103" && user != "tranducanh31032006@gmail.com" && user != "piganh408@gmail.com" {
		return c.Status(fiber.StatusForbidden).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "FORBIDDEN", "message": "Chỉ tài khoản Root mới có quyền dừng tiến trình máy chủ"},
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	pid, err := strconv.Atoi(c.Params("pid"))
	if err != nil || pid <= 1 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "INVALID_PID", "message": "PID không hợp lệ hoặc không thể dừng tiến trình PID 1"},
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	if pid == os.Getpid() {
		return c.Status(fiber.StatusForbidden).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "PROTECTED_PROCESS", "message": "Không thể dừng tiến trình điều khiển HSCC đang chạy"},
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	proc, err := os.FindProcess(pid)
	if err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "PROCESS_NOT_FOUND", "message": "Không tìm thấy tiến trình"},
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	err = proc.Kill()
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "KILL_FAILED", "message": fmt.Sprintf("Không thể dừng tiến trình: %v", err)},
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data":  fiber.Map{"pid": pid, "killed": true},
		"error": nil,
		"meta":  fiber.Map{"requestId": getReqID(c)},
	})
}

func (h *SystemHandler) HistorySeries(c fiber.Ctx) error {
	if h.historyStore == nil {
		return c.Status(fiber.StatusNotImplemented).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "NOT_AVAILABLE", "message": "History store not configured"},
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	metric := c.Query("metric", "cpu.usage")
	scope := c.Query("scope", "host")
	durationStr := c.Query("duration", "24h")
	rng, err := time.ParseDuration(durationStr)
	if err != nil || rng <= 0 {
		rng = 24 * time.Hour
	}

	series, err := h.historyStore.Query(c.Context(), metric, scope, rng, 120)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "QUERY_FAILED", "message": err.Error()},
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data":  series,
		"error": nil,
		"meta":  fiber.Map{"requestId": getReqID(c)},
	})
}

func (h *SystemHandler) Alerts(c fiber.Ctx) error {
	if h.alertsEngine == nil {
		return c.Status(fiber.StatusOK).JSON(fiber.Map{
			"data": fiber.Map{
				"active": []alerts.Alert{},
				"recent": []alerts.Alert{},
			},
			"error": nil,
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	active, recent := h.alertsEngine.Snapshot()
	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data": fiber.Map{
			"active": active,
			"recent": recent,
		},
		"error": nil,
		"meta":  fiber.Map{"requestId": getReqID(c)},
	})
}

func (h *SystemHandler) Version(c fiber.Ctx) error {
	v := h.updateSvc.GetVersionInfo()
	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data":  v,
		"meta":  fiber.Map{"requestId": getReqID(c)},
		"error": nil,
	})
}

func (h *SystemHandler) CheckUpdate(c fiber.Ctx) error {
	updateInfo, err := h.updateSvc.CheckUpdate(c.Context())
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "CHECK_UPDATE_FAILED", "message": err.Error()},
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data":  updateInfo,
		"meta":  fiber.Map{"requestId": getReqID(c)},
		"error": nil,
	})
}

func (h *SystemHandler) TriggerUpdate(c fiber.Ctx) error {
	role, _ := c.Locals("role").(string)
	username, _ := c.Locals("username").(string)
	if !strings.EqualFold(role, "admin") && !strings.EqualFold(role, "root") &&
		username != "stephen3103" && username != "tranducanh31032006@gmail.com" && username != "piganh408@gmail.com" {
		return c.Status(fiber.StatusForbidden).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "FORBIDDEN", "message": "Only root or administrators can trigger system updates"},
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	actorID, _ := c.Locals("username").(string)
	if actorID == "" {
		actorID = "unknown_admin"
	}

	reqID := getReqID(c)
	result, err := h.updateSvc.TriggerUpdate(c.Context(), actorID, reqID)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "TRIGGER_UPDATE_FAILED", "message": err.Error()},
			"meta":  fiber.Map{"requestId": reqID},
		})
	}

	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data":  result,
		"meta":  fiber.Map{"requestId": reqID},
		"error": nil,
	})
}

func (h *SystemHandler) Summary(c fiber.Ctx) error {
	snap, err := h.telemetrySvc.GetSummary()
	if err != nil {
		if errors.Is(err, telemetry.ErrNoSnapshotYet) {
			return c.Status(fiber.StatusServiceUnavailable).JSON(fiber.Map{
				"data":  nil,
				"error": fiber.Map{"code": "WARMING_UP", "message": "System telemetry collector is warming up"},
				"meta":  fiber.Map{"requestId": getReqID(c)},
			})
		}
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "INTERNAL_ERROR", "message": err.Error()},
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data":  snap,
		"meta":  fiber.Map{"requestId": getReqID(c), "stale": snap.Stale},
		"error": nil,
	})
}

func (h *SystemHandler) Disks(c fiber.Ctx) error {
	disks, err := h.telemetrySvc.GetDisks()
	if err != nil {
		return c.Status(fiber.StatusServiceUnavailable).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "METRICS_UNAVAILABLE", "message": err.Error()},
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data":  disks,
		"meta":  fiber.Map{"requestId": getReqID(c)},
		"error": nil,
	})
}

func (h *SystemHandler) Networks(c fiber.Ctx) error {
	nets, err := h.telemetrySvc.GetNetworks()
	if err != nil {
		return c.Status(fiber.StatusServiceUnavailable).JSON(fiber.Map{
			"data":  nil,
			"error": fiber.Map{"code": "METRICS_UNAVAILABLE", "message": err.Error()},
			"meta":  fiber.Map{"requestId": getReqID(c)},
		})
	}

	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data":  nets,
		"meta":  fiber.Map{"requestId": getReqID(c)},
		"error": nil,
	})
}

func (h *SystemHandler) History(c fiber.Ctx) error {
	history := h.telemetrySvc.GetHistory()
	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data":  history,
		"meta":  fiber.Map{"requestId": getReqID(c), "count": len(history)},
		"error": nil,
	})
}

type TailscalePeer struct {
	IP       string `json:"ip"`
	Hostname string `json:"hostname"`
	DNSName  string `json:"dnsName,omitempty"`
	User     string `json:"user"`
	OS       string `json:"os"`
	Status   string `json:"status"`
	Online   bool   `json:"online"`
	Direct   bool   `json:"direct"`
	Relay    string `json:"relay,omitempty"`
	CurAddr  string `json:"curAddr,omitempty"`
	RxBytes  int64  `json:"rxBytes"`
	TxBytes  int64  `json:"txBytes"`
	LastSeen string `json:"lastSeen,omitempty"`
}

type TailscaleInfo struct {
	Connected        bool            `json:"connected"`
	BackendState     string          `json:"backendState,omitempty"`
	Version          string          `json:"version,omitempty"`
	IP               string          `json:"ip"`
	IPv6             string          `json:"ipv6,omitempty"`
	Hostname         string          `json:"hostname"`
	DNSName          string          `json:"dnsName,omitempty"`
	Relay            string          `json:"relay,omitempty"`
	Peers            []TailscalePeer `json:"peers"`
	ActivePeers      int             `json:"activePeers"`
	TotalPeers       int             `json:"totalPeers"`
	TailscaleRxPerSec float64        `json:"tailscaleRxPerSec"`
	TailscaleTxPerSec float64        `json:"tailscaleTxPerSec"`
	TailscaleRxTotal  uint64         `json:"tailscaleRxTotal"`
	TailscaleTxTotal  uint64         `json:"tailscaleTxTotal"`
	RawStatus        string          `json:"rawStatus,omitempty"`
}

type rawTailscaleStatus struct {
	Version      string   `json:"Version"`
	BackendState string   `json:"BackendState"`
	TailscaleIPs []string `json:"TailscaleIPs"`
	Self         struct {
		HostName     string   `json:"HostName"`
		DNSName      string   `json:"DNSName"`
		OS           string   `json:"OS"`
		TailscaleIPs []string `json:"TailscaleIPs"`
		Relay        string   `json:"Relay"`
		Online       bool     `json:"Online"`
	} `json:"Self"`
	Peer map[string]struct {
		HostName     string   `json:"HostName"`
		DNSName      string   `json:"DNSName"`
		OS           string   `json:"OS"`
		UserID       int64    `json:"UserID"`
		TailscaleIPs []string `json:"TailscaleIPs"`
		Relay        string   `json:"Relay"`
		CurAddr      string   `json:"CurAddr"`
		RxBytes      int64    `json:"RxBytes"`
		TxBytes      int64    `json:"TxBytes"`
		Online       bool     `json:"Online"`
		LastSeen     string   `json:"LastSeen"`
	} `json:"Peer"`
	User map[string]struct {
		LoginName   string `json:"LoginName"`
		DisplayName string `json:"DisplayName"`
	} `json:"User"`
}

func (h *SystemHandler) Tailscale(c fiber.Ctx) error {
	h.tsMu.Lock()
	var info TailscaleInfo
	if h.tsCache != nil && time.Since(h.tsAt) < 10*time.Second {
		info = *h.tsCache
		h.tsMu.Unlock()
	} else {
		h.tsMu.Unlock()
		info = h.probeTailscale(c.Context())
		h.tsMu.Lock()
		copied := info
		h.tsCache = &copied
		h.tsAt = time.Now()
		h.tsMu.Unlock()
	}

	// Always attach fresh live tailscale0 counters from telemetry snapshot
	if nets, err := h.telemetrySvc.GetNetworks(); err == nil {
		for _, n := range nets {
			if n.Name == "tailscale0" {
				info.TailscaleRxPerSec = n.RxBytesPerSec
				info.TailscaleTxPerSec = n.TxBytesPerSec
				info.TailscaleRxTotal = n.RxBytes
				info.TailscaleTxTotal = n.TxBytes
				break
			}
		}
	}

	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data":  info,
		"error": nil,
	})
}

func (h *SystemHandler) probeTailscale(parentCtx context.Context) TailscaleInfo {
	info := TailscaleInfo{
		Peers: []TailscalePeer{},
	}

	ctx, cancel := context.WithTimeout(parentCtx, 3*time.Second)
	defer cancel()

	outBytes, err := exec.CommandContext(ctx, "tailscale", "status", "--json").CombinedOutput()
	if err != nil {
		outBytes, err = exec.CommandContext(ctx, "sudo", "-n", "tailscale", "status", "--json").CombinedOutput()
	}

	if err == nil && len(outBytes) > 0 {
		var raw rawTailscaleStatus
		if jsonErr := json.Unmarshal(outBytes, &raw); jsonErr == nil && (raw.BackendState != "" || raw.Self.HostName != "") {
			info.BackendState = raw.BackendState
			info.Version = raw.Version
			info.Connected = strings.EqualFold(raw.BackendState, "Running")
			info.Hostname = raw.Self.HostName
			info.DNSName = strings.TrimSuffix(raw.Self.DNSName, ".")
			info.Relay = raw.Self.Relay

			ips := raw.Self.TailscaleIPs
			if len(ips) == 0 {
				ips = raw.TailscaleIPs
			}
			for _, ip := range ips {
				if strings.Contains(ip, ":") {
					if info.IPv6 == "" {
						info.IPv6 = ip
					}
				} else if info.IP == "" {
					info.IP = ip
				}
			}

			for _, p := range raw.Peer {
				var ipv4 string
				for _, pip := range p.TailscaleIPs {
					if !strings.Contains(pip, ":") {
						ipv4 = pip
						break
					}
				}
				if ipv4 == "" && len(p.TailscaleIPs) > 0 {
					ipv4 = p.TailscaleIPs[0]
				}
				userLabel := ""
				if u, ok := raw.User[strconv.FormatInt(p.UserID, 10)]; ok {
					userLabel = u.LoginName
					if userLabel == "" {
						userLabel = u.DisplayName
					}
				}
				direct := p.CurAddr != ""
				connMode := "offline"
				if p.Online {
					if direct {
						connMode = "active; direct " + p.CurAddr
					} else if p.Relay != "" {
						connMode = "active; relay " + p.Relay
					} else {
						connMode = "active"
					}
					info.ActivePeers++
				} else if p.Relay != "" {
					connMode = "offline; relay " + p.Relay
				}

				info.Peers = append(info.Peers, TailscalePeer{
					IP:       ipv4,
					Hostname: p.HostName,
					DNSName:  strings.TrimSuffix(p.DNSName, "."),
					User:     userLabel,
					OS:       p.OS,
					Status:   connMode,
					Online:   p.Online,
					Direct:   direct,
					Relay:    p.Relay,
					CurAddr:  p.CurAddr,
					RxBytes:  p.RxBytes,
					TxBytes:  p.TxBytes,
					LastSeen: p.LastSeen,
				})
			}

			sort.Slice(info.Peers, func(i, j int) bool {
				if info.Peers[i].Online != info.Peers[j].Online {
					return info.Peers[i].Online
				}
				return info.Peers[i].Hostname < info.Peers[j].Hostname
			})
			info.TotalPeers = len(info.Peers)
			return info
		}
	}

	// Fallback if tailscale --json isn't supported or failed
	ipBytes, ipErr := exec.CommandContext(ctx, "tailscale", "ip", "-4").CombinedOutput()
	if ipErr == nil && len(ipBytes) > 0 {
		info.IP = strings.TrimSpace(string(ipBytes))
		info.Connected = true
		info.BackendState = "Running"
	}
	return info
}

func (h *SystemHandler) ServerInfo(c fiber.Ctx) error {
	snap, _ := h.telemetrySvc.GetSummary()

	info := fiber.Map{
		"hostname": "homeserver",
		"os":       runtime.GOOS,
		"arch":     runtime.GOARCH,
		"uptime":   uint64(0),
		"bootTime": uint64(0),
		"kernel":   "",
		"cores":    runtime.NumCPU(),
		"ramTotal": uint64(0),
		"summary":  snap,
	}

	if snap != nil {
		info["hostname"] = snap.Host.Hostname
		info["os"] = snap.Host.OS + " (" + snap.Host.Platform + ")"
		info["arch"] = snap.Host.Architecture
		info["uptime"] = snap.Host.UptimeSeconds
		info["bootTime"] = snap.Host.BootTime
		info["kernel"] = snap.Host.KernelVersion
		info["cores"] = snap.CPU.Cores
		info["ramTotal"] = snap.Memory.TotalBytes
	}

	return c.Status(fiber.StatusOK).JSON(fiber.Map{
		"data":  info,
		"error": nil,
	})
}

func getReqID(c fiber.Ctx) string {
	if id, ok := c.Locals(string(logging.RequestIDKey)).(string); ok && id != "" {
		return id
	}
	return c.Get("X-Request-ID", "unknown")
}
