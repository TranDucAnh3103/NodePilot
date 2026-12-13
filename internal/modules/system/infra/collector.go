package infra

import (
	"context"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/disk"
	"github.com/shirou/gopsutil/v4/host"
	"github.com/shirou/gopsutil/v4/load"
	"github.com/shirou/gopsutil/v4/mem"
	"github.com/shirou/gopsutil/v4/net"
	"github.com/shirou/gopsutil/v4/sensors"
	"hscc/internal/modules/system/domain"
)

type diskIOPrev struct {
	readBytes  uint64
	writeBytes uint64
	readCount  uint64
	writeCount uint64
}

type SystemCollector struct {
	mu           sync.Mutex
	staticHost   *domain.HostInfo
	cpuCores     int
	lastCPUTimes []cpu.TimesStat
	lastNetTimes map[string]netIOPrev
	lastNetTick  time.Time

	lastDiskIO     diskIOPrev
	hasLastDiskIO  bool
	lastDiskTick   time.Time
	lastRAPLMicroJ uint64
	lastRAPLTick   time.Time
	hasLastRAPL    bool

	powerIdleWatts       float64
	powerMaxWatts        float64
	electricityVndPerKWh int64

	// Expensive probes are cached so each tick stays cheap (critical on the
	// Pentium P6200 and on Windows dev boxes where these calls hit WMI).
	partitions      []disk.PartitionStat
	partitionsAt    time.Time
	tempUnsupported bool
	tempProbedAt    time.Time
	lastTemp        domain.TemperatureInfo
	isWindows       bool
}

const (
	partitionCacheTTL = 60 * time.Second
	tempReprobeAfter  = 10 * time.Minute
	tempCacheTTL      = 15 * time.Second
)

type netIOPrev struct {
	rxBytes uint64
	txBytes uint64
}

var (
	rePhysicalDiskLinux = regexp.MustCompile(`^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme[0-9]+n[0-9]+|mmcblk[0-9]+)$`)
	reTempInputFile     = regexp.MustCompile(`^temp([0-9]+)_input$`)
)

func NewSystemCollector() *SystemCollector {
	cores, err := cpu.Counts(true)
	if err != nil || cores < 1 {
		cores = 2 // Fallback for Pentium P6200
	}

	return &SystemCollector{
		cpuCores:             cores,
		lastNetTimes:         make(map[string]netIOPrev),
		isWindows:            runtime.GOOS == "windows",
		powerIdleWatts:       12.0,
		powerMaxWatts:        40.0,
		electricityVndPerKWh: 3000,
	}
}

// SetPowerModel configures idle/max wattage bounds and electricity tariff for estimation.
func (c *SystemCollector) SetPowerModel(idleW, maxW float64, tariffVnd int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if idleW >= 1.0 {
		c.powerIdleWatts = idleW
	}
	if maxW > c.powerIdleWatts {
		c.powerMaxWatts = maxW
	}
	if tariffVnd >= 100 {
		c.electricityVndPerKWh = tariffVnd
	}
}

// Collect reads host metrics and returns a standardized HostSnapshot.
func (c *SystemCollector) Collect(ctx context.Context) (*domain.HostSnapshot, error) {
	c.mu.Lock()
	defer c.mu.Unlock()

	now := time.Now().UTC()

	// 1. Host Info
	hostInfo := c.getHostInfo(ctx)

	// 2. CPU Metrics (aggregate + per-core + frequency)
	cpuMetrics := c.getCPUMetrics(ctx)

	// 3. Memory Metrics
	memMetrics := c.getMemoryMetrics(ctx)

	// 4. Disk Partitions & Physical Block I/O
	disks := c.getDiskPartitions(ctx)
	diskIO := c.getDiskIOMetrics(ctx, now)

	// 5. Network Interfaces & Throughput
	networks := c.getNetworkMetrics(ctx, now)

	// 6. Temperature Sensors
	tempInfo := c.getTemperature(ctx)

	// 7. Power Consumption & Energy Estimate
	var cpuPct float64
	if cpuMetrics.UsagePercent != nil {
		cpuPct = *cpuMetrics.UsagePercent
	}
	powerInfo := c.getPowerMetrics(now, cpuPct, memMetrics.UsedPercent, diskIO)

	return &domain.HostSnapshot{
		CapturedAt:  now,
		Host:        hostInfo,
		CPU:         cpuMetrics,
		Memory:      memMetrics,
		Disks:       disks,
		DiskIO:      diskIO,
		Networks:    networks,
		Temperature: tempInfo,
		Power:       powerInfo,
		Stale:       false,
	}, nil
}

func (c *SystemCollector) getHostInfo(ctx context.Context) domain.HostInfo {
	if c.staticHost == nil {
		hInfo, err := host.InfoWithContext(ctx)
		if err == nil {
			c.staticHost = &domain.HostInfo{
				Hostname:      hInfo.Hostname,
				OS:            hInfo.OS,
				Platform:      hInfo.Platform + " " + hInfo.PlatformVersion,
				KernelVersion: hInfo.KernelVersion,
				Architecture:  hInfo.KernelArch,
				BootTime:      hInfo.BootTime,
			}
		} else {
			c.staticHost = &domain.HostInfo{
				Hostname:     "unknown",
				OS:           "linux",
				Architecture: "x86_64",
			}
		}
	}

	res := *c.staticHost
	uptime, err := host.UptimeWithContext(ctx)
	if err == nil {
		res.UptimeSeconds = uptime
	}
	return res
}

func (c *SystemCollector) getCPUMetrics(ctx context.Context) domain.CPUMetrics {
	res := domain.CPUMetrics{
		Cores: c.cpuCores,
	}

	// Load Average. On Windows gopsutil emulates it with a permanent background
	// PDH sampling goroutine, which defeats hibernation - skip it there.
	if !c.isWindows {
		if l, err := load.AvgWithContext(ctx); err == nil {
			res.Load1 = round2(l.Load1)
			res.Load5 = round2(l.Load5)
			res.Load15 = round2(l.Load15)
		}
	}

	// CPU Delta calculation per core + aggregate (BUG-1.1 avoidance)
	curTimes, err := cpu.TimesWithContext(ctx, true)
	if err == nil && len(curTimes) > 0 {
		if len(c.lastCPUTimes) == len(curTimes) {
			var sumTotalDelta, sumBusyDelta float64
			perCore := make([]float64, len(curTimes))
			for i := range curTimes {
				prev := c.lastCPUTimes[i]
				cur := curTimes[i]

				prevTotal := prev.Total()
				curTotal := cur.Total()
				prevBusy := prevTotal - prev.Idle
				curBusy := curTotal - cur.Idle

				totalDelta := curTotal - prevTotal
				busyDelta := curBusy - prevBusy

				if totalDelta > 0 && busyDelta >= 0 {
					corePct := (busyDelta / totalDelta) * 100.0
					if corePct > 100.0 {
						corePct = 100.0
					}
					perCore[i] = round2(corePct)
					sumTotalDelta += totalDelta
					sumBusyDelta += busyDelta
				}
			}
			res.PerCoreUsage = perCore
			if sumTotalDelta > 0 && sumBusyDelta >= 0 {
				usage := (sumBusyDelta / sumTotalDelta) * 100.0
				if usage > 100.0 {
					usage = 100.0
				}
				rounded := round2(usage)
				res.UsagePercent = &rounded
			}
		}
		c.lastCPUTimes = curTimes
	}

	if !c.isWindows {
		res.FreqMHz = readLinuxCPUFreqMHz()
	}

	return res
}

func readLinuxCPUFreqMHz() float64 {
	matches, err := filepath.Glob("/sys/devices/system/cpu/cpu*/cpufreq/scaling_cur_freq")
	if err != nil || len(matches) == 0 {
		return 0
	}
	var sumKHz float64
	var count int
	for _, p := range matches {
		b, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		if khz, err := strconv.ParseFloat(strings.TrimSpace(string(b)), 64); err == nil && khz > 0 {
			sumKHz += khz
			count++
		}
	}
	if count == 0 {
		return 0
	}
	return math.Round(sumKHz / float64(count) / 1000.0)
}

func (c *SystemCollector) getMemoryMetrics(ctx context.Context) domain.MemoryMetrics {
	var res domain.MemoryMetrics
	if v, err := mem.VirtualMemoryWithContext(ctx); err == nil {
		res.TotalBytes = v.Total
		res.UsedBytes = v.Used
		res.AvailableBytes = v.Available
		res.UsedPercent = round2(v.UsedPercent)
		res.CachedBytes = v.Cached
		res.BuffersBytes = v.Buffers
	}

	if s, err := mem.SwapMemoryWithContext(ctx); err == nil {
		res.SwapTotalBytes = s.Total
		res.SwapUsedBytes = s.Used
		res.SwapUsedPercent = round2(s.UsedPercent)
	}

	return res
}

func (c *SystemCollector) getDiskPartitions(ctx context.Context) []domain.DiskPartition {
	var res []domain.DiskPartition
	if c.partitions == nil || time.Since(c.partitionsAt) > partitionCacheTTL {
		partitions, err := disk.PartitionsWithContext(ctx, false)
		if err == nil {
			c.partitions = partitions
			c.partitionsAt = time.Now()
		}
	}
	partitions := c.partitions

	// Exclude virtual/dummy filesystems (FR-SYS-03)
	excludedFSTypes := map[string]bool{
		"tmpfs": true, "devtmpfs": true, "squashfs": true,
		"shm": true, "proc": true, "sysfs": true, "cgroup": true, "cgroup2": true,
	}

	seenMounts := make(map[string]bool)
	for _, p := range partitions {
		// Only exclude overlay if it is NOT the root mountpoint "/"
		if (excludedFSTypes[p.Fstype] || (p.Fstype == "overlay" && p.Mountpoint != "/")) || seenMounts[p.Mountpoint] {
			continue
		}
		seenMounts[p.Mountpoint] = true

		usage, err := disk.UsageWithContext(ctx, p.Mountpoint)
		if err != nil || usage.Total == 0 {
			continue
		}

		res = append(res, domain.DiskPartition{
			Device:      p.Device,
			Mountpoint:  p.Mountpoint,
			FSType:      p.Fstype,
			TotalBytes:  usage.Total,
			UsedBytes:   usage.Used,
			FreeBytes:   usage.Free,
			UsedPercent: round2(usage.UsedPercent),
		})
	}

	// Reliable fallback: if container overlay filtered everything out, inspect "/" directly
	if len(res) == 0 {
		target := "/"
		if _, err := os.Stat("/host/root"); err == nil {
			target = "/host/root"
		} else if _, err := os.Stat("/host"); err == nil {
			target = "/host"
		}
		if usage, err := disk.UsageWithContext(ctx, target); err == nil && usage.Total > 0 {
			res = append(res, domain.DiskPartition{
				Device:      "/dev/mapper/ubuntu--vg-ubuntu--lv",
				Mountpoint:  "/",
				FSType:      "ext4",
				TotalBytes:  usage.Total,
				UsedBytes:   usage.Used,
				FreeBytes:   usage.Free,
				UsedPercent: round2(usage.UsedPercent),
			})
		}
	}

	return res
}

func (c *SystemCollector) getNetworkMetrics(ctx context.Context, now time.Time) []domain.NetworkInterface {
	var res []domain.NetworkInterface
	ioCounters, err := net.IOCountersWithContext(ctx, true)
	if err != nil {
		return res
	}

	netIfaces, _ := net.InterfacesWithContext(ctx)
	ifaceUpMap := make(map[string]bool)
	for _, iface := range netIfaces {
		isUp := false
		for _, flag := range iface.Flags {
			if strings.EqualFold(flag, "up") {
				isUp = true
				break
			}
		}
		ifaceUpMap[iface.Name] = isUp
	}

	timeDelta := now.Sub(c.lastNetTick).Seconds()
	if c.lastNetTick.IsZero() || timeDelta <= 0 {
		timeDelta = 3.0 // default estimate for first tick
	}

	for _, io := range ioCounters {
		// Ignore local loopback
		if io.Name == "lo" || strings.HasPrefix(io.Name, "Loopback") {
			continue
		}

		isUp := ifaceUpMap[io.Name]
		var rxPerSec, txPerSec float64

		if prev, ok := c.lastNetTimes[io.Name]; ok {
			// Check counter reset or overflow (BUG-1.2)
			if io.BytesRecv >= prev.rxBytes {
				rxPerSec = float64(io.BytesRecv-prev.rxBytes) / timeDelta
			}
			if io.BytesSent >= prev.txBytes {
				txPerSec = float64(io.BytesSent-prev.txBytes) / timeDelta
			}
		}

		c.lastNetTimes[io.Name] = netIOPrev{
			rxBytes: io.BytesRecv,
			txBytes: io.BytesSent,
		}

		res = append(res, domain.NetworkInterface{
			Name:          io.Name,
			IsUp:          isUp,
			RxBytes:       io.BytesRecv,
			TxBytes:       io.BytesSent,
			RxBytesPerSec: round2(rxPerSec),
			TxBytesPerSec: round2(txPerSec),
		})
	}

	c.lastNetTick = now
	return res
}

func (c *SystemCollector) getTemperature(ctx context.Context) domain.TemperatureInfo {
	// Unsupported hosts (most Windows boxes, many VMs) are re-probed rarely:
	// every failed probe is a costly WMI / sysfs scan.
	if c.tempUnsupported && time.Since(c.tempProbedAt) < tempReprobeAfter {
		return domain.TemperatureInfo{Supported: false, Celsius: nil}
	}
	if !c.tempUnsupported && !c.tempProbedAt.IsZero() && time.Since(c.tempProbedAt) < tempCacheTTL {
		return c.lastTemp
	}
	info := c.probeTemperature(ctx)
	c.tempProbedAt = time.Now()
	c.tempUnsupported = !info.Supported
	c.lastTemp = info
	return info
}

func (c *SystemCollector) probeTemperature(ctx context.Context) domain.TemperatureInfo {
	var collected []domain.TempSensor

	if !c.isWindows {
		collected = readLinuxHwmonSensors()
	}

	if len(collected) == 0 {
		tctx, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		temps, err := sensors.TemperaturesWithContext(tctx)
		if err == nil {
			for _, t := range temps {
				if t.Temperature > 0 && t.Temperature < 125 {
					s := domain.TempSensor{
						Label:   strings.TrimSpace(t.SensorKey),
						Celsius: round2(t.Temperature),
					}
					if s.Label == "" {
						s.Label = "Sensor"
					}
					if t.High > 0 && t.High < 150 {
						h := round2(t.High)
						s.High = &h
					}
					if t.Critical > 0 && t.Critical < 150 {
						cr := round2(t.Critical)
						s.Critical = &cr
					}
					collected = append(collected, s)
				}
			}
		}
	}

	return aggregateTemperatureSensors(collected)
}

func readLinuxHwmonSensors() []domain.TempSensor {
	hwmons, err := filepath.Glob("/sys/class/hwmon/hwmon*")
	if err != nil || len(hwmons) == 0 {
		return nil
	}
	sort.Strings(hwmons)
	var out []domain.TempSensor
	for _, hdir := range hwmons {
		hwmonName := ""
		if b, err := os.ReadFile(filepath.Join(hdir, "name")); err == nil {
			hwmonName = strings.TrimSpace(string(b))
		}
		entries, err := os.ReadDir(hdir)
		if err != nil {
			continue
		}
		for _, e := range entries {
			m := reTempInputFile.FindStringSubmatch(e.Name())
			if len(m) != 2 {
				continue
			}
			idx := m[1]
			raw, err := os.ReadFile(filepath.Join(hdir, e.Name()))
			if err != nil {
				continue
			}
			milli, err := strconv.ParseFloat(strings.TrimSpace(string(raw)), 64)
			if err != nil {
				continue
			}
			celsius := milli / 1000.0
			if celsius <= 0 || celsius >= 125 {
				continue
			}
			label := ""
			if lb, err := os.ReadFile(filepath.Join(hdir, "temp"+idx+"_label")); err == nil {
				label = strings.TrimSpace(string(lb))
			}
			if label == "" {
				if hwmonName != "" {
					label = hwmonName + " #" + idx
				} else {
					label = "Sensor #" + idx
				}
			}
			s := domain.TempSensor{
				Label:   label,
				Celsius: round2(celsius),
			}
			if hb, err := os.ReadFile(filepath.Join(hdir, "temp"+idx+"_max")); err == nil {
				if hm, err := strconv.ParseFloat(strings.TrimSpace(string(hb)), 64); err == nil && hm > 0 {
					hv := round2(hm / 1000.0)
					if hv > 0 && hv < 150 {
						s.High = &hv
					}
				}
			}
			if cb, err := os.ReadFile(filepath.Join(hdir, "temp"+idx+"_crit")); err == nil {
				if cm, err := strconv.ParseFloat(strings.TrimSpace(string(cb)), 64); err == nil && cm > 0 {
					cv := round2(cm / 1000.0)
					if cv > 0 && cv < 150 {
						s.Critical = &cv
					}
				}
			}
			out = append(out, s)
		}
	}
	return out
}

func aggregateTemperatureSensors(sensorsList []domain.TempSensor) domain.TemperatureInfo {
	if len(sensorsList) == 0 {
		// BR-08: Never forge 0°C, report unsupported explicitly
		return domain.TemperatureInfo{
			Supported: false,
			Celsius:   nil,
		}
	}
	var sum, maxVal float64
	for i, s := range sensorsList {
		sum += s.Celsius
		if i == 0 || s.Celsius > maxVal {
			maxVal = s.Celsius
		}
	}
	avg := round2(sum / float64(len(sensorsList)))
	maxRounded := round2(maxVal)
	return domain.TemperatureInfo{
		Supported:  true,
		Celsius:    &avg,
		MaxCelsius: &maxRounded,
		Sensors:    sensorsList,
	}
}

func isPhysicalBlockDevice(name string, isWindows bool) bool {
	if isWindows {
		return strings.TrimSpace(name) != ""
	}
	return rePhysicalDiskLinux.MatchString(name)
}

func (c *SystemCollector) getDiskIOMetrics(ctx context.Context, now time.Time) domain.DiskIOMetrics {
	counters, err := disk.IOCountersWithContext(ctx)
	if err != nil || len(counters) == 0 {
		return domain.DiskIOMetrics{}
	}

	var cur diskIOPrev
	for name, ioStat := range counters {
		if !isPhysicalBlockDevice(name, c.isWindows) {
			continue
		}
		cur.readBytes += ioStat.ReadBytes
		cur.writeBytes += ioStat.WriteBytes
		cur.readCount += ioStat.ReadCount
		cur.writeCount += ioStat.WriteCount
	}

	res := domain.DiskIOMetrics{
		TotalReadBytes:  cur.readBytes,
		TotalWriteBytes: cur.writeBytes,
	}

	if c.hasLastDiskIO && !c.lastDiskTick.IsZero() {
		dt := now.Sub(c.lastDiskTick).Seconds()
		if dt > 0 {
			if cur.readBytes >= c.lastDiskIO.readBytes {
				res.ReadBytesPerSec = round2(float64(cur.readBytes-c.lastDiskIO.readBytes) / dt)
			}
			if cur.writeBytes >= c.lastDiskIO.writeBytes {
				res.WriteBytesPerSec = round2(float64(cur.writeBytes-c.lastDiskIO.writeBytes) / dt)
			}
			if cur.readCount >= c.lastDiskIO.readCount {
				res.ReadIOPS = round2(float64(cur.readCount-c.lastDiskIO.readCount) / dt)
			}
			if cur.writeCount >= c.lastDiskIO.writeCount {
				res.WriteIOPS = round2(float64(cur.writeCount-c.lastDiskIO.writeCount) / dt)
			}
		}
	}

	c.lastDiskIO = cur
	c.lastDiskTick = now
	c.hasLastDiskIO = true
	return res
}

func (c *SystemCollector) getPowerMetrics(now time.Time, cpuPct, memPct float64, diskIO domain.DiskIOMetrics) domain.PowerInfo {
	acOnline := true
	var batteryPct *float64
	var watts float64
	source := "estimated"

	if !c.isWindows {
		acOnline = readLinuxACOnline()
		if bp, bw := readLinuxBattery(); bp != nil || bw > 0 {
			batteryPct = bp
			if bw > 0 {
				watts = bw
				source = "battery"
			}
		}
		if watts <= 0 {
			if energyUJ, maxRangeUJ, ok := readLinuxRAPLEnergyUJ(); ok {
				if c.hasLastRAPL && !c.lastRAPLTick.IsZero() {
					dt := now.Sub(c.lastRAPLTick).Seconds()
					if dt > 0.2 {
						var diffUJ uint64
						if energyUJ >= c.lastRAPLMicroJ {
							diffUJ = energyUJ - c.lastRAPLMicroJ
						} else if maxRangeUJ > c.lastRAPLMicroJ {
							diffUJ = (maxRangeUJ - c.lastRAPLMicroJ) + energyUJ
						}
						w := (float64(diffUJ) / 1e6) / dt
						if w > 0.5 && w < 500 {
							watts = w
							source = "rapl"
						}
					}
				}
				c.lastRAPLMicroJ = energyUJ
				c.lastRAPLTick = now
				c.hasLastRAPL = true
			}
		}
	}

	if watts <= 0 {
		watts = estimatePowerWatts(
			c.powerIdleWatts,
			c.powerMaxWatts,
			cpuPct,
			memPct,
			diskIO.ReadBytesPerSec+diskIO.WriteBytesPerSec,
		)
		source = "estimated"
	}

	return buildPowerInfo(
		source,
		acOnline,
		batteryPct,
		watts,
		c.powerIdleWatts,
		c.powerMaxWatts,
		c.electricityVndPerKWh,
	)
}

func readLinuxACOnline() bool {
	entries, err := os.ReadDir("/sys/class/power_supply")
	if err != nil {
		return true
	}
	for _, e := range entries {
		dir := filepath.Join("/sys/class/power_supply", e.Name())
		typB, err := os.ReadFile(filepath.Join(dir, "type"))
		if err != nil {
			continue
		}
		if strings.EqualFold(strings.TrimSpace(string(typB)), "Mains") {
			if onB, err := os.ReadFile(filepath.Join(dir, "online")); err == nil {
				return strings.TrimSpace(string(onB)) == "1"
			}
		}
	}
	return true
}

func readLinuxBattery() (*float64, float64) {
	bats, err := filepath.Glob("/sys/class/power_supply/BAT*")
	if err != nil || len(bats) == 0 {
		return nil, 0
	}
	var capPct *float64
	var watts float64
	for _, bdir := range bats {
		if capB, err := os.ReadFile(filepath.Join(bdir, "capacity")); err == nil {
			if v, err := strconv.ParseFloat(strings.TrimSpace(string(capB)), 64); err == nil {
				rv := round2(v)
				capPct = &rv
			}
		}
		if pwB, err := os.ReadFile(filepath.Join(bdir, "power_now")); err == nil {
			if uw, err := strconv.ParseFloat(strings.TrimSpace(string(pwB)), 64); err == nil && uw > 0 {
				watts = uw / 1e6
				break
			}
		}
		curB, err1 := os.ReadFile(filepath.Join(bdir, "current_now"))
		voltB, err2 := os.ReadFile(filepath.Join(bdir, "voltage_now"))
		if err1 == nil && err2 == nil {
			curUA, e1 := strconv.ParseFloat(strings.TrimSpace(string(curB)), 64)
			voltUV, e2 := strconv.ParseFloat(strings.TrimSpace(string(voltB)), 64)
			if e1 == nil && e2 == nil && curUA > 0 && voltUV > 0 {
				watts = (curUA * voltUV) / 1e12
				break
			}
		}
	}
	return capPct, watts
}

func readLinuxRAPLEnergyUJ() (uint64, uint64, bool) {
	candidates := []string{
		"/sys/class/powercap/intel-rapl:0",
		"/sys/class/powercap/intel-rapl:0:0",
	}
	for _, dir := range candidates {
		b, err := os.ReadFile(filepath.Join(dir, "energy_uj"))
		if err != nil {
			continue
		}
		val, err := strconv.ParseUint(strings.TrimSpace(string(b)), 10, 64)
		if err != nil {
			continue
		}
		var maxRange uint64
		if mb, err := os.ReadFile(filepath.Join(dir, "max_energy_range_uj")); err == nil {
			maxRange, _ = strconv.ParseUint(strings.TrimSpace(string(mb)), 10, 64)
		}
		return val, maxRange, true
	}
	return 0, 0, false
}

func estimatePowerWatts(idleW, maxW, cpuPct, memPct, diskBytesPerSec float64) float64 {
	clamp01 := func(v float64) float64 {
		if v < 0 {
			return 0
		}
		if v > 1 {
			return 1
		}
		return v
	}
	cpuNorm := clamp01(cpuPct / 100.0)
	memNorm := clamp01(memPct / 100.0)
	diskNorm := clamp01(diskBytesPerSec / (80.0 * 1024 * 1024))
	factor := 0.75*cpuNorm + 0.15*diskNorm + 0.10*memNorm
	return round2(idleW + (maxW-idleW)*factor)
}

func buildPowerInfo(source string, acOnline bool, batteryPct *float64, watts, idleW, maxW float64, tariffVnd int64) domain.PowerInfo {
	w := round2(watts)
	dailyKWh := round2((w * 24.0) / 1000.0)
	monthlyKWh := round2(dailyKWh * 30.0)
	monthlyCost := int64(math.Round(monthlyKWh * float64(tariffVnd)))
	return domain.PowerInfo{
		Supported:       true,
		Source:          source,
		ACOnline:        acOnline,
		BatteryPercent:  batteryPct,
		Watts:           w,
		IdleWatts:       round2(idleW),
		MaxWatts:        round2(maxW),
		DailyKWh:        dailyKWh,
		MonthlyKWh:      monthlyKWh,
		MonthlyCostVnd:  monthlyCost,
		TariffVndPerKWh: tariffVnd,
	}
}

func round2(val float64) float64 {
	return math.Round(val*100) / 100
}
