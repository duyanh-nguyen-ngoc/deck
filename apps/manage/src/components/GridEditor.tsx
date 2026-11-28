import type { JSX } from 'react'
import type { Layout } from '@deck/shared'

export type GridEditorProps = {
  layout: Layout
  onChange(next: Layout): void
}

/** Placeholder â€” the interactive editor lands in task 16. */
export function GridEditor({ layout }: GridEditorProps): JSX.Element {
  return (
    <div className="card">
      <h2 className="text-lg font-semibold mb-2">Layout Editor</h2>
      <p className="text-sm muted">
        {layout.pages.length} pages Â· {layout.pages.reduce((sum, page) => sum + page.items.length, 0)} tiles.
        Editing controls arrive in the next task.
      </p>
    </div>
  )
}

