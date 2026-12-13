import React from 'react'
import ReactECharts from 'echarts-for-react'
import { Loader2, AlertTriangle, RefreshCw } from 'lucide-react'
import { useShouldReduceMotion } from '../../lib/motion'

export interface PaperSeriesConfig {
  name: string
  data: Array<number | null>
  color: string
  fillColor?: string
  stack?: string
  smooth?: boolean
}

export function createPaperChartOption({
  times,
  series,
  yAxisFormatter,
  yMin,
  yMax,
  showLegend = false,
  tooltipFormatter,
  animate = false,
}: {
  times: string[]
  series: PaperSeriesConfig[]
  yAxisFormatter?: (value: number) => string
  yMin?: number
  yMax?: number
  showLegend?: boolean
  tooltipFormatter?: (params: unknown) => string
  animate?: boolean
}) {
  return {
    animation: animate,
    animationDuration: 260,
    backgroundColor: 'transparent',
    grid: {
      top: showLegend ? 30 : 12,
      right: 12,
      bottom: 8,
      left: 8,
      containLabel: true,
    },
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#161513',
      borderColor: '#161513',
      borderWidth: 1,
      padding: [8, 10],
      textStyle: {
        color: '#f7f5f0',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
      },
      axisPointer: {
        type: 'line',
        lineStyle: {
          color: 'rgba(22, 21, 19, 0.35)',
          type: 'dashed',
        },
      },
      ...(tooltipFormatter ? { formatter: tooltipFormatter } : {}),
    },
    ...(showLegend
      ? {
          legend: {
            top: 0,
            right: 8,
            itemWidth: 10,
            itemHeight: 6,
            textStyle: {
              color: '#46443f',
              fontSize: 11,
              fontFamily: 'Be Vietnam Pro, sans-serif',
            },
          },
        }
      : {}),
    xAxis: {
      type: 'category',
      data: times,
      boundaryGap: false,
      axisLine: { lineStyle: { color: 'rgba(22, 21, 19, 0.28)' } },
      axisTick: { show: false },
      axisLabel: {
        color: '#636059',
        fontSize: 10,
        fontFamily: 'JetBrains Mono, monospace',
        hideOverlap: true,
      },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      min: yMin ?? 0,
      ...(yMax !== undefined ? { max: yMax } : {}),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: '#636059',
        fontSize: 10,
        fontFamily: 'JetBrains Mono, monospace',
        formatter: yAxisFormatter,
      },
      splitLine: {
        lineStyle: {
          color: 'rgba(22, 21, 19, 0.12)',
          type: 'dashed',
        },
      },
    },
    series: series.map((s) => ({
      name: s.name,
      type: 'line',
      smooth: s.smooth ?? 0.25,
      showSymbol: false,
      symbolSize: 5,
      ...(s.stack ? { stack: s.stack } : {}),
      data: s.data,
      lineStyle: {
        width: 1.85,
        color: s.color,
      },
      itemStyle: {
        color: s.color,
      },
      ...(s.fillColor
        ? {
            areaStyle: {
              color: s.fillColor,
            },
          }
        : {}),
    })),
  }
}

export interface PaperBarItem {
  label: string
  value: number
  color: string
  extra?: string
}

export function createPaperBarOption({
  items,
  valueFormatter,
  seriesName = 'Giá trị',
  animate = false,
}: {
  items: PaperBarItem[]
  valueFormatter?: (value: number) => string
  seriesName?: string
  animate?: boolean
}) {
  const ordered = [...items].reverse()
  return {
    animation: animate,
    animationDuration: 260,
    backgroundColor: 'transparent',
    grid: {
      top: 8,
      right: 20,
      bottom: 8,
      left: 8,
      containLabel: true,
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: '#161513',
      borderColor: '#161513',
      borderWidth: 1,
      padding: [8, 10],
      textStyle: {
        color: '#f7f5f0',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
      },
      valueFormatter: valueFormatter,
    },
    xAxis: {
      type: 'value',
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: '#636059',
        fontSize: 10,
        fontFamily: 'JetBrains Mono, monospace',
        formatter: valueFormatter,
      },
      splitLine: {
        lineStyle: {
          color: 'rgba(22, 21, 19, 0.12)',
          type: 'dashed',
        },
      },
    },
    yAxis: {
      type: 'category',
      data: ordered.map((item) => item.label),
      axisLine: { lineStyle: { color: 'rgba(22, 21, 19, 0.28)' } },
      axisTick: { show: false },
      axisLabel: {
        color: '#161513',
        fontSize: 11,
        fontFamily: 'JetBrains Mono, monospace',
        width: 150,
        overflow: 'truncate',
      },
    },
    series: [
      {
        name: seriesName,
        type: 'bar',
        barMaxWidth: 18,
        data: ordered.map((item) => ({
          value: item.value,
          itemStyle: {
            color: item.color,
            borderColor: '#161513',
            borderWidth: 1.5,
            borderRadius: [0, 4, 4, 0],
          },
        })),
      },
    ],
  }
}

interface TelemetryChartCardProps {
  title: string
  subtitle: string
  statText?: string
  controls?: React.ReactNode
  option?: Record<string, unknown>
  isLoading?: boolean
  error?: string | null
  onRetry?: () => void
  emptyMessage?: string
  footer?: React.ReactNode
  heightClass?: string
}

export const TelemetryChartCard: React.FC<TelemetryChartCardProps> = ({
  title,
  subtitle,
  statText,
  controls,
  option,
  isLoading = false,
  error = null,
  onRetry,
  emptyMessage,
  footer,
  heightClass = 'h-48 sm:h-52',
}) => {
  const shouldReduce = useShouldReduceMotion()

  return (
    <section className="np-card-chart p-4 sm:p-5 flex flex-col justify-between min-w-0">
      {/* Header matching Beszel card layout */}
      <div className="flex flex-wrap items-start justify-between gap-2.5 mb-3">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--ink)] leading-snug">
            {title}
          </h2>
          <p className="text-xs text-[var(--muted)] mt-0.5 truncate">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {statText && (
            <span className="px-2 py-0.5 rounded-md border border-[var(--ink)] bg-[var(--paper-light)] font-mono text-xs font-bold text-[var(--ink)] tabular-nums">
              {statText}
            </span>
          )}
          {controls}
        </div>
      </div>

      {/* Body */}
      <div className={`w-full ${heightClass} relative min-w-0`}>
        {isLoading ? (
          <div className="w-full h-full rounded-lg border border-dashed border-[var(--border-ink)] bg-[var(--surface-note)] flex items-center justify-center gap-2 text-xs text-[var(--muted)]">
            <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none text-[var(--ink)]" />
            <span>Đang tải chuỗi số liệu...</span>
          </div>
        ) : error ? (
          <div className="w-full h-full rounded-lg border border-[var(--ink)] bg-[var(--pink)] p-4 flex flex-col items-center justify-center gap-2 text-center">
            <AlertTriangle className="w-5 h-5 text-[var(--accent-dark)]" />
            <p className="text-xs font-semibold text-[var(--ink)]">{error}</p>
            {onRetry && (
              <button type="button" onClick={onRetry} className="np-btn text-xs">
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Thử lại</span>
              </button>
            )}
          </div>
        ) : emptyMessage ? (
          <div className="w-full h-full rounded-lg border border-dashed border-[var(--border-ink)] bg-[var(--surface-note)] p-4 flex items-center justify-center text-center text-xs text-[var(--muted)]">
            {emptyMessage}
          </div>
        ) : option ? (
          <ReactECharts
            option={shouldReduce ? { ...option, animation: false } : option}
            style={{ height: '100%', width: '100%' }}
            opts={{ renderer: 'canvas' }}
            notMerge={true}
          />
        ) : null}
      </div>

      {footer && (
        <div className="mt-3 pt-2.5 border-t border-dashed border-[var(--border-ink)] text-xs text-[var(--muted)] flex flex-wrap items-center justify-between gap-2">
          {footer}
        </div>
      )}
    </section>
  )
}
