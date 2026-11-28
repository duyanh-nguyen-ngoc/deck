import type { JSX } from 'react'

import { TILE_STYLES } from '@deck/shared'
import type { Layout, Theme, TileStyle } from '@deck/shared'

export type ThemeEditorProps = {
  layout: Layout
  onChange(next: Layout): void
}

const PRESETS: Array<{ name: string; theme: Theme }> = [
  {
    name: 'Deck Dark',
    theme: { mode: 'dark', accent: '#4f8cff', background: '#0b0f14', tile: '#161c24', text: '#e8eef7', muted: '#8b98a9', radius: 16, gap: 8, tileStyle: 'tint', preset: 'Deck Dark' },
  },
  {
    name: 'Deck Light',
    theme: { mode: 'light', accent: '#2563eb', background: '#f2f4f8', tile: '#ffffff', text: '#12161c', muted: '#637084', radius: 16, gap: 8, tileStyle: 'tint', preset: 'Deck Light' },
  },
  {
    name: 'Tokyo Night',
    theme: { mode: 'dark', accent: '#7aa2f7', background: '#1a1b26', tile: '#24283b', text: '#c0caf5', muted: '#7a8499', radius: 12, gap: 10, tileStyle: 'outline', preset: 'Tokyo Night' },
  },
  {
    name: 'Catppuccin Mocha',
    theme: { mode: 'dark', accent: '#cba6f7', background: '#1e1e2e', tile: '#313244', text: '#cdd6f4', muted: '#a6adc8', radius: 18, gap: 8, tileStyle: 'tint', preset: 'Catppuccin Mocha' },
  },
  {
    name: 'Cyberpunk',
    theme: { mode: 'dark', accent: '#f3e600', background: '#0d0221', tile: '#1b0b3b', text: '#00f0ff', muted: '#ff2fb9', radius: 4, gap: 6, tileStyle: 'outline', preset: 'Cyberpunk' },
  },
]

export function ThemeEditor({ layout, onChange }: ThemeEditorProps): JSX.Element {
  const theme = layout.theme

  function patch(next: Partial<Theme>): void {
    onChange({ ...layout, theme: { ...theme, ...next, preset: undefined } })
  }

  function applyPreset(preset: Theme): void {
    onChange({ ...layout, theme: { ...preset } })
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <section className="card">
        <h2 className="text-lg font-semibold mb-3">Presets</h2>
        <div className="flex flex-col gap-2">
          {PRESETS.map((preset) => (
            <button
              key={preset.name}
              className={`text-left px-3 py-2 rounded-lg text-sm ${theme.preset === preset.name ? 'bg-blue-500 text-slate-950' : 'bg-white/5'}`}
              onClick={() => applyPreset(preset.theme)}
            >
              {preset.name}
            </button>
          ))}
        </div>
        <p className="text-xs muted mt-3">
          Editing any token switches the theme to custom. Changes preview live in the Layout tab.
        </p>
      </section>

      <section className="card">
        <h2 className="text-lg font-semibold mb-3">Tokens</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs muted">Mode
            <select className="field mt-1" value={theme.mode} onChange={(event) => patch({ mode: event.target.value as Theme['mode'] })}>
              <option value="dark">dark</option><option value="light">light</option><option value="auto">auto</option>
            </select>
          </label>
          <label className="text-xs muted">Default tile style
            <select className="field mt-1" value={theme.tileStyle} onChange={(event) => patch({ tileStyle: event.target.value as TileStyle })}>
              {TILE_STYLES.map((style) => <option key={style} value={style}>{style}</option>)}
            </select>
          </label>
          {(['accent', 'background', 'tile', 'text', 'muted'] as const).map((key) => (
            <label key={key} className="text-xs muted flex items-center gap-2">
              <input type="color" value={theme[key]} onChange={(event) => patch({ [key]: event.target.value })} className="w-10 h-10 rounded border border-white/20 bg-transparent" />
              <span className="flex-1">{key}
                <input className="field mt-1" value={theme[key]} onChange={(event) => patch({ [key]: event.target.value })} />
              </span>
            </label>
          ))}
          <label className="text-xs muted">Radius ({theme.radius}px)
            <input type="range" min={0} max={40} value={theme.radius} className="w-full mt-2" onChange={(event) => patch({ radius: Number(event.target.value) })} />
          </label>
          <label className="text-xs muted">Gap ({theme.gap}px)
            <input type="range" min={0} max={24} value={theme.gap} className="w-full mt-2" onChange={(event) => patch({ gap: Number(event.target.value) })} />
          </label>
        </div>
      </section>
    </div>
  )
}
