import type { ComponentChildren } from 'preact'

import type { WidgetProps } from './types.ts'
import { ClockWidget } from './ClockWidget.tsx'
import { MetricWidget } from './MetricWidget.tsx'
import { NowPlayingWidget } from './NowPlayingWidget.tsx'
import { WeatherWidget } from './WeatherWidget.tsx'
import { NotificationsWidget, ValueWidget } from './ValueWidget.tsx'
import { PluginWidget } from './PluginWidget.tsx'

/** Maps a widget kind to its renderer. */
export function renderWidget(props: WidgetProps): ComponentChildren {
  switch (props.item.widget) {
    case 'clock':
      return <ClockWidget {...props} />
    case 'cpu':
    case 'memory':
    case 'gpu':
    case 'network':
    case 'uptime':
      return <MetricWidget {...props} />
    case 'nowplaying':
      return <NowPlayingWidget {...props} />
    case 'weather':
      return <WeatherWidget {...props} />
    case 'value':
      return <ValueWidget {...props} />
    case 'notifications':
      return <NotificationsWidget {...props} />
    case 'plugin':
      return <PluginWidget {...props} />
    default:
      return <span class="widget-placeholder">{props.item.widget}</span>
  }
}
