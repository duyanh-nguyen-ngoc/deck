import type { ComponentChildren } from 'preact'

import type { WidgetItem } from '@deck/shared'
import type { WidgetProps } from './types.ts'

type ChartKind = 'sparkline' | 'area' | 'bars' | 'gauge' | 'ring' | 'bar' | 'number'

function points(values: number[], width: number, height: number): string {
  if (values.length === 0) return ''
  const max = Math.max(1, ...values)
  return values
    .map((value, index) => {
      const x = values.length === 1 ? 0 : (index / (values.length - 1)) * width
      const y = height - (Math.max(0, value) / max) * height
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
}

function Chart({ chart, values, percent }: { chart: ChartKind; values: number[]; percent: number }) {
  if (chart === 'number') return <span class="metric__number">{Math.round(percent)}%</span>

  if (chart === 'bar') {
    return (
      <div class="metric__bar-track">
        <div class="metric__bar-fill" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
      </div>
    )
  }

  if (chart === 'ring' || chart === 'gauge') {
    const radius = chart === 'ring' ? 36 : 34
    const circumference = 2 * Math.PI * radius
    const offset = circumference * (1 - Math.min(100, Math.max(0, percent)) / 100)
    return (
      <svg class="metric__gauge" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={radius} fill="none" stroke="currentColor" stroke-width="8" opacity="0.18" />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke="var(--accent)"
          stroke-width="8"
          stroke-linecap="round"
          stroke-dasharray={circumference}
          stroke-dashoffset={offset}
          transform="rotate(-90 50 50)"
        />
        <text x="50" y="56" text-anchor="middle" font-size="18" fill="currentColor">
          {Math.round(percent)}%
        </text>
      </svg>
    )
  }

  const width = 100
  const height = 40
  const series = values.length > 0 ? values : [percent]

  if (chart === 'bars') {
    const max = Math.max(1, ...series)
    return (
      <svg class="metric__chart" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
        {series.slice(-24).map((value, index) => {
          const barWidth = width / Math.max(1, Math.min(24, series.length))
          const barHeight = (value / max) * height
          return (
            <rect
              key={index}
              x={index * barWidth}
              y={height - barHeight}
              width={Math.max(1, barWidth - 1)}
              height={barHeight}
              fill="var(--accent)"
              opacity="0.8"
            />
          )
        })}
      </svg>
    )
  }

  const coords = points(series, width, height)
  return (
    <svg class="metric__chart" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      {chart === 'area' && (
        <polygon points={`0,${height} ${coords} ${width},${height}`} fill="var(--accent)" opacity="0.25" />
      )}
      <polyline points={coords} fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" />
    </svg>
  )
}

export function MetricWidget({ item, state, onOpenProcesses }: WidgetProps): ComponentChildren {
  const kind = (item as WidgetItem).widget
  const stats = state.stats
  const chart = ((item as WidgetItem).metric?.chart ?? 'sparkline') as ChartKind

  let percent = 0
  let values: number[] = []
  let detail = ''

  if (stats !== null) {
    if (kind === 'cpu') {
      percent = stats.cpu
      values = stats.history?.cpu ?? []
      detail = 'CPU'
    } else if (kind === 'memory') {
      percent = stats.memory.percent
      values = stats.history?.memory ?? []
      detail = `${Math.round(stats.memory.percent)}% RAM`
    } else if (kind === 'gpu') {
      percent = stats.gpu?.percent ?? 0
      detail = stats.gpu === null ? 'GPU n/a' : `${Math.round(percent)}% GPU`
    } else if (kind === 'network') {
      percent = Math.min(100, (stats.network.rxPerSec / 12_500_000) * 100)
      values = stats.history?.rxPerSec ?? []
      detail = `${(stats.network.rxPerSec / 1024).toFixed(0)} KB/s`
    } else if (kind === 'uptime') {
      const hours = Math.floor(stats.uptimeSec / 3600)
      detail = `${hours}h ${Math.floor((stats.uptimeSec % 3600) / 60)}m`
      percent = Math.min(100, (stats.uptimeSec / 86_400) * 100)
      values = []
    }
  }

  function open(): void {
    if (kind === 'cpu') onOpenProcesses('cpu')
    else if (kind === 'memory') onOpenProcesses('memory')
  }

  return (
    <div class={`metric metric--${kind}`} onClick={open}>
      <span class="metric__title">{detail || kind}</span>
      <Chart chart={chart} values={values} percent={percent} />
    </div>
  )
}
