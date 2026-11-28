import type { ComponentChildren, CSSProperties } from 'preact'

import type { Item } from '@deck/shared'
import { renderWidget } from './widgets/index.tsx'
import type { DeckClient, DeckState } from './client.ts'

const ICONS: Record<string, string> = {
  lock: '🔒',
  camera: '📷',
  play: '▶️',
  next: '⏭️',
  previous: '⏮️',
  copy: '📋',
  paste: '📄',
  activity: '📊',
  'volume-down': '🔉',
  'volume-up': '🔊',
  'volume-mute': '🔇',
}

export type TileProps = {
  item: Item
  pageId: string
  state: DeckState
  client: DeckClient
  onNavigate(page: string): void
  onProcesses(sort: 'cpu' | 'memory'): void
}

export function Tile(props: TileProps): ComponentChildren {
  const { item } = props
  const tileStyle = item.style ?? 'tint'

  const style: CSSProperties = {
    gridColumn: `${item.x + 1} / span ${item.w}`,
    gridRow: `${item.y + 1} / span ${item.h}`,
  }
  if (item.color !== undefined) {
    ;(style as Record<string, unknown>)['--tile-color'] = item.color
  }

  function handleTap(): void {
    if (item.kind !== 'button') return
    const action = item.action
    if (action !== undefined && action.type === 'page') {
      props.onNavigate(action.page)
      return
    }
    props.client.sendAction(props.pageId, item.id)
  }

  return (
    <div
      class={`tile tile--${tileStyle}${item.hideLabel === true ? ' tile--no-label' : ''}`}
      style={style}
      role="button"
      tabIndex={0}
      onClick={handleTap}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') handleTap()
      }}
    >
      {item.kind === 'widget' ? (
        renderWidget({
          item,
          state: props.state,
          onControl: (control, value) => props.client.sendControl(props.pageId, item.id, control, value),
          onOpenProcesses: props.onProcesses,
          pageId: props.pageId,
          sendPluginCardAction: props.client.sendPluginCardAction,
        })
      ) : (
        <div class="tile__button">
          {item.icon !== undefined && <span class="tile__icon">{ICONS[item.icon] ?? item.icon}</span>}
          {item.hideLabel !== true && <span class="tile__label">{item.label}</span>}
        </div>
      )}
    </div>
  )
}
