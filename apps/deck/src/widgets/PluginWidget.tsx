import type { ComponentChildren } from 'preact'

import type { PluginPayload } from '@deck/shared'
import type { WidgetProps } from './types.ts'

type Data = Record<string, unknown>
type CardNode = {
  type?: string
  text?: string
  label?: string
  value?: unknown
  action?: string
  args?: Record<string, string | number | boolean>
  tone?: string
  children?: CardNode[]
  min?: number
  max?: number
  style?: string
}

function asData(value: unknown): Data {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Data
    : {}
}

function num(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function tone(toneValue: unknown): string {
  return toneValue === 'warn' || toneValue === 'error' || toneValue === 'good' ? String(toneValue) : ''
}

function safeImageSrc(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const src = value.trim()
  if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(src)) return src
  if (/^https?:\/\//i.test(src)) return src
  return null
}

function Sparkline({ values, label, min, max }: { values: number[]; label?: string; min?: number; max?: number }): ComponentChildren {
  if (values.length === 0) return <span class="muted">No data</span>
  const low = min ?? Math.min(...values)
  const high = max ?? Math.max(...values)
  const span = high - low || 1
  const points = values
    .map((value, index) => {
      const x = values.length === 1 ? 0 : (index / (values.length - 1)) * 100
      const y = 40 - ((Math.max(low, Math.min(high, value)) - low) / span) * 40
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  return (
    <div class="plugin-chart">
      {label !== undefined && <span class="plugin-caption">{label}</span>}
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
        <polyline points={points} fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" />
      </svg>
    </div>
  )
}

function CardTree({
  node,
  pageId,
  itemId,
  onAction,
}: {
  node: CardNode
  pageId: string
  itemId: string
  onAction(action: string, args?: Record<string, string | number | boolean>): void
}): ComponentChildren {
  const nodeType = node.type ?? 'text'

  if (nodeType === 'row' || nodeType === 'col') {
    return (
      <div class={nodeType === 'row' ? 'plugin-card-row' : 'plugin-card-col'}>
        {(node.children ?? []).map((child, index) => (
          <CardTree key={index} node={child} pageId={pageId} itemId={itemId} onAction={onAction} />
        ))}
      </div>
    )
  }

  if (nodeType === 'button') {
    return (
      <button
        class="plugin-card-button"
        onClick={() => onAction(str(node.action), node.args)}
      >
        {str(node.label ?? node.text, 'Press')}
      </button>
    )
  }

  if (nodeType === 'ring') {
    const value = num(node.value)
    const min = node.min ?? 0
    const max = node.max ?? 1
    const ratio = Math.max(0, Math.min(1, (value - min) / (max - min || 1)))
    const circumference = 2 * Math.PI * 34
    return (
      <svg class="plugin-ring" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="34" fill="none" stroke="currentColor" stroke-width="8" opacity="0.2" />
        <circle cx="50" cy="50" r="34" fill="none" stroke="var(--accent)" stroke-width="8" stroke-linecap="round" stroke-dasharray={circumference} stroke-dashoffset={circumference * (1 - ratio)} transform="rotate(-90 50 50)" />
      </svg>
    )
  }

  return (
    <span class={`plugin-card-text${tone(node.tone) !== '' ? ` tone--${tone(node.tone)}` : ''}`}>
      {str(node.text ?? node.label)}
      {node.value !== undefined && <strong> {str(node.value)}</strong>}
    </span>
  )
}

/** Renders only structured JSON from plugins — never HTML or inline scripts. */
export function PluginWidget({ item, state, pageId, sendPluginCardAction }: WidgetProps): ComponentChildren {
  const plugin = item.kind === 'widget' ? item.plugin : undefined
  const payload = state.pluginItems[item.id] ?? (plugin === undefined ? undefined : state.pluginItems[plugin.id])

  if (payload === undefined) {
    return <div class="plugin-widget plugin-widget--loading">Waiting for plugin…</div>
  }
  if ('error' in payload) {
    return <div class="plugin-widget plugin-widget--error">{payload.error}</div>
  }

  const data = asData(payload.data)

  switch (payload.render) {
    case 'stat':
      return (
        <div class={`plugin-stat${tone(data.tone) !== '' ? ` tone--${tone(data.tone)}` : ''}`}>
          {data.label !== undefined && <span class="plugin-caption">{str(data.label)}</span>}
          <strong class="plugin-stat__value">{str(data.value, '—')}</strong>
          {data.sub !== undefined && <span class="plugin-caption">{str(data.sub)}</span>}
        </div>
      )

    case 'gauge': {
      const value = Math.max(0, Math.min(1, num(data.value)))
      const circumference = 2 * Math.PI * 34
      return (
        <div class="plugin-gauge">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="34" fill="none" stroke="currentColor" stroke-width="8" opacity="0.2" />
            <circle cx="50" cy="50" r="34" fill="none" stroke="var(--accent)" stroke-width="8" stroke-linecap="round" stroke-dasharray={circumference} stroke-dashoffset={circumference * (1 - value)} transform="rotate(-90 50 50)" />
          </svg>
          <span class="plugin-gauge__text">{str(data.text, `${Math.round(value * 100)}%`)}</span>
          {data.label !== undefined && <span class="plugin-caption">{str(data.label)}</span>}
        </div>
      )
    }

    case 'text':
      return (
        <div class="plugin-text">
          {data.title !== undefined && <strong>{str(data.title)}</strong>}
          <span class={data.mono === true ? 'plugin-mono' : ''}>{str(data.text)}</span>
        </div>
      )

    case 'list': {
      const entries = Array.isArray(data.items) ? data.items as Data[] : []
      return (
        <div class="plugin-list">
          {entries.slice(0, 12).map((entry, index) => (
            <div key={index} class="plugin-list__row">
              <span>{str(entry.label)}</span>
              <strong>{str(entry.value)}</strong>
            </div>
          ))}
        </div>
      )
    }

    case 'chart': {
      const values = Array.isArray(data.values) ? data.values.map((value) => num(value)) : []
      return <Sparkline values={values} label={data.label === undefined ? undefined : str(data.label)} min={data.min === undefined ? undefined : num(data.min)} max={data.max === undefined ? undefined : num(data.max)} />
    }

    case 'image': {
      const src = safeImageSrc(data.src)
      return src === null
        ? <div class="plugin-widget--error">Invalid image</div>
        : <img class="plugin-image" src={src} alt={str(data.alt, '')} style={{ objectFit: data.fit === 'contain' ? 'contain' : 'cover' }} />
    }

    case 'status': {
      const ok = data.ok === true
      return (
        <div class={`plugin-status ${ok ? 'tone--good' : 'tone--error'}`}>
          <strong>{ok ? '●' : '●'} {str(data.label)}</strong>
          {data.detail !== undefined && <span class="plugin-caption">{str(data.detail)}</span>}
        </div>
      )
    }

    case 'card': {
      const nodes = Array.isArray(data.nodes) ? data.nodes as CardNode[] : [data as CardNode]
      return (
        <div class="plugin-card">
          {nodes.map((node, index) => (
            <CardTree
              key={index}
              node={node}
              pageId={pageId ?? ''}
              itemId={item.id}
              onAction={(action, args) => {
                sendPluginCardAction?.(pageId ?? '', item.id, action, args)
              }}
            />
          ))}
        </div>
      )
    }
  }
}
