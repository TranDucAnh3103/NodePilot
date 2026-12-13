import React, { useState, useEffect, useMemo, useCallback } from 'react'
import {
  Cpu,
  Clock,
  Server,
  Layers,
  Terminal,
  FolderOpen,
  Shield,
  Globe,
  ListOrdered,
  Settings,
  Copy,
  Check,
  Wifi,
  LayoutGrid,
  Rows3,
  Activity,
  FileCode,
  ScrollText,
  Thermometer,
  Zap,
  HardDrive,
  RefreshCw,
  Network,
  ArrowUpDown,
} from 'lucide-react'
import {
  HostSnapshot,
  User,
  LiveTelemetrySample,
  TailscaleInfo,
  Container,
  ServiceUnit,
  MetricSeries,
} from '../types'
import { getContainers, getServices, getHistorySeries } from '../lib/api'
import { isUserRoot, canUserViewTab } from '../lib/permissions'
import { StatusBadge, EmptyState, ErrorBanner } from '../components/ui/Primitives'
import {
  TelemetryChartCard,
  createPaperChartOption,
  createPaperBarOption,
} from '../components/ui/TelemetryChartCard'
import {
  AnimatedProgressBar,
  SlidingPill,
  StateSwapIcon,
} from '../components/ui/MotionPrimitives'

interface OverviewViewProps {
  snapshot: HostSnapshot | null
  liveHistory: LiveTelemetrySample[]
  tailscale?: TailscaleInfo | null
  isStale?: boolean
  currentUser?: User | null
  onNavigate?: (tab: string) => void
  onRefreshTailscale?: () => Promise<void> | void
}

type TimeframeOption = 'live' | '1h' | '24h' | '168h'
type ReportSection = 'charts' | 'breakdown' | 'tailscale'
type NetScopeOption = 'all' | 'tailscale0' | 'physical'

interface DockerSample {
  time: string
  containers: Record<string, { cpu: number; memBytes: number }>
}

const DOCKER_PALETTE = [
  { stroke: '#b91c1c', fill: 'rgba(185, 28, 28, 0.24)' },
  { stroke: '#c2410c', fill: 'rgba(194, 65, 12, 0.24)' },
  { stroke: '#b45309', fill: 'rgba(180, 83, 9, 0.24)' },
  { stroke: '#15803d', fill: 'rgba(21, 128, 61, 0.24)' },
  { stroke: '#0f766e', fill: 'rgba(15, 118, 110, 0.24)' },
  { stroke: '#1d4ed8', fill: 'rgba(29, 78, 216, 0.24)' },
  { stroke: '#6d28d9', fill: 'rgba(109, 40, 217, 0.24)' },
  { stroke: '#475569', fill: 'rgba(71, 85, 105, 0.24)' },
]

const BAR_PASTELS = ['#bfd5f1', '#ddebd3', '#f5e07a', '#f4c9d3', '#e2d9f3', '#cbe9e4']

const MAX_DOCKER_SAMPLES = 40

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`
}

function formatRate(bytesPerSec: number): string {
  if (!bytesPerSec || bytesPerSec <= 0) return '0 B/s'
  return `${formatBytes(bytesPerSec)}/s`
}

function formatVnd(amount: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(amount)) + ' ₫'
}

function formatUptime(seconds: number): string {
  if (!seconds || seconds < 60) return 'Vừa khởi động'
  const d = Math.floor(seconds / (3600 * 24))
  const h = Math.floor((seconds % (3600 * 24)) / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (d > 0) return `${d} ngày ${h} giờ`
  if (h > 0) return `${h} giờ ${m} phút`
  return `${m} phút`
}

function formatHistoryTime(iso: string, tf: TimeframeOption): string {
  try {
    const date = new Date(iso)
    if (tf === '168h') {
      return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
    }
    return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
  } catch {
    return iso
  }
}

function formatLastSeen(iso?: string): string {
  if (!iso || iso.startsWith('0001-01-01')) return 'Đang kết nối'
  try {
    return new Date(iso).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    })
  } catch {
    return iso
  }
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  snapshot,
  liveHistory,
  tailscale,
  isStale = false,
  currentUser,
  onNavigate,
  onRefreshTailscale,
}) => {
  const [copiedIp, setCopiedIp] = useState(false)
  const [activeSection, setActiveSection] = useState<ReportSection>('charts')
  const [timeframe, setTimeframe] = useState<TimeframeOption>('live')
  const [isTwoCol, setIsTwoCol] = useState(true)
  const [cpuMode, setCpuMode] = useState<'average' | 'perCore'>('average')
  const [selectedMount, setSelectedMount] = useState<string>('')
  const [netScope, setNetScope] = useState<NetScopeOption>('all')
  const [dockerCpuFilter, setDockerCpuFilter] = useState('')
  const [dockerMemFilter, setDockerMemFilter] = useState('')

  // Service & Docker breakdown controls
  const [serviceSort, setServiceSort] = useState<'mem' | 'cpu'>('mem')
  const [serviceSearch, setServiceSearch] = useState('')
  const [refreshingTs, setRefreshingTs] = useState(false)

  // Real Docker container rolling telemetry
  const [containers, setContainers] = useState<Container[]>([])
  const [dockerHistory, setDockerHistory] = useState<DockerSample[]>([])
  const [dockerLoading, setDockerLoading] = useState(true)
  const [dockerError, setDockerError] = useState<string | null>(null)

  // Real Systemd service cgroup RAM/CPU telemetry
  const [services, setServices] = useState<ServiceUnit[]>([])
  const [servicesLoading, setServicesLoading] = useState(true)
  const [servicesError, setServicesError] = useState<string | null>(null)

  // Historical SQLite metric series for 1h / 24h / 168h timeframes
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [historyData, setHistoryData] = useState<{
    cpu?: MetricSeries
    load1?: MetricSeries
    memUsed?: MetricSeries
    memAvailable?: MetricSeries
    diskUsed?: MetricSeries
    diskRead?: MetricSeries
    diskWrite?: MetricSeries
    netRx?: MetricSeries
    netTx?: MetricSeries
    tsRx?: MetricSeries
    tsTx?: MetricSeries
    temp?: MetricSeries
    power?: MetricSeries
  }>({})

  const disks = snapshot?.disks || []
  const activeMount = useMemo(() => {
    if (selectedMount && disks.some((d) => d.mountpoint === selectedMount)) {
      return selectedMount
    }
    return disks[0]?.mountpoint || '/'
  }, [selectedMount, disks])

  // Poll Docker container stats every 10s while tab is visible
  const fetchDockerStats = useCallback(async () => {
    try {
      const list = await getContainers()
      setContainers(list)
      setDockerError(null)

      const timeLabel = new Date().toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
      const entry: Record<string, { cpu: number; memBytes: number }> = {}
      for (const c of list) {
        if (c.state === 'running') {
          entry[c.name] = {
            cpu: Number((c.cpuPercent || 0).toFixed(2)),
            memBytes: c.memoryUsageBytes || 0,
          }
        }
      }
      setDockerHistory((prev) => {
        const next = [...prev, { time: timeLabel, containers: entry }]
        return next.length > MAX_DOCKER_SAMPLES ? next.slice(next.length - MAX_DOCKER_SAMPLES) : next
      })
    } catch (err: unknown) {
      setDockerError(err instanceof Error ? err.message : 'Không thể tải số liệu Docker')
    } finally {
      setDockerLoading(false)
    }
  }, [])

  // Poll Systemd cgroup stats every 15s while visible
  const fetchServiceStats = useCallback(async () => {
    try {
      const list = await getServices()
      setServices(list)
      setServicesError(null)
    } catch (err: unknown) {
      setServicesError(err instanceof Error ? err.message : 'Không thể tải số liệu Systemd')
    } finally {
      setServicesLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchDockerStats()
    fetchServiceStats()
    const dockerTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchDockerStats()
      }
    }, 10000)
    const svcTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchServiceStats()
      }
    }, 15000)

    const onVisChange = () => {
      if (document.visibilityState === 'visible') {
        fetchDockerStats()
        fetchServiceStats()
      }
    }
    document.addEventListener('visibilitychange', onVisChange)
    return () => {
      clearInterval(dockerTimer)
      clearInterval(svcTimer)
      document.removeEventListener('visibilitychange', onVisChange)
    }
  }, [fetchDockerStats, fetchServiceStats])

  // Load historical SQLite series when timeframe !== 'live'
  const loadHistoricalSeries = useCallback(async () => {
    if (timeframe === 'live') return
    setHistoryLoading(true)
    setHistoryError(null)
    try {
      const [
        cpu,
        load1,
        memUsed,
        memAvailable,
        diskUsed,
        diskRead,
        diskWrite,
        netRx,
        netTx,
        tsRx,
        tsTx,
        temp,
        power,
      ] = await Promise.all([
        getHistorySeries('cpu.usage', 'host', timeframe),
        getHistorySeries('load.1', 'host', timeframe).catch(() => undefined),
        getHistorySeries('mem.used', 'host', timeframe),
        getHistorySeries('mem.available', 'host', timeframe),
        getHistorySeries('disk.used', activeMount, timeframe),
        getHistorySeries('disk.read', 'all', timeframe).catch(() => undefined),
        getHistorySeries('disk.write', 'all', timeframe).catch(() => undefined),
        getHistorySeries('net.rx', 'all', timeframe),
        getHistorySeries('net.tx', 'all', timeframe),
        getHistorySeries('net.rx', 'tailscale0', timeframe).catch(() => undefined),
        getHistorySeries('net.tx', 'tailscale0', timeframe).catch(() => undefined),
        getHistorySeries('temp', 'host', timeframe).catch(() => undefined),
        getHistorySeries('power.watts', 'host', timeframe).catch(() => undefined),
      ])
      setHistoryData({
        cpu,
        load1,
        memUsed,
        memAvailable,
        diskUsed,
        diskRead,
        diskWrite,
        netRx,
        netTx,
        tsRx,
        tsTx,
        temp,
        power,
      })
    } catch (err: unknown) {
      setHistoryError(err instanceof Error ? err.message : 'Không thể tải chuỗi số liệu lịch sử')
    } finally {
      setHistoryLoading(false)
    }
  }, [timeframe, activeMount])

  useEffect(() => {
    if (timeframe !== 'live') {
      loadHistoricalSeries()
    }
  }, [timeframe, loadHistoricalSeries])

  if (!snapshot) {
    return (
      <div className="np-card p-10 text-center space-y-3">
        <div className="w-7 h-7 border-2 border-[var(--ink)] border-t-transparent rounded-full animate-spin motion-reduce:animate-none mx-auto" />
        <p className="text-sm font-semibold text-[var(--muted)]">
          Đang khởi tạo kết nối telemetry hệ thống...
        </p>
      </div>
    )
  }

  const host = snapshot.host || {
    hostname: 'homeserver',
    platform: 'linux',
    kernelVersion: '',
    architecture: 'x86_64',
    uptimeSeconds: 0,
  }
  const cpu = snapshot.cpu || { usagePercent: 0, cores: 1, load1: 0, load5: 0, load15: 0 }
  const memory = snapshot.memory || {
    totalBytes: 0,
    usedBytes: 0,
    availableBytes: 0,
    usedPercent: 0,
    cachedBytes: 0,
    buffersBytes: 0,
    swapTotalBytes: 0,
    swapUsedBytes: 0,
    swapUsedPercent: 0,
  }
  const diskIO = snapshot.diskIO || {
    readBytesPerSec: 0,
    writeBytesPerSec: 0,
    readIops: 0,
    writeIops: 0,
    totalReadBytes: 0,
    totalWriteBytes: 0,
  }
  const networks = snapshot.networks || []
  const temperature = snapshot.temperature || { supported: false, celsius: null, sensors: [] }
  const power = snapshot.power || {
    supported: false,
    source: 'estimated',
    acOnline: true,
    watts: 0,
    idleWatts: 12,
    maxWatts: 40,
    dailyKWh: 0,
    monthlyKWh: 0,
    monthlyCostVnd: 0,
    tariffVndPerKWh: 3000,
  }

  const cpuPercent = cpu.usagePercent !== null ? cpu.usagePercent : 0
  const ramPercent = memory.totalBytes > 0 ? (memory.usedBytes / memory.totalBytes) * 100 : 0
  const selectedDisk = disks.find((d) => d.mountpoint === activeMount) ||
    disks[0] || {
      device: '/dev/root',
      mountpoint: '/',
      fsType: 'ext4',
      totalBytes: 1,
      usedBytes: 0,
      freeBytes: 1,
      usedPercent: 0,
    }
  const diskPercent =
    selectedDisk.totalBytes > 0 ? (selectedDisk.usedBytes / selectedDisk.totalBytes) * 100 : 0

  const tsNic = networks.find((n) => n.name === 'tailscale0')
  const physicalNics = networks.filter(
    (n) => n.name !== 'tailscale0' && !n.name.startsWith('docker') && !n.name.startsWith('br-') && !n.name.startsWith('veth'),
  )
  const scopedNics =
    netScope === 'tailscale0'
      ? tsNic
        ? [tsNic]
        : []
      : netScope === 'physical'
      ? physicalNics
      : networks

  const totalRxBytes = scopedNics.reduce((acc, n) => acc + (n.rxBytesPerSec || 0), 0)
  const totalTxBytes = scopedNics.reduce((acc, n) => acc + (n.txBytesPerSec || 0), 0)

  const tailscaleIp = tailscale?.connected && tailscale.ip ? tailscale.ip : null

  const handleCopyIp = (ip: string) => {
    navigator.clipboard.writeText(ip)
    setCopiedIp(true)
    setTimeout(() => setCopiedIp(false), 2000)
  }

  const handleManualTailscaleRefresh = async () => {
    if (!onRefreshTailscale) return
    setRefreshingTs(true)
    try {
      await onRefreshTailscale()
    } finally {
      setRefreshingTs(false)
    }
  }

  // --- Host RAM Allocation Breakdown (no double counting between Docker containers & docker/containerd units) ---
  const runningContainers = containers.filter((c) => c.state === 'running')
  const totalDockerMemBytes = runningContainers.reduce((sum, c) => sum + (c.memoryUsageBytes || 0), 0)
  const totalDockerCpu = runningContainers.reduce((sum, c) => sum + (c.cpuPercent || 0), 0)

  const activeServices = services.filter((s) => s.activeState === 'active')
  const serviceMemExcludingRuntime = activeServices
    .filter((s) => s.name !== 'docker.service' && s.name !== 'containerd.service')
    .reduce((sum, s) => sum + (s.memoryBytes || 0), 0)
  const cacheBufBytes = (memory.cachedBytes || 0) + (memory.buffersBytes || 0)

  const dockerRamPct = memory.totalBytes > 0 ? Math.min(100, (totalDockerMemBytes / memory.totalBytes) * 100) : 0
  const serviceRamPct =
    memory.totalBytes > 0
      ? Math.min(Math.max(0, 100 - dockerRamPct), (serviceMemExcludingRuntime / memory.totalBytes) * 100)
      : 0
  const freeAvailPct =
    memory.totalBytes > 0
      ? Math.min(Math.max(0, 100 - dockerRamPct - serviceRamPct), (memory.availableBytes / memory.totalBytes) * 100)
      : 0
  const otherKernelRamPct = Math.max(0, 100 - dockerRamPct - serviceRamPct - freeAvailPct)

  // --- Chart Options Builder ---
  const isLive = timeframe === 'live'
  const liveTimes = liveHistory.map((s) => s.time)

  // 1. CPU Chart Option
  const cpuOption = (() => {
    if (!isLive && historyData.cpu) {
      const pts = historyData.cpu.points
      return createPaperChartOption({
        times: pts.map((p) => formatHistoryTime(p.ts, timeframe)),
        yMin: 0,
        yMax: 100,
        yAxisFormatter: (v) => `${v}%`,
        series: [
          {
            name: 'CPU %',
            data: pts.map((p) => Number(p.value.toFixed(1))),
            color: '#1d4ed8',
            fillColor: 'rgba(191, 213, 241, 0.72)',
          },
        ],
      })
    }

    if (cpuMode === 'perCore' && cpu.perCoreUsage && cpu.perCoreUsage.length > 0) {
      const coreCount = cpu.perCoreUsage.length
      return createPaperChartOption({
        times: liveTimes,
        yMin: 0,
        yMax: 100,
        showLegend: true,
        yAxisFormatter: (v) => `${v}%`,
        series: Array.from({ length: coreCount }, (_, idx) => {
          const palette = DOCKER_PALETTE[(idx + 4) % DOCKER_PALETTE.length]
          return {
            name: `Core ${idx}`,
            data: liveHistory.map((s) =>
              s.perCoreUsage && s.perCoreUsage[idx] !== undefined
                ? Number(s.perCoreUsage[idx].toFixed(1))
                : null,
            ),
            color: palette.stroke,
          }
        }),
      })
    }

    return createPaperChartOption({
      times: liveTimes,
      yMin: 0,
      yMax: 100,
      yAxisFormatter: (v) => `${v}%`,
      series: [
        {
          name: 'CPU %',
          data: liveHistory.map((s) => Number(s.cpuPercent.toFixed(1))),
          color: '#1d4ed8',
          fillColor: 'rgba(191, 213, 241, 0.72)',
        },
      ],
    })
  })()

  // 2. Docker CPU & Memory Stacked Charts
  const buildDockerSeries = (mode: 'cpu' | 'mem', filterText: string) => {
    const query = filterText.trim().toLowerCase()
    const matched = runningContainers
      .filter((c) => !query || c.name.toLowerCase().includes(query) || c.project.toLowerCase().includes(query))
      .sort((a, b) =>
        mode === 'cpu'
          ? (b.cpuPercent || 0) - (a.cpuPercent || 0)
          : (b.memoryUsageBytes || 0) - (a.memoryUsageBytes || 0),
      )
      .slice(0, 8)

    if (matched.length === 0) return { option: undefined, totalLabel: mode === 'cpu' ? '0%' : '0 MiB' }

    const times = dockerHistory.map((d) => d.time)
    const series = matched.map((c, idx) => {
      const pal = DOCKER_PALETTE[idx % DOCKER_PALETTE.length]
      return {
        name: c.name,
        stack: mode === 'cpu' ? 'docker-cpu' : 'docker-mem',
        color: pal.stroke,
        fillColor: pal.fill,
        data: dockerHistory.map((sample) => {
          const rec = sample.containers[c.name]
          if (!rec) return 0
          return mode === 'cpu' ? rec.cpu : Number((rec.memBytes / (1024 * 1024)).toFixed(1))
        }),
      }
    })

    const total = matched.reduce(
      (sum, c) => sum + (mode === 'cpu' ? c.cpuPercent || 0 : c.memoryUsageBytes || 0),
      0,
    )

    const option = createPaperChartOption({
      times,
      showLegend: matched.length <= 4,
      yAxisFormatter:
        mode === 'cpu'
          ? (v) => `${v}%`
          : (v) => (v >= 1024 ? `${(v / 1024).toFixed(1)}G` : `${v}M`),
      series,
    })

    return {
      option,
      totalLabel: mode === 'cpu' ? `${total.toFixed(1)}%` : formatBytes(total),
    }
  }

  const dockerCpuChart = buildDockerSeries('cpu', dockerCpuFilter)
  const dockerMemChart = buildDockerSeries('mem', dockerMemFilter)

  // 3. Memory Usage Option
  const memOption = (() => {
    if (!isLive && historyData.memUsed) {
      const pts = historyData.memUsed.points
      const availPts = historyData.memAvailable?.points || []
      return createPaperChartOption({
        times: pts.map((p) => formatHistoryTime(p.ts, timeframe)),
        yMin: 0,
        yMax: 100,
        showLegend: true,
        yAxisFormatter: (v) => `${v}%`,
        series: [
          {
            name: 'Đang dùng %',
            data: pts.map((p) => Number(p.value.toFixed(1))),
            color: '#15803d',
            fillColor: 'rgba(221, 235, 211, 0.85)',
          },
          ...(availPts.length > 0
            ? [
                {
                  name: 'Khả dụng %',
                  data: availPts.map((p) => Number(p.value.toFixed(1))),
                  color: '#0f766e',
                  fillColor: 'rgba(15, 118, 110, 0.14)',
                },
              ]
            : []),
        ],
      })
    }

    const totalGiB = memory.totalBytes / 1024 ** 3
    return createPaperChartOption({
      times: liveTimes,
      yMin: 0,
      yMax: totalGiB > 0 ? Number(totalGiB.toFixed(2)) : undefined,
      showLegend: true,
      yAxisFormatter: (v) => `${v.toFixed(1)}G`,
      series: [
        {
          name: 'Đang dùng',
          data: liveHistory.map((s) => Number((s.memUsedBytes / 1024 ** 3).toFixed(2))),
          color: '#15803d',
          fillColor: 'rgba(221, 235, 211, 0.85)',
        },
        {
          name: 'Cache & Buffers',
          data: liveHistory.map((s) =>
            Number(((s.memCachedBytes + s.memBuffersBytes) / 1024 ** 3).toFixed(2)),
          ),
          color: '#0f766e',
          fillColor: 'rgba(15, 118, 110, 0.14)',
        },
      ],
    })
  })()

  // 4. Temperature Option
  const hasLiveTemp = temperature.supported && temperature.celsius !== null
  const hasHistTemp = !isLive && (historyData.temp?.points?.length || 0) > 0
  const tempOption = (() => {
    if (!isLive && historyData.temp && historyData.temp.points.length > 0) {
      const pts = historyData.temp.points
      return createPaperChartOption({
        times: pts.map((p) => formatHistoryTime(p.ts, timeframe)),
        yAxisFormatter: (v) => `${v}°C`,
        series: [
          {
            name: 'Nhiệt độ TB',
            data: pts.map((p) => Number(p.value.toFixed(1))),
            color: '#b91c1c',
            fillColor: 'rgba(244, 201, 211, 0.65)',
          },
        ],
      })
    }
    if (hasLiveTemp) {
      const hasMaxSeries = liveHistory.some((s) => s.tempMaxCelsius !== null && s.tempMaxCelsius !== undefined)
      return createPaperChartOption({
        times: liveTimes,
        showLegend: hasMaxSeries,
        yAxisFormatter: (v) => `${v}°C`,
        series: [
          {
            name: 'Trung bình',
            data: liveHistory.map((s) => (s.tempCelsius !== null ? Number(s.tempCelsius.toFixed(1)) : null)),
            color: '#b91c1c',
            fillColor: 'rgba(244, 201, 211, 0.65)',
          },
          ...(hasMaxSeries
            ? [
                {
                  name: 'Đỉnh (Max)',
                  data: liveHistory.map((s) =>
                    s.tempMaxCelsius !== null && s.tempMaxCelsius !== undefined
                      ? Number(s.tempMaxCelsius.toFixed(1))
                      : null,
                  ),
                  color: '#9a3412',
                },
              ]
            : []),
        ],
      })
    }
    return undefined
  })()

  // 5. Power Consumption Option (Watts)
  const hasLivePower = power.supported && liveHistory.some((s) => s.powerWatts !== null && s.powerWatts !== undefined)
  const hasHistPower = !isLive && (historyData.power?.points?.length || 0) > 0
  const powerOption = (() => {
    if (!isLive && historyData.power && historyData.power.points.length > 0) {
      const pts = historyData.power.points
      return createPaperChartOption({
        times: pts.map((p) => formatHistoryTime(p.ts, timeframe)),
        yMin: 0,
        yAxisFormatter: (v) => `${v}W`,
        series: [
          {
            name: 'Công suất (W)',
            data: pts.map((p) => Number(p.value.toFixed(1))),
            color: '#b45309',
            fillColor: 'rgba(245, 224, 122, 0.65)',
          },
        ],
      })
    }
    if (hasLivePower) {
      return createPaperChartOption({
        times: liveTimes,
        yMin: 0,
        yAxisFormatter: (v) => `${v}W`,
        series: [
          {
            name: 'Công suất (W)',
            data: liveHistory.map((s) =>
              s.powerWatts !== null && s.powerWatts !== undefined ? Number(s.powerWatts.toFixed(1)) : null,
            ),
            color: '#b45309',
            fillColor: 'rgba(245, 224, 122, 0.65)',
          },
        ],
      })
    }
    return undefined
  })()

  // 6. Disk Usage Option
  const diskOption = (() => {
    if (!isLive && historyData.diskUsed) {
      const pts = historyData.diskUsed.points
      return createPaperChartOption({
        times: pts.map((p) => formatHistoryTime(p.ts, timeframe)),
        yMin: 0,
        yMax: 100,
        yAxisFormatter: (v) => `${v}%`,
        series: [
          {
            name: `Ổ đĩa (${activeMount})`,
            data: pts.map((p) => Number(p.value.toFixed(1))),
            color: '#6d28d9',
            fillColor: 'rgba(109, 40, 217, 0.18)',
          },
        ],
      })
    }

    return createPaperChartOption({
      times: liveTimes,
      yMin: 0,
      yMax: 100,
      yAxisFormatter: (v) => `${v}%`,
      series: [
        {
          name: `Ổ đĩa (${activeMount})`,
          data: liveHistory.map((s) => Number(s.diskUsedPercent.toFixed(1))),
          color: '#6d28d9',
          fillColor: 'rgba(109, 40, 217, 0.18)',
        },
      ],
    })
  })()

  // 7. Disk I/O Option
  const diskIoOption = (() => {
    if (!isLive && historyData.diskRead && historyData.diskRead.points.length > 0) {
      const rPts = historyData.diskRead.points
      const wPts = historyData.diskWrite?.points || []
      return createPaperChartOption({
        times: rPts.map((p) => formatHistoryTime(p.ts, timeframe)),
        showLegend: true,
        yAxisFormatter: (v) => (v >= 1024 ? `${(v / 1024).toFixed(1)}M` : `${v}K`),
        series: [
          {
            name: 'Đọc (Read)',
            data: rPts.map((p) => Math.round(p.value / 1024)),
            color: '#1d4ed8',
            fillColor: 'rgba(191, 213, 241, 0.5)',
          },
          ...(wPts.length > 0
            ? [
                {
                  name: 'Ghi (Write)',
                  data: wPts.map((p) => Math.round(p.value / 1024)),
                  color: '#b91c1c',
                  fillColor: 'rgba(244, 201, 211, 0.45)',
                },
              ]
            : []),
        ],
      })
    }

    return createPaperChartOption({
      times: liveTimes,
      showLegend: true,
      yAxisFormatter: (v) => (v >= 1024 ? `${(v / 1024).toFixed(1)}M` : `${v}K`),
      series: [
        {
          name: 'Đọc (Read)',
          data: liveHistory.map((s) => Math.round((s.diskReadBytesPerSec || 0) / 1024)),
          color: '#1d4ed8',
          fillColor: 'rgba(191, 213, 241, 0.5)',
        },
        {
          name: 'Ghi (Write)',
          data: liveHistory.map((s) => Math.round((s.diskWriteBytesPerSec || 0) / 1024)),
          color: '#b91c1c',
          fillColor: 'rgba(244, 201, 211, 0.45)',
        },
      ],
    })
  })()

  // 8. Bandwidth / Tailscale Option
  const netOption = (() => {
    if (!isLive) {
      const rxSeries = netScope === 'tailscale0' ? historyData.tsRx || historyData.netRx : historyData.netRx
      const txSeries = netScope === 'tailscale0' ? historyData.tsTx || historyData.netTx : historyData.netTx
      if (rxSeries && rxSeries.points.length > 0) {
        const rxPts = rxSeries.points
        const txPts = txSeries?.points || []
        return createPaperChartOption({
          times: rxPts.map((p) => formatHistoryTime(p.ts, timeframe)),
          showLegend: true,
          yAxisFormatter: (v) => (v >= 1024 ? `${(v / 1024).toFixed(1)}M` : `${v}K`),
          series: [
            {
              name: 'Nhận (Rx)',
              data: rxPts.map((p) => Math.round(p.value / 1024)),
              color: '#15803d',
              fillColor: 'rgba(221, 235, 211, 0.72)',
            },
            ...(txPts.length > 0
              ? [
                  {
                    name: 'Gửi (Tx)',
                    data: txPts.map((p) => Math.round(p.value / 1024)),
                    color: '#b45309',
                    fillColor: 'rgba(245, 224, 122, 0.45)',
                  },
                ]
              : []),
          ],
        })
      }
    }

    return createPaperChartOption({
      times: liveTimes,
      showLegend: true,
      yAxisFormatter: (v) => (v >= 1024 ? `${(v / 1024).toFixed(1)}M` : `${v}K`),
      series: [
        {
          name: 'Nhận (Rx)',
          data: liveHistory.map((s) =>
            Math.round((netScope === 'tailscale0' ? s.tailscaleRxBytesPerSec || 0 : s.rxBytesPerSec) / 1024),
          ),
          color: '#15803d',
          fillColor: 'rgba(221, 235, 211, 0.72)',
        },
        {
          name: 'Gửi (Tx)',
          data: liveHistory.map((s) =>
            Math.round((netScope === 'tailscale0' ? s.tailscaleTxBytesPerSec || 0 : s.txBytesPerSec) / 1024),
          ),
          color: '#b45309',
          fillColor: 'rgba(245, 224, 122, 0.45)',
        },
      ],
    })
  })()

  // 9. Load Average Option (supports both live 1m/5m/15m and historical load.1)
  const loadOption = (() => {
    if (!isLive && historyData.load1 && historyData.load1.points.length > 0) {
      const pts = historyData.load1.points
      return createPaperChartOption({
        times: pts.map((p) => formatHistoryTime(p.ts, timeframe)),
        yAxisFormatter: (v) => v.toFixed(1),
        series: [
          {
            name: 'Load 1m',
            data: pts.map((p) => Number(p.value.toFixed(2))),
            color: '#1d4ed8',
            fillColor: 'rgba(191, 213, 241, 0.45)',
          },
        ],
      })
    }

    return createPaperChartOption({
      times: liveTimes,
      showLegend: true,
      yAxisFormatter: (v) => v.toFixed(1),
      series: [
        {
          name: '1m',
          data: liveHistory.map((s) => Number(s.load1.toFixed(2))),
          color: '#1d4ed8',
          fillColor: 'rgba(191, 213, 241, 0.45)',
        },
        {
          name: '5m',
          data: liveHistory.map((s) => Number(s.load5.toFixed(2))),
          color: '#0f766e',
        },
        {
          name: '15m',
          data: liveHistory.map((s) => Number(s.load15.toFixed(2))),
          color: '#b45309',
        },
      ],
    })
  })()

  // --- Breakdown Bar Charts & Filtered Lists ---
  const filteredServicesBreakdown = activeServices
    .filter((s) => {
      const q = serviceSearch.trim().toLowerCase()
      return !q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)
    })
    .sort((a, b) =>
      serviceSort === 'mem'
        ? (b.memoryBytes || 0) - (a.memoryBytes || 0)
        : (b.cpuPercent || 0) - (a.cpuPercent || 0),
    )

  const topServicesForBar = filteredServicesBreakdown
    .filter((s) => (s.memoryBytes || 0) > 0)
    .slice(0, 10)

  const servicesBarOption =
    topServicesForBar.length > 0
      ? createPaperBarOption({
          seriesName: serviceSort === 'mem' ? 'RAM (MiB)' : 'CPU %',
          valueFormatter: (v) =>
            serviceSort === 'mem' ? `${v.toFixed(1)} MiB` : `${v.toFixed(1)}%`,
          items: topServicesForBar.map((s, idx) => ({
            label: s.name.replace(/\.service$/, ''),
            value:
              serviceSort === 'mem'
                ? Number(((s.memoryBytes || 0) / (1024 * 1024)).toFixed(1))
                : Number((s.cpuPercent || 0).toFixed(2)),
            color: BAR_PASTELS[idx % BAR_PASTELS.length],
          })),
        })
      : undefined

  const sortedContainersBreakdown = [...containers].sort((a, b) =>
    (b.memoryUsageBytes || 0) - (a.memoryUsageBytes || 0),
  )
  const topContainersForBar = runningContainers
    .filter((c) => (c.memoryUsageBytes || 0) > 0)
    .sort((a, b) => (b.memoryUsageBytes || 0) - (a.memoryUsageBytes || 0))
    .slice(0, 8)

  const containersBarOption =
    topContainersForBar.length > 0
      ? createPaperBarOption({
          seriesName: 'RAM (MiB)',
          valueFormatter: (v) => `${v.toFixed(1)} MiB`,
          items: topContainersForBar.map((c, idx) => ({
            label: c.name,
            value: Number(((c.memoryUsageBytes || 0) / (1024 * 1024)).toFixed(1)),
            color: BAR_PASTELS[(idx + 1) % BAR_PASTELS.length],
          })),
        })
      : undefined

  // Quick-launch navigation pills grouped into <= 4 items per cluster (Working Memory Rule)
  const quickToolGroups = [
    {
      group: 'Điều khiển',
      items: [
        { id: 'terminal', label: 'Web Terminal', icon: Terminal, rootOnly: true },
        { id: 'files', label: 'Quản lý Tệp', icon: FolderOpen, rootOnly: false },
        { id: 'tasks', label: 'Tác vụ định sẵn', icon: FileCode, rootOnly: false },
      ],
    },
    {
      group: 'Quan sát',
      items: [
        { id: 'docker', label: 'Docker Workloads', icon: Layers, rootOnly: false },
        { id: 'services', label: 'Systemd Services', icon: Activity, rootOnly: false },
        { id: 'processes', label: 'Tiến trình Host', icon: ListOrdered, rootOnly: false },
      ],
    },
    {
      group: 'Mạng & Bảo mật',
      items: [
        { id: 'firewall', label: 'Tường lửa UFW', icon: Shield, rootOnly: true },
        { id: 'nginx', label: 'Nginx Proxy', icon: Globe, rootOnly: true },
        { id: 'audit', label: 'Nhật ký kiểm toán', icon: ScrollText, rootOnly: false },
        { id: 'settings', label: 'Cài đặt hệ thống', icon: Settings, rootOnly: true },
      ],
    },
  ]
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (t) => (!t.rootOnly || isUserRoot(currentUser)) && canUserViewTab(currentUser, t.id),
      ),
    }))
    .filter((g) => g.items.length > 0)

  return (
    <div className="space-y-5">
      {/* 1. Host Summary & Controls Header */}
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b-2 border-[var(--ink)]">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--ink)]">
              {host.hostname}
            </h1>
            <StatusBadge
              tone={isStale ? 'yellow' : 'green'}
              icon={isStale ? 'warn' : 'ok'}
              label={isStale ? 'Mất kết nối' : 'Up'}
            />
            {tailscale?.connected && (
              <StatusBadge
                tone="blue"
                icon="ok"
                label={`Tailscale · ${tailscale.activePeers}/${tailscale.totalPeers ?? tailscale.peers.length} peers`}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-mono text-[var(--muted)]">
            {tailscaleIp ? (
              <span className="inline-flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5 text-[var(--ink-teal)] shrink-0" />
                <span className="font-semibold text-[var(--ink)]">{tailscaleIp}</span>
                <button
                  type="button"
                  onClick={() => handleCopyIp(tailscaleIp)}
                  aria-label="Sao chép địa chỉ IP Tailscale"
                  className="inline-flex items-center justify-center w-6 h-6 rounded border border-[var(--border-ink)] bg-[var(--surface)] hover:bg-[var(--yellow)] cursor-pointer"
                >
                  <StateSwapIcon stateKey={copiedIp ? 'copied' : 'copy'}>
                    {copiedIp ? (
                      <Check className="w-3 h-3 text-[var(--ink-green)]" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </StateSwapIcon>
                </button>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                <span>LAN / Local</span>
              </span>
            )}

            <span className="text-[var(--border-ink)]" aria-hidden="true">
              |
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>{formatUptime(host.uptimeSeconds)}</span>
            </span>

            {host.kernelVersion && (
              <>
                <span className="text-[var(--border-ink)] hidden sm:inline" aria-hidden="true">
                  |
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {host.platform || 'Linux'} ({host.kernelVersion})
                  </span>
                </span>
              </>
            )}

            <span className="text-[var(--border-ink)] hidden sm:inline" aria-hidden="true">
              |
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Cpu className="w-3.5 h-3.5 shrink-0" />
              <span>
                {cpu.cores} cores · {host.architecture}
                {cpu.freqMHz && cpu.freqMHz > 0 ? ` · ${(cpu.freqMHz / 1000).toFixed(2)} GHz` : ''}
              </span>
            </span>
          </div>
        </div>

        {/* Right Controls: Section Switcher, Timeframe, 2-col Toggle */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeSection === 'charts' && (
            <>
              <label htmlFor="np-timeframe-select" className="sr-only">
                Khoảng thời gian biểu đồ
              </label>
              <select
                id="np-timeframe-select"
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value as TimeframeOption)}
                className="np-select w-auto min-w-[140px] font-semibold text-xs py-1.5"
              >
                <option value="live">Trực tiếp (3 giây)</option>
                <option value="1h">1 giờ gần nhất</option>
                <option value="24h">24 giờ gần nhất</option>
                <option value="168h">7 ngày gần nhất</option>
              </select>

              <button
                type="button"
                onClick={() => setIsTwoCol((prev) => !prev)}
                aria-label={isTwoCol ? 'Chuyển sang bố cục 1 cột' : 'Chuyển sang bố cục 2 cột'}
                aria-pressed={isTwoCol}
                title={isTwoCol ? 'Bố cục 2 cột' : 'Bố cục 1 cột'}
                className="hidden lg:inline-flex np-btn w-10 px-0"
              >
                <StateSwapIcon stateKey={isTwoCol ? 'two-col' : 'one-col'}>
                  {isTwoCol ? <LayoutGrid className="w-4 h-4" /> : <Rows3 className="w-4 h-4" />}
                </StateSwapIcon>
              </button>
            </>
          )}
        </div>
      </header>

      {/* 2. Unified 6-Cell Host Vitals Ledger Strip */}
      <section
        aria-label="Chỉ số tức thời hệ thống"
        className="np-card grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-[var(--ink)]/20 overflow-hidden"
      >
        <div className="px-4 py-3 flex flex-col justify-between gap-1 border-r md:border-r-0 border-[var(--ink)]/20">
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[var(--muted)]">
            <span>CPU Hệ thống</span>
            <Cpu className="w-3.5 h-3.5 text-[var(--ink-blue)]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-lg font-extrabold text-[var(--ink)] tabular-nums">
              {cpuPercent.toFixed(1)}%
            </span>
            <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
              Load {cpu.load1.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="px-4 py-3 flex flex-col justify-between gap-1">
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[var(--muted)]">
            <span>Bộ nhớ RAM</span>
            <Activity className="w-3.5 h-3.5 text-[var(--ink-green)]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-lg font-extrabold text-[var(--ink)] tabular-nums">
              {ramPercent.toFixed(1)}%
            </span>
            <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums truncate">
              {formatBytes(memory.usedBytes)}
            </span>
          </div>
        </div>

        <div className="px-4 py-3 flex flex-col justify-between gap-1 border-r md:border-r-0 border-[var(--ink)]/20">
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[var(--muted)]">
            <span>Nhiệt độ CPU</span>
            <Thermometer className="w-3.5 h-3.5 text-[var(--ink-red)]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-lg font-extrabold text-[var(--ink)] tabular-nums">
              {hasLiveTemp && temperature.celsius !== null ? `${temperature.celsius.toFixed(1)}°C` : 'N/A'}
            </span>
            <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums truncate">
              {temperature.maxCelsius ? `Max ${temperature.maxCelsius.toFixed(0)}°C` : 'Coretemp'}
            </span>
          </div>
        </div>

        <div className="px-4 py-3 flex flex-col justify-between gap-1">
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[var(--muted)]">
            <span>Điện năng</span>
            <Zap className="w-3.5 h-3.5 text-[var(--ink-amber)]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-lg font-extrabold text-[var(--ink)] tabular-nums">
              {power.supported ? `${power.watts.toFixed(1)}W` : 'N/A'}
            </span>
            <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums truncate">
              {power.supported ? `${power.dailyKWh.toFixed(2)} kWh/d` : 'AC'}
            </span>
          </div>
        </div>

        <div className="px-4 py-3 flex flex-col justify-between gap-1 border-r md:border-r-0 border-[var(--ink)]/20">
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[var(--muted)] truncate">
            <span className="truncate">Ổ đĩa ({selectedDisk.mountpoint})</span>
            <HardDrive className="w-3.5 h-3.5 text-[var(--ink-purple)] shrink-0" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-lg font-extrabold text-[var(--ink)] tabular-nums">
              {diskPercent.toFixed(1)}%
            </span>
            <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums truncate">
              {formatRate(diskIO.readBytesPerSec + diskIO.writeBytesPerSec)}
            </span>
          </div>
        </div>

        <div className="px-4 py-3 flex flex-col justify-between gap-1">
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[var(--muted)]">
            <span>Mạng & Tailscale</span>
            <Network className="w-3.5 h-3.5 text-[var(--ink-teal)]" />
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono text-xs font-bold tabular-nums">
            <span className="text-[var(--ink-green)] truncate">Rx {formatRate(totalRxBytes)}</span>
            <span className="text-[var(--ink-amber)] truncate">Tx {formatRate(totalTxBytes)}</span>
          </div>
        </div>
      </section>

      {/* 3. Segmented Report View Switcher (3 concise reports) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Chế độ báo cáo hiệu suất"
          className="inline-flex flex-wrap rounded-xl border-2 border-[var(--ink)] p-1 bg-[var(--paper-light)] gap-1 shadow-[2px_2px_0_var(--ink)]"
        >
          {(
            [
              { id: 'charts', label: 'Biểu đồ hiệu suất', icon: Activity },
              { id: 'breakdown', label: 'RAM Service & Docker', icon: Layers },
              { id: 'tailscale', label: 'Mạng Tailscale & NIC', icon: Network },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon
            const active = activeSection === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveSection(tab.id)}
                className={`relative px-3.5 py-2 min-h-9 rounded-lg text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer ${
                  active ? 'text-[var(--surface)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {active && (
                  <SlidingPill layoutId="np-overview-section" className="rounded-lg bg-[var(--ink)]" />
                )}
                <Icon className="w-3.5 h-3.5 relative z-10 shrink-0" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--muted)] tabular-nums">
          <span>Docker: {runningContainers.length} đang chạy ({formatBytes(totalDockerMemBytes)})</span>
          <span aria-hidden="true">·</span>
          <span>Service: {activeServices.length} active ({formatBytes(serviceMemExcludingRuntime)})</span>
        </div>
      </div>

      {/* SECTION A: Performance Telemetry Charts Grid (10 charts) */}
      {activeSection === 'charts' && (
        <div className={`grid gap-4 ${isTwoCol ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
          {/* Card 1: CPU Usage */}
          <TelemetryChartCard
            title="CPU Usage"
            subtitle={
              cpu.freqMHz && cpu.freqMHz > 0
                ? `Mức sử dụng ${cpu.cores} luồng · Xung ${cpu.freqMHz} MHz`
                : `Mức sử dụng vi xử lý (${cpu.cores} luồng)`
            }
            statText={`${cpuPercent.toFixed(1)}%`}
            isLoading={!isLive && historyLoading}
            error={!isLive ? historyError : null}
            onRetry={loadHistoricalSeries}
            option={cpuOption}
            controls={
              isLive && cpu.perCoreUsage && cpu.perCoreUsage.length > 0 ? (
                <div className="inline-flex rounded-lg border border-[var(--ink)] p-0.5 bg-[var(--paper-light)] gap-0.5">
                  <button
                    type="button"
                    onClick={() => setCpuMode('average')}
                    className={`relative px-2 py-1 text-[11px] font-bold rounded-md cursor-pointer ${
                      cpuMode === 'average'
                        ? 'text-[var(--surface)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {cpuMode === 'average' && (
                      <SlidingPill layoutId="np-cpu-mode" className="rounded-md bg-[var(--ink)]" />
                    )}
                    <span className="relative z-10">Trung bình</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCpuMode('perCore')}
                    className={`relative px-2 py-1 text-[11px] font-bold rounded-md cursor-pointer ${
                      cpuMode === 'perCore'
                        ? 'text-[var(--surface)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {cpuMode === 'perCore' && (
                      <SlidingPill layoutId="np-cpu-mode" className="rounded-md bg-[var(--ink)]" />
                    )}
                    <span className="relative z-10">Từng nhân</span>
                  </button>
                </div>
              ) : undefined
            }
            footer={
              cpu.perCoreUsage && cpu.perCoreUsage.length > 0 ? (
                <div className="flex flex-wrap gap-2 font-mono text-[11px] tabular-nums">
                  {cpu.perCoreUsage.map((pct, idx) => (
                    <span
                      key={idx}
                      className="px-2 py-0.5 rounded border border-[var(--border-ink)] bg-[var(--surface-note)] text-[var(--ink)]"
                    >
                      Core {idx}: {pct.toFixed(1)}%
                    </span>
                  ))}
                </div>
              ) : undefined
            }
          />

          {/* Card 2: Docker CPU Usage */}
          <TelemetryChartCard
            title="Docker CPU Usage"
            subtitle="Mức tải CPU thực tế của các container đang chạy"
            statText={dockerCpuChart.totalLabel}
            isLoading={dockerLoading}
            error={dockerError}
            onRetry={fetchDockerStats}
            option={dockerCpuChart.option}
            emptyMessage={
              runningContainers.length === 0
                ? 'Chưa có container Docker nào đang chạy.'
                : 'Không có container khớp bộ lọc hiện tại.'
            }
            controls={
              <input
                type="search"
                value={dockerCpuFilter}
                onChange={(e) => setDockerCpuFilter(e.target.value)}
                placeholder="Lọc container..."
                aria-label="Lọc container Docker CPU"
                className="np-input min-h-8 py-1 px-2.5 text-xs w-32 sm:w-36"
              />
            }
          />

          {/* Card 3: Memory Usage */}
          <TelemetryChartCard
            title="Memory Usage"
            subtitle={`Đang dùng ${formatBytes(memory.usedBytes)} / ${formatBytes(memory.totalBytes)}`}
            statText={`${ramPercent.toFixed(1)}%`}
            isLoading={!isLive && historyLoading}
            error={!isLive ? historyError : null}
            onRetry={loadHistoricalSeries}
            option={memOption}
            footer={
              <>
                <span className="font-mono tabular-nums">
                  Cache + Buffers: {formatBytes(cacheBufBytes)}
                </span>
                <span className="font-mono tabular-nums">
                  Swap: {formatBytes(memory.swapUsedBytes)} / {formatBytes(memory.swapTotalBytes)}
                </span>
              </>
            }
          />

          {/* Card 4: Docker Memory Usage */}
          <TelemetryChartCard
            title="Docker Memory Usage"
            subtitle="Bộ nhớ RAM sử dụng theo từng container Docker"
            statText={dockerMemChart.totalLabel}
            isLoading={dockerLoading}
            error={dockerError}
            onRetry={fetchDockerStats}
            option={dockerMemChart.option}
            emptyMessage={
              runningContainers.length === 0
                ? 'Chưa có container Docker nào đang chạy.'
                : 'Không có container khớp bộ lọc hiện tại.'
            }
            controls={
              <input
                type="search"
                value={dockerMemFilter}
                onChange={(e) => setDockerMemFilter(e.target.value)}
                placeholder="Lọc container..."
                aria-label="Lọc container Docker RAM"
                className="np-input min-h-8 py-1 px-2.5 text-xs w-32 sm:w-36"
              />
            }
            footer={
              memory.totalBytes > 0 ? (
                <>
                  <span className="font-mono tabular-nums">
                    Chiếm {((totalDockerMemBytes / memory.totalBytes) * 100).toFixed(1)}% RAM máy chủ
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveSection('breakdown')}
                    className="font-bold text-[var(--ink)] underline cursor-pointer"
                  >
                    Xem bảng chi tiết
                  </button>
                </>
              ) : undefined
            }
          />

          {/* Card 5: Temperature */}
          <TelemetryChartCard
            title="Temperature (Nhiệt độ)"
            subtitle="Cảm biến coretemp / hwmon đa nhân"
            statText={
              hasLiveTemp && temperature.celsius !== null ? `${temperature.celsius.toFixed(1)} °C` : 'N/A'
            }
            isLoading={!isLive && historyLoading}
            option={tempOption}
            emptyMessage={
              !hasLiveTemp && !hasHistTemp
                ? 'Máy chủ không cung cấp cảm biến nhiệt độ qua sysfs/hwmon.'
                : undefined
            }
            footer={
              temperature.sensors && temperature.sensors.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                  {temperature.sensors.map((s) => (
                    <span
                      key={s.label}
                      className={`px-2 py-0.5 rounded border border-[var(--ink)] ${
                        s.celsius >= 80
                          ? 'bg-[var(--pink)] text-[var(--ink-red)]'
                          : s.celsius >= 68
                          ? 'bg-[var(--yellow)] text-[var(--ink)]'
                          : 'bg-[var(--surface-note)] text-[var(--ink)]'
                      }`}
                    >
                      {s.label}: {s.celsius.toFixed(1)}°C
                    </span>
                  ))}
                  {temperature.maxCelsius && (
                    <span className="text-[var(--muted)]">
                      Đỉnh: {temperature.maxCelsius.toFixed(1)}°C
                    </span>
                  )}
                </div>
              ) : undefined
            }
          />

          {/* Card 6: Power Consumption */}
          <TelemetryChartCard
            title="Điện năng tiêu thụ (Power)"
            subtitle={
              power.source === 'rapl'
                ? 'Đo trực tiếp qua Intel RAPL powercap'
                : power.source === 'battery'
                ? 'Đo qua bộ điều khiển nguồn ACPI'
                : `Ước tính theo tải TDP (${power.idleWatts}W–${power.maxWatts}W)`
            }
            statText={power.supported ? `${power.watts.toFixed(1)} W` : 'N/A'}
            isLoading={!isLive && historyLoading}
            option={powerOption}
            emptyMessage={
              !hasLivePower && !hasHistPower
                ? 'Đang chờ mẫu công suất hệ thống đầu tiên...'
                : undefined
            }
            footer={
              power.supported ? (
                <div className="w-full flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                  <span>
                    ~{power.dailyKWh.toFixed(2)} kWh/ngày · ~{power.monthlyKWh.toFixed(1)} kWh/tháng
                  </span>
                  <span className="font-bold text-[var(--ink)]">
                    Dự tính: {formatVnd(power.monthlyCostVnd)}/tháng
                  </span>
                </div>
              ) : undefined
            }
          />

          {/* Card 7: Disk Usage */}
          <TelemetryChartCard
            title="Disk Usage"
            subtitle={`Phân vùng ${selectedDisk.mountpoint} (${selectedDisk.fsType})`}
            statText={`${diskPercent.toFixed(1)}%`}
            isLoading={!isLive && historyLoading}
            error={!isLive ? historyError : null}
            onRetry={loadHistoricalSeries}
            option={diskOption}
            controls={
              disks.length > 1 ? (
                <select
                  value={activeMount}
                  onChange={(e) => setSelectedMount(e.target.value)}
                  aria-label="Chọn phân vùng ổ đĩa"
                  className="np-select min-h-8 py-1 px-2 text-xs w-auto font-mono"
                >
                  {disks.map((d) => (
                    <option key={d.mountpoint} value={d.mountpoint}>
                      {d.mountpoint}
                    </option>
                  ))}
                </select>
              ) : undefined
            }
            footer={
              <div className="w-full space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                  <span>Đã dùng: {formatBytes(selectedDisk.usedBytes)}</span>
                  <span>Còn trống: {formatBytes(selectedDisk.freeBytes)}</span>
                </div>
                <AnimatedProgressBar valuePercent={diskPercent} fillColor="#6d28d9" />
              </div>
            }
          />

          {/* Card 8: Disk I/O */}
          <TelemetryChartCard
            title="Disk I/O Throughput"
            subtitle="Tốc độ đọc / ghi khối vật lý (Read / Write)"
            statText={`R ${formatRate(diskIO.readBytesPerSec)} · W ${formatRate(diskIO.writeBytesPerSec)}`}
            isLoading={!isLive && historyLoading}
            option={diskIoOption}
            footer={
              <>
                <span className="font-mono tabular-nums">
                  IOPS: R {diskIO.readIops.toFixed(0)} / W {diskIO.writeIops.toFixed(0)}
                </span>
                <span className="font-mono tabular-nums">
                  Tổng: R {formatBytes(diskIO.totalReadBytes)} / W {formatBytes(diskIO.totalWriteBytes)}
                </span>
              </>
            }
          />

          {/* Card 9: Bandwidth & Tailscale */}
          <TelemetryChartCard
            title="Bandwidth & Tailscale"
            subtitle={
              netScope === 'tailscale0'
                ? 'Lưu lượng qua VPN Tailscale (tailscale0)'
                : netScope === 'physical'
                ? 'Lưu lượng card mạng vật lý'
                : 'Lưu lượng toàn bộ giao diện mạng (Rx / Tx)'
            }
            statText={`Rx ${formatRate(totalRxBytes)}`}
            isLoading={!isLive && historyLoading}
            error={!isLive ? historyError : null}
            onRetry={loadHistoricalSeries}
            option={netOption}
            controls={
              <select
                value={netScope}
                onChange={(e) => setNetScope(e.target.value as NetScopeOption)}
                aria-label="Chọn giao diện mạng"
                className="np-select min-h-8 py-1 px-2 text-xs w-auto font-mono"
              >
                <option value="all">Tất cả NIC</option>
                <option value="tailscale0">Tailscale (tailscale0)</option>
                <option value="physical">Card vật lý</option>
              </select>
            }
            footer={
              <>
                <span className="font-mono tabular-nums">Nhận: {formatRate(totalRxBytes)}</span>
                <span className="font-mono tabular-nums">Gửi: {formatRate(totalTxBytes)}</span>
              </>
            }
          />

          {/* Card 10: Load Average */}
          <TelemetryChartCard
            title="Load Average"
            subtitle={
              isLive
                ? 'Hàng đợi tiến trình Linux (1m / 5m / 15m)'
                : 'Lịch sử Load 1m trên kho lưu trữ'
            }
            statText={`${cpu.load1.toFixed(2)} · ${cpu.load5.toFixed(2)} · ${cpu.load15.toFixed(2)}`}
            isLoading={!isLive && historyLoading}
            option={loadOption}
            emptyMessage={
              liveHistory.length === 0 && isLive ? 'Đang thu thập mẫu Load Average...' : undefined
            }
          />
        </div>
      )}

      {/* SECTION B: Systemd Services & Docker RAM/CPU Breakdown Report */}
      {activeSection === 'breakdown' && (
        <div className="space-y-4">
          {/* Host RAM Allocation Stacked Strip */}
          <section className="np-card p-4 sm:p-5 space-y-3" aria-label="Phân bổ bộ nhớ RAM máy chủ">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--ink)]">
                  Phân bổ RAM toàn máy chủ ({formatBytes(memory.totalBytes)})
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Tách riêng Docker Containers, Systemd Services (đã loại trừ docker/containerd để không đếm trùng) và phần khả dụng.
                </p>
              </div>
              <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg border border-[var(--ink)] bg-[var(--paper-light)] tabular-nums">
                Đang dùng: {formatBytes(memory.usedBytes)} ({ramPercent.toFixed(1)}%)
              </span>
            </div>

            <div className="h-5 w-full rounded-lg border-2 border-[var(--ink)] bg-[var(--paper-light)] overflow-hidden flex">
              <div
                style={{ width: `${dockerRamPct}%` }}
                title={`Docker Containers: ${formatBytes(totalDockerMemBytes)}`}
                className="h-full bg-[var(--blue)] border-r border-[var(--ink)]"
              />
              <div
                style={{ width: `${serviceRamPct}%` }}
                title={`Systemd Services: ${formatBytes(serviceMemExcludingRuntime)}`}
                className="h-full bg-[var(--yellow)] border-r border-[var(--ink)]"
              />
              <div
                style={{ width: `${otherKernelRamPct}%` }}
                title="Kernel / System Overhead"
                className="h-full bg-[var(--pink)] border-r border-[var(--ink)]"
              />
              <div
                style={{ width: `${freeAvailPct}%` }}
                title={`Khả dụng: ${formatBytes(memory.availableBytes)}`}
                className="h-full bg-[var(--green)]"
              />
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
              <div className="np-surface-note p-2.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-[var(--ink)]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[var(--blue)] border border-[var(--ink)] shrink-0" />
                  Docker
                </span>
                <span className="font-bold">{formatBytes(totalDockerMemBytes)}</span>
              </div>
              <div className="np-surface-note p-2.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-[var(--ink)]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[var(--yellow)] border border-[var(--ink)] shrink-0" />
                  Services
                </span>
                <span className="font-bold">{formatBytes(serviceMemExcludingRuntime)}</span>
              </div>
              <div className="np-surface-note p-2.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-[var(--ink)]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[var(--pink)] border border-[var(--ink)] shrink-0" />
                  Cache/Buf
                </span>
                <span className="font-bold">{formatBytes(cacheBufBytes)}</span>
              </div>
              <div className="np-surface-note p-2.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-[var(--ink)]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[var(--green)] border border-[var(--ink)] shrink-0" />
                  Khả dụng
                </span>
                <span className="font-bold">{formatBytes(memory.availableBytes)}</span>
              </div>
            </div>
          </section>

          {/* Bar charts side-by-side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TelemetryChartCard
              title="Top 10 Systemd Services"
              subtitle="Mức tiêu thụ cgroup v2 thực tế của các dịch vụ đang chạy"
              statText={formatBytes(serviceMemExcludingRuntime)}
              isLoading={servicesLoading && services.length === 0}
              error={servicesError}
              onRetry={fetchServiceStats}
              option={servicesBarOption}
              heightClass="h-64"
              emptyMessage="Chưa thu thập được thông số cgroup cho systemd services."
              controls={
                <button
                  type="button"
                  onClick={() => setServiceSort((prev) => (prev === 'mem' ? 'cpu' : 'mem'))}
                  className="np-btn min-h-8 px-2.5 py-1 text-xs"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                  <span>{serviceSort === 'mem' ? 'Theo RAM' : 'Theo CPU'}</span>
                </button>
              }
            />

            <TelemetryChartCard
              title="Top Docker Containers (RAM)"
              subtitle="Bộ nhớ sử dụng thực tế (RSS/Working Set) trên từng container"
              statText={`${formatBytes(totalDockerMemBytes)} · ${totalDockerCpu.toFixed(1)}% CPU`}
              isLoading={dockerLoading && containers.length === 0}
              error={dockerError}
              onRetry={fetchDockerStats}
              option={containersBarOption}
              heightClass="h-64"
              emptyMessage="Không có container Docker nào đang chạy."
            />
          </div>

          {/* Systemd Service RAM/CPU Table */}
          <section className="np-card p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--ink)]">
                  Báo cáo RAM & CPU theo Systemd Service
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Đọc trực tiếp từ /sys/fs/cgroup/system.slice — hiển thị {filteredServicesBreakdown.length} dịch vụ đang hoạt động.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={serviceSearch}
                  onChange={(e) => setServiceSearch(e.target.value)}
                  placeholder="Lọc tên service..."
                  aria-label="Lọc bảng RAM service"
                  className="np-input min-h-9 py-1 px-2.5 text-xs w-44 font-mono"
                />
                {canUserViewTab(currentUser, 'services') && (
                  <button
                    type="button"
                    onClick={() => onNavigate && onNavigate('services')}
                    className="np-btn text-xs min-h-9"
                  >
                    Mở trang Services
                  </button>
                )}
              </div>
            </div>

            {filteredServicesBreakdown.length === 0 ? (
              <EmptyState
                icon={<Activity className="w-5 h-5" />}
                title="Không có service khớp bộ lọc"
                description="Thử xóa từ khóa tìm kiếm để xem toàn bộ dịch vụ đang chạy."
                action={
                  serviceSearch ? (
                    <button
                      type="button"
                      onClick={() => setServiceSearch('')}
                      className="np-btn text-xs"
                    >
                      Xóa bộ lọc
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Bảng RAM và CPU trên Systemd Services">
                <table className="np-table">
                  <thead>
                    <tr>
                      <th>Service Unit</th>
                      <th>PID</th>
                      <th>RAM (Cgroup)</th>
                      <th>% RAM Host</th>
                      <th>CPU %</th>
                      <th>Tasks</th>
                      <th>Nhóm</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredServicesBreakdown.slice(0, 15).map((svc) => {
                      const mem = svc.memoryBytes || 0
                      const hostPct = memory.totalBytes > 0 ? (mem / memory.totalBytes) * 100 : 0
                      return (
                        <tr key={svc.name}>
                          <td data-label="Service Unit">
                            <div className="text-left min-w-0">
                              <div className="font-mono font-bold text-xs text-[var(--ink)] break-all">
                                {svc.name}
                              </div>
                              <div className="text-[11px] text-[var(--muted)] truncate max-w-xs">
                                {svc.description}
                              </div>
                            </div>
                          </td>
                          <td data-label="PID" className="font-mono text-xs tabular-nums">
                            {svc.mainPid > 0 ? svc.mainPid : '—'}
                          </td>
                          <td data-label="RAM" className="font-mono text-xs font-bold tabular-nums">
                            {mem > 0 ? formatBytes(mem) : '—'}
                          </td>
                          <td data-label="% RAM Host" className="font-mono text-xs tabular-nums">
                            {mem > 0 ? `${hostPct.toFixed(1)}%` : '—'}
                          </td>
                          <td data-label="CPU %" className="font-mono text-xs tabular-nums">
                            {(svc.cpuPercent || 0).toFixed(2)}%
                          </td>
                          <td data-label="Tasks" className="font-mono text-xs tabular-nums">
                            {svc.tasksCurrent || '—'}
                          </td>
                          <td data-label="Nhóm">
                            <StatusBadge
                              tone={svc.isProtected ? 'pink' : 'blue'}
                              icon={svc.isProtected ? 'lock' : 'ok'}
                              label={svc.isProtected ? 'Lõi hệ thống' : 'Ứng dụng'}
                            />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Docker Containers Resource Table */}
          <section className="np-card p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--ink)]">
                  Báo cáo Hiệu suất & RAM theo Docker Container
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  CPU %, RAM/Limit, Net I/O, Block I/O và số tiến trình thực tế từng container.
                </p>
              </div>
              {canUserViewTab(currentUser, 'docker') && (
                <button
                  type="button"
                  onClick={() => onNavigate && onNavigate('docker')}
                  className="np-btn text-xs min-h-9"
                >
                  Mở trang Docker
                </button>
              )}
            </div>

            {sortedContainersBreakdown.length === 0 ? (
              <EmptyState
                icon={<Layers className="w-5 h-5" />}
                title="Chưa có container Docker nào"
                description="Không phát hiện container nào qua Docker Engine socket."
              />
            ) : (
              <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Bảng tài nguyên Docker containers">
                <table className="np-table">
                  <thead>
                    <tr>
                      <th>Container</th>
                      <th>Trạng thái</th>
                      <th>CPU %</th>
                      <th>RAM / Limit</th>
                      <th>Net I/O (Rx / Tx)</th>
                      <th>Block I/O (R / W)</th>
                      <th>PIDs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedContainersBreakdown.map((c) => {
                      const limitLabel = c.memoryLimitBytes > 0 ? formatBytes(c.memoryLimitBytes) : '∞'
                      const pctLimit =
                        c.memoryLimitBytes > 0 ? ((c.memoryUsageBytes || 0) / c.memoryLimitBytes) * 100 : 0
                      return (
                        <tr key={c.id}>
                          <td data-label="Container">
                            <div className="text-left min-w-0">
                              <div className="font-mono font-bold text-xs text-[var(--ink)] break-all">
                                {c.name}
                              </div>
                              <div className="font-mono text-[11px] text-[var(--muted)] truncate max-w-xs">
                                {c.image}
                              </div>
                            </div>
                          </td>
                          <td data-label="Trạng thái">
                            <StatusBadge
                              tone={c.state === 'running' ? 'green' : 'neutral'}
                              icon={c.state === 'running' ? 'ok' : 'paused'}
                              label={c.state}
                            />
                          </td>
                          <td data-label="CPU %" className="font-mono text-xs font-bold tabular-nums">
                            {c.state === 'running' ? `${(c.cpuPercent || 0).toFixed(2)}%` : '—'}
                          </td>
                          <td data-label="RAM / Limit" className="font-mono text-xs tabular-nums">
                            {c.state === 'running' ? (
                              <div>
                                <span className="font-bold">{formatBytes(c.memoryUsageBytes || 0)}</span>
                                <span className="text-[var(--muted)]"> / {limitLabel}</span>
                                {c.memoryLimitBytes > 0 && (
                                  <span className="text-[11px] text-[var(--muted)] block">
                                    ({pctLimit.toFixed(1)}%)
                                  </span>
                                )}
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td data-label="Net I/O" className="font-mono text-xs tabular-nums">
                            {c.state === 'running'
                              ? `${formatBytes(c.netRxBytes || 0)} / ${formatBytes(c.netTxBytes || 0)}`
                              : '—'}
                          </td>
                          <td data-label="Block I/O" className="font-mono text-xs tabular-nums">
                            {c.state === 'running'
                              ? `${formatBytes(c.blockReadBytes || 0)} / ${formatBytes(c.blockWriteBytes || 0)}`
                              : '—'}
                          </td>
                          <td data-label="PIDs" className="font-mono text-xs tabular-nums">
                            {c.state === 'running' && c.pids ? c.pids : '—'}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* SECTION C: Tailscale Mesh & Network Interfaces Report */}
      {activeSection === 'tailscale' && (
        <div className="space-y-4">
          {/* Tailscale Mesh Summary */}
          <section className="np-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--ink)]">
                    Trạng thái Mạng Mesh Tailscale
                  </h2>
                  <StatusBadge
                    tone={tailscale?.connected ? 'green' : 'yellow'}
                    icon={tailscale?.connected ? 'ok' : 'warn'}
                    label={tailscale?.backendState || (tailscale?.connected ? 'Running' : 'Disconnected')}
                  />
                </div>
                <p className="text-xs font-mono text-[var(--muted)]">
                  {tailscale?.dnsName || tailscale?.hostname || host.hostname}
                  {tailscale?.version ? ` · v${tailscale.version}` : ''}
                  {tailscale?.relay ? ` · DERP home: ${tailscale.relay.toUpperCase()}` : ''}
                </p>
              </div>

              {onRefreshTailscale && (
                <button
                  type="button"
                  onClick={handleManualTailscaleRefresh}
                  disabled={refreshingTs}
                  className="np-btn text-xs min-h-9"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${refreshingTs ? 'animate-spin motion-reduce:animate-none' : ''}`}
                  />
                  <span>Làm mới Tailscale</span>
                </button>
              )}
            </div>

            {!tailscale ? (
              <ErrorBanner
                title="Chưa có dữ liệu Tailscale"
                message="Không truy vấn được trạng thái tailscale status --json trên máy chủ."
                onRetry={onRefreshTailscale}
              />
            ) : (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs tabular-nums">
                <div className="np-surface-note p-3 space-y-1">
                  <div className="font-sans text-[11px] font-bold text-[var(--muted)]">Tailscale IPv4</div>
                  <div className="font-bold text-sm text-[var(--ink)] flex items-center justify-between gap-2">
                    <span>{tailscale.ip || '—'}</span>
                    {tailscale.ip && (
                      <button
                        type="button"
                        onClick={() => handleCopyIp(tailscale.ip)}
                        aria-label="Sao chép IP Tailscale"
                        className="inline-flex items-center justify-center w-7 h-7 rounded border border-[var(--border-ink)] bg-[var(--surface)] hover:bg-[var(--yellow)] cursor-pointer"
                      >
                        <StateSwapIcon stateKey={copiedIp ? 'copied' : 'copy'}>
                          {copiedIp ? (
                            <Check className="w-3.5 h-3.5 text-[var(--ink-green)]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </StateSwapIcon>
                      </button>
                    )}
                  </div>
                  {tailscale.ipv6 && (
                    <div className="text-[10px] text-[var(--muted)] truncate">{tailscale.ipv6}</div>
                  )}
                </div>

                <div className="np-surface-note p-3 space-y-1">
                  <div className="font-sans text-[11px] font-bold text-[var(--muted)]">Thiết bị trong Mesh</div>
                  <div className="font-bold text-sm text-[var(--ink)]">
                    {tailscale.activePeers} Online / {tailscale.totalPeers ?? tailscale.peers.length} Tổng
                  </div>
                  <div className="text-[11px] text-[var(--muted)]">Peer hoạt động qua tunnel</div>
                </div>

                <div className="np-surface-note p-3 space-y-1">
                  <div className="font-sans text-[11px] font-bold text-[var(--muted)]">Băng thông tailscale0</div>
                  <div className="font-bold text-sm text-[var(--ink-green)]">
                    Rx {formatRate(tailscale.tailscaleRxPerSec ?? tsNic?.rxBytesPerSec ?? 0)}
                  </div>
                  <div className="font-bold text-xs text-[var(--ink-amber)]">
                    Tx {formatRate(tailscale.tailscaleTxPerSec ?? tsNic?.txBytesPerSec ?? 0)}
                  </div>
                </div>

                <div className="np-surface-note p-3 space-y-1">
                  <div className="font-sans text-[11px] font-bold text-[var(--muted)]">Tổng lưu lượng Tunnel</div>
                  <div className="font-bold text-sm text-[var(--ink)]">
                    Rx {formatBytes(tailscale.tailscaleRxTotal ?? tsNic?.rxBytes ?? 0)}
                  </div>
                  <div className="text-[11px] text-[var(--muted)]">
                    Tx {formatBytes(tailscale.tailscaleTxTotal ?? tsNic?.txBytes ?? 0)}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Tailscale Peers Table */}
          <section className="np-card p-4 sm:p-5 space-y-3">
            <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--ink)]">
              Danh sách Peer trong Tailnet ({tailscale?.peers?.length || 0})
            </h2>

            {!tailscale || tailscale.peers.length === 0 ? (
              <EmptyState
                icon={<Wifi className="w-5 h-5" />}
                title="Không có peer Tailscale nào"
                description="Chưa phát hiện thiết bị ngang hàng nào trong tailnet hiện tại."
              />
            ) : (
              <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Bảng thiết bị Tailscale peers">
                <table className="np-table">
                  <thead>
                    <tr>
                      <th>Thiết bị</th>
                      <th>Tailscale IP</th>
                      <th>Kết nối (Direct / DERP)</th>
                      <th>Lưu lượng (Rx / Tx)</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tailscale.peers.map((peer) => (
                      <tr key={peer.ip + peer.hostname}>
                        <td data-label="Thiết bị">
                          <div className="text-left">
                            <div className="font-mono font-bold text-xs text-[var(--ink)]">
                              {peer.hostname}
                            </div>
                            <div className="font-mono text-[11px] text-[var(--muted)]">
                              {peer.os} {peer.user ? `· ${peer.user}` : ''}
                            </div>
                          </div>
                        </td>
                        <td data-label="Tailscale IP" className="font-mono text-xs font-bold tabular-nums">
                          {peer.ip}
                        </td>
                        <td data-label="Kết nối" className="font-mono text-xs">
                          {peer.direct ? (
                            <span className="text-[var(--ink-green)] font-bold">
                              Direct ({peer.curAddr})
                            </span>
                          ) : peer.relay ? (
                            <span className="text-[var(--ink-amber)]">
                              Relay ({peer.relay.toUpperCase()})
                            </span>
                          ) : (
                            <span className="text-[var(--muted)]">{peer.status || '—'}</span>
                          )}
                        </td>
                        <td data-label="Lưu lượng" className="font-mono text-xs tabular-nums">
                          {formatBytes(peer.rxBytes || 0)} / {formatBytes(peer.txBytes || 0)}
                        </td>
                        <td data-label="Trạng thái">
                          <div className="flex flex-col items-end sm:items-start gap-0.5">
                            <StatusBadge
                              tone={peer.online ? 'green' : 'neutral'}
                              icon={peer.online ? 'ok' : 'paused'}
                              label={peer.online ? 'Online' : 'Offline'}
                            />
                            {!peer.online && peer.lastSeen && (
                              <span className="font-mono text-[10px] text-[var(--muted)]">
                                {formatLastSeen(peer.lastSeen)}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* All Host Network Interfaces Table */}
          <section className="np-card p-4 sm:p-5 space-y-3">
            <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--ink)]">
              Giao diện mạng trên Host ({networks.length})
            </h2>
            <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Bảng giao diện mạng trên máy chủ">
              <table className="np-table">
                <thead>
                  <tr>
                    <th>Interface</th>
                    <th>Trạng thái</th>
                    <th>Nhận / giây (Rx)</th>
                    <th>Gửi / giây (Tx)</th>
                    <th>Tổng Rx / Tx</th>
                  </tr>
                </thead>
                <tbody>
                  {networks.map((nic) => (
                    <tr key={nic.name}>
                      <td data-label="Interface" className="font-mono text-xs font-bold text-[var(--ink)]">
                        {nic.name}
                      </td>
                      <td data-label="Trạng thái">
                        <StatusBadge
                          tone={nic.isUp ? 'green' : 'neutral'}
                          icon={nic.isUp ? 'ok' : 'paused'}
                          label={nic.isUp ? 'UP' : 'DOWN'}
                        />
                      </td>
                      <td data-label="Rx/s" className="font-mono text-xs text-[var(--ink-green)] tabular-nums">
                        {formatRate(nic.rxBytesPerSec)}
                      </td>
                      <td data-label="Tx/s" className="font-mono text-xs text-[var(--ink-amber)] tabular-nums">
                        {formatRate(nic.txBytesPerSec)}
                      </td>
                      <td data-label="Tổng Rx / Tx" className="font-mono text-xs tabular-nums">
                        {formatBytes(nic.rxBytes)} / {formatBytes(nic.txBytes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* 4. Chunked Quick-Launch Operations Strip (<= 4 items per group, RBAC-filtered) */}
      {quickToolGroups.length > 0 && (
        <section aria-label="Điều hướng nhanh công cụ" className="np-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold tracking-tight text-[var(--ink)]">
              Lối tắt quản trị máy chủ
            </h2>
            <span className="font-mono text-[11px] text-[var(--muted)]">
              Phím tắt: nhấn{' '}
              <kbd className="px-1.5 py-0.5 rounded border border-[var(--ink)] bg-[var(--paper-light)] font-bold">
                g
              </kbd>{' '}
              + ký tự đầu phân hệ
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1 border-t border-dashed border-[var(--border-ink)]">
            {quickToolGroups.map((grp) => (
              <div key={grp.group} className="space-y-2">
                <div className="text-[11px] font-bold text-[var(--muted)]">{grp.group}</div>
                <div className="flex flex-wrap gap-2">
                  {grp.items.map((tool) => {
                    const Icon = tool.icon
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => onNavigate && onNavigate(tool.id)}
                        className="np-btn text-xs min-h-11"
                      >
                        <Icon className="w-4 h-4 text-[var(--muted)]" strokeWidth={1.75} />
                        <span>{tool.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
