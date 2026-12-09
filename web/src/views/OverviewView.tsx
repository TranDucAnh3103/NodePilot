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
} from 'lucide-react'
import {
  HostSnapshot,
  User,
  LiveTelemetrySample,
  TailscaleInfo,
  Container,
  MetricSeries,
} from '../types'
import { getContainers, getHistorySeries } from '../lib/api'
import { isUserRoot, canUserViewTab } from '../lib/permissions'
import { StatusBadge } from '../components/ui/Primitives'
import { TelemetryChartCard, createPaperChartOption } from '../components/ui/TelemetryChartCard'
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
}

type TimeframeOption = 'live' | '1h' | '24h' | '168h'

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

export const OverviewView: React.FC<OverviewViewProps> = ({
  snapshot,
  liveHistory,
  tailscale,
  isStale = false,
  currentUser,
  onNavigate,
}) => {
  const [copiedIp, setCopiedIp] = useState(false)
  const [timeframe, setTimeframe] = useState<TimeframeOption>('live')
  const [isTwoCol, setIsTwoCol] = useState(true)
  const [cpuMode, setCpuMode] = useState<'average' | 'perCore'>('average')
  const [selectedMount, setSelectedMount] = useState<string>('')
  const [dockerCpuFilter, setDockerCpuFilter] = useState('')
  const [dockerMemFilter, setDockerMemFilter] = useState('')

  // Real Docker container rolling telemetry
  const [containers, setContainers] = useState<Container[]>([])
  const [dockerHistory, setDockerHistory] = useState<DockerSample[]>([])
  const [dockerLoading, setDockerLoading] = useState(true)
  const [dockerError, setDockerError] = useState<string | null>(null)

  // Historical SQLite metric series for 1h / 24h / 168h timeframes
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [historyData, setHistoryData] = useState<{
    cpu?: MetricSeries
    memUsed?: MetricSeries
    memAvailable?: MetricSeries
    diskUsed?: MetricSeries
    netRx?: MetricSeries
    netTx?: MetricSeries
    temp?: MetricSeries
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

  useEffect(() => {
    fetchDockerStats()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchDockerStats()
      }
    }, 10000)

    const onVisChange = () => {
      if (document.visibilityState === 'visible') {
        fetchDockerStats()
      }
    }
    document.addEventListener('visibilitychange', onVisChange)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisChange)
    }
  }, [fetchDockerStats])

  // Load historical SQLite series when timeframe !== 'live'
  const loadHistoricalSeries = useCallback(async () => {
    if (timeframe === 'live') return
    setHistoryLoading(true)
    setHistoryError(null)
    try {
      const [cpu, memUsed, memAvailable, diskUsed, netRx, netTx, temp] = await Promise.all([
        getHistorySeries('cpu.usage', 'host', timeframe),
        getHistorySeries('mem.used', 'host', timeframe),
        getHistorySeries('mem.available', 'host', timeframe),
        getHistorySeries('disk.used', activeMount, timeframe),
        getHistorySeries('net.rx', 'all', timeframe),
        getHistorySeries('net.tx', 'all', timeframe),
        getHistorySeries('temp', 'host', timeframe).catch(() => undefined),
      ])
      setHistoryData({ cpu, memUsed, memAvailable, diskUsed, netRx, netTx, temp })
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
  const networks = snapshot.networks || []
  const temperature = snapshot.temperature || { supported: false, celsius: null }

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

  const totalRxBytes = networks.reduce((acc, n) => acc + (n.rxBytesPerSec || 0), 0)
  const totalTxBytes = networks.reduce((acc, n) => acc + (n.txBytesPerSec || 0), 0)

  const tailscaleIp = tailscale?.connected && tailscale.ip ? tailscale.ip : null

  const handleCopyIp = (ip: string) => {
    navigator.clipboard.writeText(ip)
    setCopiedIp(true)
    setTimeout(() => setCopiedIp(false), 2000)
  }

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
          const palette = DOCKER_PALETTE[idx % DOCKER_PALETTE.length]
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
  const runningContainers = containers.filter((c) => c.state === 'running')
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

  // 3. Memory Usage Option (two-band forest green area chart)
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

  // 4. Disk Usage Option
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

  // 5. Bandwidth Option
  const netOption = (() => {
    if (!isLive && historyData.netRx) {
      const rxPts = historyData.netRx.points
      const txPts = historyData.netTx?.points || []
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

    return createPaperChartOption({
      times: liveTimes,
      showLegend: true,
      yAxisFormatter: (v) => (v >= 1024 ? `${(v / 1024).toFixed(1)}M` : `${v}K`),
      series: [
        {
          name: 'Nhận (Rx)',
          data: liveHistory.map((s) => Math.round(s.rxBytesPerSec / 1024)),
          color: '#15803d',
          fillColor: 'rgba(221, 235, 211, 0.72)',
        },
        {
          name: 'Gửi (Tx)',
          data: liveHistory.map((s) => Math.round(s.txBytesPerSec / 1024)),
          color: '#b45309',
          fillColor: 'rgba(245, 224, 122, 0.45)',
        },
      ],
    })
  })()

  // 6. Load Average Option
  const loadOption = createPaperChartOption({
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

  // 7. Temperature Option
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
            name: 'Nhiệt độ',
            data: pts.map((p) => Number(p.value.toFixed(1))),
            color: '#b91c1c',
            fillColor: 'rgba(244, 201, 211, 0.65)',
          },
        ],
      })
    }
    if (hasLiveTemp) {
      return createPaperChartOption({
        times: liveTimes,
        yAxisFormatter: (v) => `${v}°C`,
        series: [
          {
            name: 'Nhiệt độ',
            data: liveHistory.map((s) => (s.tempCelsius !== null ? Number(s.tempCelsius.toFixed(1)) : null)),
            color: '#b91c1c',
            fillColor: 'rgba(244, 201, 211, 0.65)',
          },
        ],
      })
    }
    return undefined
  })()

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
      {/* 1. Beszel-inspired Single-Band Host Summary & Timeframe Header */}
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
              </span>
            </span>
          </div>
        </div>

        {/* Right Controls: Timeframe selector + 2-col/1-col Layout Toggle */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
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
        </div>
      </header>

      {/* Unified 4-cell Host Vitals Ledger Strip (single cohesive container, zero card clutter) */}
      <section
        aria-label="Chỉ số tức thời hệ thống"
        className="np-card grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--ink)]/20 overflow-hidden"
      >
        <div className="px-4 py-3 flex flex-col justify-between gap-1 border-r border-[var(--ink)]/20 lg:border-r-0">
          <span className="text-[11px] font-bold text-[var(--muted)]">CPU Hệ thống</span>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-lg sm:text-xl font-extrabold text-[var(--ink)] tabular-nums">
              {cpuPercent.toFixed(1)}%
            </span>
            <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
              Load {cpu.load1.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="px-4 py-3 flex flex-col justify-between gap-1">
          <span className="text-[11px] font-bold text-[var(--muted)]">Bộ nhớ RAM</span>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-lg sm:text-xl font-extrabold text-[var(--ink)] tabular-nums">
              {ramPercent.toFixed(1)}%
            </span>
            <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums truncate">
              {formatBytes(memory.usedBytes)}
            </span>
          </div>
        </div>

        <div className="px-4 py-3 flex flex-col justify-between gap-1 border-r border-[var(--ink)]/20 lg:border-r-0">
          <span className="text-[11px] font-bold text-[var(--muted)] truncate">
            Ổ đĩa ({selectedDisk.mountpoint})
          </span>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-lg sm:text-xl font-extrabold text-[var(--ink)] tabular-nums">
              {diskPercent.toFixed(1)}%
            </span>
            <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums truncate">
              Trống {formatBytes(selectedDisk.freeBytes)}
            </span>
          </div>
        </div>

        <div className="px-4 py-3 flex flex-col justify-between gap-1">
          <span className="text-[11px] font-bold text-[var(--muted)]">Băng thông mạng</span>
          <div className="flex items-baseline justify-between gap-2 font-mono text-xs font-bold text-[var(--ink)] tabular-nums">
            <span className="text-[var(--ink-green)]">Rx {formatRate(totalRxBytes)}</span>
            <span className="text-[var(--ink-amber)]">Tx {formatRate(totalTxBytes)}</span>
          </div>
        </div>
      </section>

      {/* 2. Beszel-Style Telemetry Chart Grid */}
      <div className={`grid gap-4 ${isTwoCol ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
        {/* Card 1: CPU Usage */}
        <TelemetryChartCard
          title="CPU Usage"
          subtitle="Mức sử dụng vi xử lý toàn hệ thống"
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
        />

        {/* Card 2: Docker CPU Usage */}
        <TelemetryChartCard
          title="Docker CPU Usage"
          subtitle="Mức tải CPU của các container đang chạy"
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
                Cache + Buffers: {formatBytes((memory.cachedBytes || 0) + (memory.buffersBytes || 0))}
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
          subtitle="Bộ nhớ RAM sử dụng theo container"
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
        />

        {/* Card 5: Disk Usage */}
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

        {/* Card 6: Bandwidth */}
        <TelemetryChartCard
          title="Bandwidth"
          subtitle="Lưu lượng mạng (Nhận Rx / Gửi Tx)"
          statText={`Rx ${formatRate(totalRxBytes)}`}
          isLoading={!isLive && historyLoading}
          error={!isLive ? historyError : null}
          onRetry={loadHistoricalSeries}
          option={netOption}
          footer={
            <>
              <span className="font-mono tabular-nums">Nhận: {formatRate(totalRxBytes)}</span>
              <span className="font-mono tabular-nums">Gửi: {formatRate(totalTxBytes)}</span>
            </>
          }
        />

        {/* Card 7: Load Average */}
        <TelemetryChartCard
          title="Load Average"
          subtitle="Hàng đợi tiến trình Linux (1m / 5m / 15m)"
          statText={`${cpu.load1.toFixed(2)} · ${cpu.load5.toFixed(2)} · ${cpu.load15.toFixed(2)}`}
          option={loadOption}
          emptyMessage={
            liveHistory.length === 0 ? 'Đang thu thập mẫu Load Average...' : undefined
          }
        />

        {/* Card 8: Temperature */}
        <TelemetryChartCard
          title="Temperature"
          subtitle="Cảm biến nhiệt độ phần cứng máy chủ"
          statText={hasLiveTemp && temperature.celsius !== null ? `${temperature.celsius.toFixed(1)} °C` : 'N/A'}
          isLoading={!isLive && historyLoading}
          option={tempOption}
          emptyMessage={
            !hasLiveTemp && !hasHistTemp
              ? 'Máy chủ không cung cấp cảm biến nhiệt độ qua sysfs/hwmon.'
              : undefined
          }
        />
      </div>

      {/* 3. Chunked Quick-Launch Operations Strip (<= 4 items per group, RBAC-filtered) */}
      {quickToolGroups.length > 0 && (
        <section aria-label="Điều hướng nhanh công cụ" className="np-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold tracking-tight text-[var(--ink)]">
              Lối tắt quản trị máy chủ
            </h2>
            <span className="font-mono text-[11px] text-[var(--muted)]">
              Phím tắt: nhấn <kbd className="px-1.5 py-0.5 rounded border border-[var(--ink)] bg-[var(--paper-light)] font-bold">g</kbd> + ký tự đầu phân hệ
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
