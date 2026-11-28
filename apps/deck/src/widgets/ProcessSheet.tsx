import type { ComponentChildren } from 'preact'

import type { ProcessInfo } from '@deck/shared'

export type ProcessSheetProps = {
  sort: 'cpu' | 'memory'
  processes: ProcessInfo[]
  onClose(): void
}

export function ProcessSheet({ sort, processes, onClose }: ProcessSheetProps): ComponentChildren {
  return (
    <div class="sheet" onClick={onClose}>
      <div class="sheet__panel" onClick={(event) => event.stopPropagation()}>
        <div class="sheet__header">
          <strong>Top processes ({sort})</strong>
          <button onClick={onClose}>Close</button>
        </div>
        <ul class="sheet__list">
          {processes.length === 0 && <li class="sheet__empty">Waiting for process data…</li>}
          {processes.map((process) => (
            <li key={process.pid}>
              <span>{process.name}</span>
              <span>
                {process.cpu.toFixed(0)} ms · {process.memory.toFixed(0)} MB
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
