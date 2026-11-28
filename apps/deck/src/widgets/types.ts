import type { WidgetItem } from '@deck/shared'
import type { DeckState, ControlCommand } from '../client.ts'

export type WidgetProps = {
  item: WidgetItem
  state: DeckState
  onControl(control: ControlCommand, value?: number): void
  onOpenProcesses(sort: 'cpu' | 'memory'): void
}
