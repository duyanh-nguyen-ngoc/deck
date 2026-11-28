import type { ComponentChildren } from 'preact'

import type { WidgetItem } from '@deck/shared'
import type { WidgetProps } from './types.ts'

export function ValueWidget({ item, state }: WidgetProps): ComponentChildren {
  const key = (item as WidgetItem).pushKey ?? ''
  const value = state.pushed[key]

  if (value === undefined || value === null) {
    return (
      <div class="value">
        <span class="value__label">{(item as WidgetItem).label ?? key}</span>
        <span class="value__number">—</span>
      </div>
    )
  }

  return (
    <div class="value">
      <span class="value__label">{(item as WidgetItem).label ?? key}</span>
      <span class="value__number">{value.value}</span>
      {value.sub !== undefined && <span class="value__sub">{value.sub}</span>}
    </div>
  )
}

export function NotificationsWidget({ state }: WidgetProps): ComponentChildren {
  const latest = state.notifications[0]
  return (
    <div class="value">
      <span class="value__label">Notifications</span>
      <span class="value__number">{state.notifications.length}</span>
      {latest !== undefined && <span class="value__sub">{latest.title}</span>}
    </div>
  )
}
