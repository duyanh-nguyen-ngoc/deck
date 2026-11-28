import type { ComponentChildren } from 'preact'

import type { WidgetProps } from './types.ts'

/** Widget dispatcher — real widget components are added in task 14. */
export function renderWidget(props: WidgetProps): ComponentChildren {
  return <span class="widget-placeholder">{props.item.widget}</span>
}
