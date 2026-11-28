import type { JSX } from 'react'
import type { Layout } from '@deck/shared'

export type ThemeEditorProps = {
  layout: Layout
  onChange(next: Layout): void
}

/** Placeholder â€” presets and token editing land in task 17. */
export function ThemeEditor({ layout }: ThemeEditorProps): JSX.Element {
  return (
    <div className="card">
      <h2 className="text-lg font-semibold mb-2">Theme</h2>
      <p className="text-sm muted">Current preset: {layout.theme.preset ?? 'custom'}. Controls arrive in the next task.</p>
    </div>
  )
}

