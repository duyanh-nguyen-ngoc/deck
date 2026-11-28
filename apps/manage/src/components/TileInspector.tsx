import { useEffect, useState } from 'react'
import type { JSX, KeyboardEvent } from 'react'

import {
  ACTION_TYPES,
  CLOCK_STYLES,
  CHART_STYLES,
  TILE_STYLES,
} from '@deck/shared'
import type { Action, ButtonItem, Item, MacroStep, TileStyle, WidgetItem } from '@deck/shared'
import { api } from '../api.ts'
import type { AppInfo } from '../api.ts'

export type PluginActionOption = { pluginId: string; actionId: string; label: string }

export type TileInspectorProps = {
  item: Item | null
  onChange(next: Item): void
  pluginActions?: PluginActionOption[]
}

const SWATCHES = ['#4f8cff', '#48d597', '#f0a35e', '#ff6b6b', '#b78bff', '#ffffff']

function HotkeyRecorder({ value, onChange }: { value: string; onChange(keys: string): void }): JSX.Element {
  const [recording, setRecording] = useState(false)

  function capture(event: KeyboardEvent<HTMLInputElement>): void {
    event.preventDefault()
    event.stopPropagation()

    if (event.key === 'Escape') {
      setRecording(false)
      return
    }

    const modifiers: string[] = []
    if (event.ctrlKey) modifiers.push('ctrl')
    if (event.shiftKey) modifiers.push('shift')
    if (event.altKey) modifiers.push('alt')
    if (event.metaKey) modifiers.push('win')

    let key = event.key.toLowerCase()
    if (key === ' ') key = 'space'
    else if (key === 'escape') key = 'esc'
    else if (key.length > 1 && !/^f\d{1,2}$/.test(key)) return

    onChange([...modifiers, key].join('+'))
    setRecording(false)
  }

  return (
    <label className="block text-xs mt-2">
      Hotkey
      <input
        className="field mt-1"
        value={recording ? 'Press keys… (Esc to cancel)' : value}
        readOnly
        onKeyDown={capture}
        onFocus={() => setRecording(true)}
        onBlur={() => setRecording(false)}
      />
    </label>
  )
}

function AppPicker({ onPick }: { onPick(app: AppInfo): void }): JSX.Element {
  const [apps, setApps] = useState<AppInfo[]>([])
  const [query, setQuery] = useState('')
  const [icons, setIcons] = useState<Record<string, string>>({})

  useEffect(() => {
    void api.getApps().then(setApps).catch(() => undefined)
  }, [])

  const visible = apps
    .filter((app) => app.name.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 60)
  const visibleIds = visible.map((app) => app.id).join(',')

  useEffect(() => {
    for (const app of visible) {
      if (icons[app.id] !== undefined) continue
      void api.getAppIcon(app.id).then((icon) => {
        if (icon !== null) setIcons((current) => ({ ...current, [app.id]: icon }))
      }).catch(() => undefined)
    }
  }, [visibleIds])

  return (
    <div className="mt-3">
      <div className="text-xs muted mb-1">Installed Windows apps</div>
      <input className="field" placeholder="Search apps…" value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="max-h-52 overflow-auto mt-2 space-y-1">
        {visible.map((app) => (
          <button
            key={app.id}
            className="w-full flex items-center gap-2 text-left px-2 py-1.5 rounded hover:bg-white/10"
            onClick={() => onPick(app)}
            title={app.target}
          >
            {icons[app.id] !== undefined && <img src={icons[app.id]} alt="" className="w-5 h-5 object-contain" />}
            <span className="text-xs truncate">{app.name}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function MacroEditor({ steps, onChange }: { steps: MacroStep[]; onChange(steps: MacroStep[]): void }): JSX.Element {
  function update(index: number, step: MacroStep): void {
    const next = steps.slice()
    next[index] = step
    onChange(next)
  }

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs muted">Macro steps ({steps.length}/25)</span>
        <button
          className="btn btn--ghost"
          onClick={() => onChange([...steps, { action: { type: 'lock' }, delayMs: 0 }])}
        >
          + Step
        </button>
      </div>
      {steps.map((step, index) => (
        <div key={index} className="border border-white/10 rounded-lg p-2 mb-2 space-y-2">
          <div className="flex gap-2 items-center">
            <span className="text-xs muted">#{index + 1}</span>
            <select
              className="field"
              value={step.action.type}
              onChange={(event) => {
                const type = event.target.value
                const action: Action = type === 'hotkey'
                  ? { type: 'hotkey', keys: 'ctrl+c' }
                  : type === 'type'
                    ? { type: 'type', text: '' }
                    : type === 'media'
                      ? { type: 'media', command: 'playpause' }
                      : type === 'volume'
                        ? { type: 'volume', command: 'up' }
                        : { type: 'lock' }
                update(index, { ...step, action })
              }}
            >
              {['lock', 'hotkey', 'type', 'media', 'volume'].map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
            <button className="btn btn--danger" onClick={() => onChange(steps.filter((_, i) => i !== index))}>×</button>
          </div>
          {step.action.type === 'hotkey' && (
            <HotkeyRecorder value={step.action.keys} onChange={(keys) => update(index, { ...step, action: { type: 'hotkey', keys } })} />
          )}
          {step.action.type === 'type' && (
            <input className="field" value={step.action.text} onChange={(event) => update(index, { ...step, action: { type: 'type', text: event.target.value } })} />
          )}
          <label className="block text-xs muted">
            Delay (ms)
            <input
              className="field mt-1"
              type="number"
              min={0}
              max={10000}
              value={step.delayMs ?? 0}
              onChange={(event) => update(index, { ...step, delayMs: Number(event.target.value) })}
            />
          </label>
        </div>
      ))}
    </div>
  )
}

function ActionEditor({
  action,
  onChange,
  pluginActions = [],
}: {
  action: Action | undefined
  onChange(action: Action | undefined): void
  pluginActions?: PluginActionOption[]
}): JSX.Element {
  const type = action?.type ?? 'lock'

  function changeType(nextType: string): void {
    const next: Action =
      nextType === 'open' ? { type: 'open', target: '' }
        : nextType === 'hotkey' ? { type: 'hotkey', keys: 'ctrl+c' }
          : nextType === 'type' ? { type: 'type', text: '' }
            : nextType === 'shell' ? { type: 'shell', command: '' }
              : nextType === 'media' ? { type: 'media', command: 'playpause' }
                : nextType === 'volume' ? { type: 'volume', command: 'up' }
                  : nextType === 'page' ? { type: 'page', page: 'home' }
                    : nextType === 'screenshot' ? { type: 'screenshot', mode: 'region' }
                      : nextType === 'macro' ? { type: 'macro', steps: [] }
                        : nextType === 'plugin' ? {
                            type: 'plugin' as const,
                            plugin: pluginActions[0]?.pluginId ?? '',
                            action: pluginActions[0]?.actionId ?? '',
                          }
                          : { type: 'lock' }
    onChange(next)
  }

  return (
    <div className="mt-4">
      <label className="block text-xs muted">
        Action
        <select className="field mt-1" value={type} onChange={(event) => changeType(event.target.value)}>
          {ACTION_TYPES.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
        </select>
      </label>

      {action?.type === 'open' && (
        <>
          <label className="block text-xs mt-2">Target<input className="field mt-1" value={action.target} onChange={(event) => onChange({ ...action, target: event.target.value })} /></label>
          <AppPicker onPick={(app) => onChange({ type: 'open', target: app.target })} />
        </>
      )}
      {action?.type === 'hotkey' && <HotkeyRecorder value={action.keys} onChange={(keys) => onChange({ type: 'hotkey', keys })} />}
      {action?.type === 'type' && <label className="block text-xs mt-2">Text<input className="field mt-1" value={action.text} onChange={(event) => onChange({ type: 'type', text: event.target.value })} /></label>}
      {action?.type === 'shell' && (
        <>
          <label className="block text-xs mt-2">Command<input className="field mt-1" value={action.command} onChange={(event) => onChange({ type: 'shell', command: event.target.value })} /></label>
          <p className="text-xs text-amber-400 mt-1">Warning: shell tiles execute commands on the PC.</p>
        </>
      )}
      {action?.type === 'media' && (
        <label className="block text-xs mt-2">Command<select className="field mt-1" value={action.command} onChange={(event) => onChange({ type: 'media', command: event.target.value as 'playpause' | 'next' | 'previous' })}>
          <option value="playpause">playpause</option><option value="next">next</option><option value="previous">previous</option>
        </select></label>
      )}
      {action?.type === 'volume' && (
        <label className="block text-xs mt-2">Command<select className="field mt-1" value={action.command} onChange={(event) => onChange({ type: 'volume', command: event.target.value as 'up' | 'down' | 'mute' })}>
          <option value="up">up</option><option value="down">down</option><option value="mute">mute</option>
        </select></label>
      )}
      {action?.type === 'page' && <label className="block text-xs mt-2">Page id<input className="field mt-1" value={action.page} onChange={(event) => onChange({ type: 'page', page: event.target.value })} /></label>}
      {action?.type === 'screenshot' && (
        <label className="block text-xs mt-2">Mode<select className="field mt-1" value={action.mode ?? 'region'} onChange={(event) => onChange({ type: 'screenshot', mode: event.target.value as 'region' | 'window' | 'screen' })}>
          <option value="region">region</option><option value="window">window</option><option value="screen">screen</option>
        </select></label>
      )}
      {action?.type === 'macro' && <MacroEditor steps={action.steps} onChange={(steps) => onChange({ type: 'macro', steps })} />}
      {action?.type === 'plugin' && (
        <div className="mt-3">
          <label className="block text-xs muted">Plugin action
            <select
              className="field mt-1"
              value={`${action.plugin}::${action.action}`}
              onChange={(event) => {
                const [plugin, name] = event.target.value.split('::')
                onChange({ type: 'plugin', plugin: plugin ?? '', action: name ?? '' })
              }}
            >
              {pluginActions.map((entry) => (
                <option key={`${entry.pluginId}::${entry.actionId}`} value={`${entry.pluginId}::${entry.actionId}`}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs muted mt-2">Settings JSON
            <textarea
              className="field mt-1 h-16"
              value={JSON.stringify(action.settings ?? {})}
              onChange={(event) => {
                try {
                  const parsed = JSON.parse(event.target.value) as Record<string, string | number | boolean>
                  onChange({ ...action, settings: parsed })
                } catch {
                  // Keep the last valid settings object while typing.
                }
              }}
            />
          </label>
        </div>
      )}
    </div>
  )
}

function WeatherSearch({ item, onChange }: { item: WidgetItem; onChange(next: WidgetItem): void }): JSX.Element {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Array<{ name: string; latitude: number; longitude: number; country?: string }>>([])

  return (
    <div className="mt-3">
      <label className="block text-xs muted">City search
        <div className="flex gap-2 mt-1">
          <input className="field" value={query} onChange={(event) => setQuery(event.target.value)} />
          <button className="btn btn--ghost" onClick={() => void api.geocode(query).then(setResults).catch(() => setResults([]))}>Find</button>
        </div>
      </label>
      <div className="mt-2 space-y-1">
        {results.slice(0, 5).map((result) => (
          <button
            key={`${result.latitude}-${result.longitude}`}
            className="block text-xs text-left w-full hover:underline"
            onClick={() => onChange({ ...item, weather: { ...item.weather, latitude: result.latitude, longitude: result.longitude, locationName: result.name } })}
          >
            {result.name}{result.country === undefined ? '' : `, ${result.country}`}
          </button>
        ))}
      </div>
      <label className="block text-xs muted mt-2">Unit
        <select className="field mt-1" value={item.weather?.unit ?? 'c'} onChange={(event) => onChange({ ...item, weather: { ...item.weather, unit: event.target.value as 'c' | 'f' } })}>
          <option value="c">°C</option><option value="f">°F</option>
        </select>
      </label>
    </div>
  )
}

export function TileInspector({ item, onChange, pluginActions = [] }: TileInspectorProps): JSX.Element {
  if (item === null) {
    return (
      <aside className="card w-80 shrink-0">
        <h2 className="text-sm font-semibold mb-2">Tile Inspector</h2>
        <p className="text-xs muted">Select a tile in the grid to edit it.</p>
      </aside>
    )
  }

  if (item.kind === 'button') {
    const button = item as ButtonItem
    return (
      <aside className="card w-80 shrink-0 max-h-[75vh] overflow-auto">
        <h2 className="text-sm font-semibold mb-3">Button: {button.id}</h2>
        <label className="block text-xs muted">Label<input className="field mt-1" value={button.label} onChange={(event) => onChange({ ...button, label: event.target.value })} /></label>
        <label className="flex items-center gap-2 text-xs mt-2"><input type="checkbox" checked={button.hideLabel === true} onChange={(event) => onChange({ ...button, hideLabel: event.target.checked })} />Hide label</label>
        <label className="block text-xs muted mt-2">Icon / emoji<input className="field mt-1" value={button.icon ?? ''} placeholder="lock or 🔒" onChange={(event) => onChange({ ...button, icon: event.target.value })} /></label>
        <label className="block text-xs muted mt-2">Style<select className="field mt-1" value={button.style ?? 'tint'} onChange={(event) => onChange({ ...button, style: event.target.value as TileStyle })}>
          {TILE_STYLES.map((style) => <option key={style} value={style}>{style}</option>)}
        </select></label>
        <div className="text-xs muted mt-3">Color</div>
        <div className="flex flex-wrap gap-2 mt-1">
          {SWATCHES.map((color) => (
            <button key={color} className="w-7 h-7 rounded-full border border-white/20" style={{ background: color }} onClick={() => onChange({ ...button, color })} />
          ))}
        </div>
        <input className="field mt-2" value={button.color ?? ''} placeholder="#4f8cff" onChange={(event) => onChange({ ...button, color: event.target.value })} />
        <ActionEditor action={button.action} pluginActions={pluginActions} onChange={(action) => onChange({ ...button, action })} />
      </aside>
    )
  }

  const widget = item as WidgetItem
  const patch = (next: WidgetItem): void => onChange(next)

  return (
    <aside className="card w-80 shrink-0 max-h-[75vh] overflow-auto">
      <h2 className="text-sm font-semibold mb-3">Widget: {widget.widget}</h2>
      <label className="block text-xs muted">Style<select className="field mt-1" value={widget.style ?? 'tint'} onChange={(event) => patch({ ...widget, style: event.target.value as TileStyle })}>
        {TILE_STYLES.map((style) => <option key={style} value={style}>{style}</option>)}
      </select></label>
      <label className="block text-xs muted mt-2">Label<input className="field mt-1" value={widget.label ?? ''} onChange={(event) => patch({ ...widget, label: event.target.value })} /></label>

      {widget.widget === 'clock' && (
        <>
          <label className="block text-xs muted mt-3">Clock style<select className="field mt-1" value={widget.clock?.style ?? 'digital'} onChange={(event) => patch({ ...widget, clock: { ...widget.clock, style: event.target.value as 'digital' | 'analog' | 'flip' | 'minimal' | 'world' } })}>
            {CLOCK_STYLES.map((style) => <option key={style} value={style}>{style}</option>)}
          </select></label>
          <label className="flex items-center gap-2 text-xs mt-2"><input type="checkbox" checked={widget.clock?.hour12 ?? false} onChange={(event) => patch({ ...widget, clock: { ...widget.clock, hour12: event.target.checked } })} />12-hour</label>
          <label className="flex items-center gap-2 text-xs mt-2"><input type="checkbox" checked={widget.clock?.seconds ?? false} onChange={(event) => patch({ ...widget, clock: { ...widget.clock, seconds: event.target.checked } })} />Seconds</label>
          <label className="flex items-center gap-2 text-xs mt-2"><input type="checkbox" checked={widget.clock?.showDate ?? false} onChange={(event) => patch({ ...widget, clock: { ...widget.clock, showDate: event.target.checked } })} />Show date</label>
          <label className="block text-xs muted mt-2">Time zone<input className="field mt-1" placeholder="Asia/Ho_Chi_Minh" value={widget.clock?.timeZone ?? ''} onChange={(event) => patch({ ...widget, clock: { ...widget.clock, timeZone: event.target.value } })} /></label>
        </>
      )}

      {['cpu', 'memory', 'gpu', 'network', 'uptime'].includes(widget.widget) && (
        <>
          <label className="block text-xs muted mt-3">Chart<select className="field mt-1" value={widget.metric?.chart ?? 'sparkline'} onChange={(event) => patch({ ...widget, metric: { ...widget.metric, chart: event.target.value as (typeof CHART_STYLES)[number] } })}>
            {CHART_STYLES.map((chart) => <option key={chart} value={chart}>{chart}</option>)}
          </select></label>
          <label className="block text-xs muted mt-2">Window<select className="field mt-1" value={widget.metric?.window ?? 300} onChange={(event) => patch({ ...widget, metric: { ...widget.metric, window: Number(event.target.value) as 60 | 300 | 900 } })}>
            <option value={60}>60s</option><option value={300}>300s</option><option value={900}>900s</option>
          </select></label>
        </>
      )}

      {widget.widget === 'weather' && <WeatherSearch item={widget} onChange={patch} />}

      {widget.widget === 'value' && (
        <label className="block text-xs muted mt-3">Push key<input className="field mt-1" value={widget.pushKey ?? ''} onChange={(event) => patch({ ...widget, pushKey: event.target.value })} /></label>
      )}
    </aside>
  )
}
