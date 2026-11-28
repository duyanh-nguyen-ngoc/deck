import type { DragEvent, JSX } from 'react'
import { useEffect, useState } from 'react'

import { findFirstFit, fitsInGrid, rectsOverlap, reflowPage } from '@deck/shared'
import type { Item, Layout, Page, WidgetKind } from '@deck/shared'
import { api } from '../api.ts'
import type { PluginSummary } from '../api.ts'
import { DeviceFrame } from './DeviceFrame.tsx'
import type { Orientation } from './DeviceFrame.tsx'

export type GridEditorProps = {
  layout: Layout
  onChange(next: Layout): void
  selectedItemId?: string | null
  onSelect?(id: string | null): void
}

type DragSource =
  | { source: 'item'; id: string }
  | { source: 'palette'; kind: 'button' | WidgetKind }
  | { source: 'plugin-widget'; pluginId: string; widget: string; name: string }

const PALETTE: Array<{ label: string; kind: 'button' | WidgetKind }> = [
  { label: 'Button', kind: 'button' },
  { label: 'Clock', kind: 'clock' },
  { label: 'CPU', kind: 'cpu' },
  { label: 'Memory', kind: 'memory' },
  { label: 'Now Playing', kind: 'nowplaying' },
  { label: 'Weather', kind: 'weather' },
  { label: 'Value', kind: 'value' },
  { label: 'Notifications', kind: 'notifications' },
]

function createItem(kind: 'button' | WidgetKind, x: number, y: number, index: number): Item {
  const id = `${kind}-${Date.now().toString(36)}-${index}`
  if (kind === 'button') {
    return { id, kind: 'button', label: 'New button', x, y, w: 1, h: 1, action: { type: 'lock' } }
  }
  return { id, kind: 'widget', widget: kind, x, y, w: 2, h: 1 }
}

export function GridEditor({ layout, onChange, selectedItemId, onSelect }: GridEditorProps): JSX.Element {
  const [pageIndex, setPageIndex] = useState(0)
  const [frameWidth, setFrameWidth] = useState(320)
  const [frameHeight, setFrameHeight] = useState(568)
  const [orientation, setOrientation] = useState<Orientation>('portrait')
  const [message, setMessage] = useState('')
  const [drag, setDrag] = useState<DragSource | null>(null)
  const [pluginWidgets, setPluginWidgets] = useState<Array<{ pluginId: string; widget: string; name: string }>>([])

  useEffect(() => {
    void api.getPlugins().then((list) => {
      setPluginWidgets(
        list
          .filter((plugin) => plugin.enabled && plugin.granted !== null)
          .flatMap((plugin) =>
            (plugin.manifest?.widgets ?? []).map((widget) => ({
              pluginId: plugin.id,
              widget: widget.id,
              name: `${plugin.name}: ${widget.name}`,
            })),
          ),
      )
    }).catch(() => undefined)
  }, [])

  const page = layout.pages[Math.min(pageIndex, layout.pages.length - 1)] as Page
  const selected = page.items.find((item) => item.id === selectedItemId) ?? null

  function updatePage(mutator: (current: Page) => Page): void {
    const pages = layout.pages.slice()
    const index = Math.min(pageIndex, pages.length - 1)
    const current = pages[index]
    if (current === undefined) return
    pages[index] = mutator(current)
    onChange({ ...layout, pages })
  }

  function placeItem(source: DragSource, targetX: number, targetY: number): void {
    updatePage((current) => {
      const items = current.items.slice()

      if (source.source === 'palette') {
        const item = createItem(source.kind, targetX, targetY, items.length)
        const otherRects = items.map(({ x, y, w, h }) => ({ x, y, w, h }))
        if (!fitsInGrid(item, current.cols, current.rows) || otherRects.some((rect) => rectsOverlap(rect, item))) {
          const fit = findFirstFit(otherRects, item.w, item.h, current.cols, current.rows)
          if (fit === null) {
            setMessage('No free slot on this page.')
            return current
          }
          item.x = fit.x
          item.y = fit.y
        }
        setMessage('')
        items.push(item)
        onSelect?.(item.id)
        return { ...current, items }
      }

      if (source.source === 'plugin-widget') {
        const id = `plugin-${source.pluginId}-${source.widget}-${Date.now().toString(36)}`
        const item: Item = {
          id,
          kind: 'widget',
          widget: 'plugin',
          label: source.name,
          x: targetX,
          y: targetY,
          w: 2,
          h: 1,
          plugin: { id: source.pluginId, widget: source.widget },
        }
        const otherRects = items.map(({ x, y, w, h }) => ({ x, y, w, h }))
        if (!fitsInGrid(item, current.cols, current.rows) || otherRects.some((rect) => rectsOverlap(rect, item))) {
          const fit = findFirstFit(otherRects, item.w, item.h, current.cols, current.rows)
          if (fit === null) {
            setMessage('No free slot on this page.')
            return current
          }
          item.x = fit.x
          item.y = fit.y
        }
        items.push(item)
        onSelect?.(item.id)
        return { ...current, items }
      }

      const index = items.findIndex((item) => 'id' in source && item.id === source.id)
      const moving = items[index]
      if (moving === undefined || source.source !== 'item') return current

      const candidate = { ...moving, x: targetX, y: targetY }
      const others = items.filter((item) => item.id !== source.id)
      if (!fitsInGrid(candidate, current.cols, current.rows) || others.some((item) => rectsOverlap(item, candidate))) {
        const fit = findFirstFit(others, candidate.w, candidate.h, current.cols, current.rows)
        if (fit === null) {
          setMessage('That tile cannot be placed here.')
          return current
        }
        candidate.x = fit.x
        candidate.y = fit.y
      }
      items[index] = candidate
      setMessage('')
      onSelect?.(candidate.id)
      return { ...current, items }
    })
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault()
    let source = drag
    try {
      const raw = event.dataTransfer.getData('text/plain')
      if (raw.length > 0) source = JSON.parse(raw) as DragSource
    } catch {
      // Keep the component-local drag source.
    }
    if (source === null) return

    const rect = event.currentTarget.getBoundingClientRect()
    const x = Math.max(0, Math.min(page.cols - 1, Math.floor(((event.clientX - rect.left) / rect.width) * page.cols)))
    const y = Math.max(0, Math.min(page.rows - 1, Math.floor(((event.clientY - rect.top) / rect.height) * page.rows)))
    placeItem(source, x, y)
    setDrag(null)
  }

  function resizeSelected(width: number, height: number): void {
    if (selected === null) return
    updatePage((current) => {
      const others = current.items.filter((item) => item.id !== selected.id)
      const candidate = { ...selected, w: width, h: height }
      if (!fitsInGrid(candidate, current.cols, current.rows) || others.some((item) => rectsOverlap(item, candidate))) {
        setMessage('That size does not fit without overlapping.')
        return current
      }
      setMessage('')
      return { ...current, items: current.items.map((item) => (item.id === selected.id ? candidate : item)) }
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {layout.pages.map((entry, index) => (
          <button
            key={entry.id}
            className={`px-3 py-1.5 rounded-lg text-xs ${index === pageIndex ? 'bg-blue-500 text-slate-950 font-semibold' : 'bg-white/5'}`}
            onClick={() => {
              setPageIndex(index)
              onSelect?.(null)
            }}
          >
            {entry.name}
          </button>
        ))}
        <button
          className="btn btn--ghost"
          onClick={() => {
            const id = `page-${Date.now().toString(36)}`
            onChange({
              ...layout,
              pages: [...layout.pages, { id, name: `Page ${layout.pages.length + 1}`, cols: layout.pages[0]?.cols ?? 5, rows: layout.pages[0]?.rows ?? 3, items: [] }],
            })
            setPageIndex(layout.pages.length)
          }}
        >
          + Add Page
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          className="field max-w-48"
          value={page.name}
          onChange={(event) => updatePage((current) => ({ ...current, name: event.target.value }))}
        />
        <label className="text-xs muted">Cols</label>
        <input
          className="field w-16"
          type="number"
          min={2}
          max={10}
          value={page.cols}
          onChange={(event) => updatePage((current) => reflowPage(current, Number(event.target.value), current.rows))}
        />
        <label className="text-xs muted">Rows</label>
        <input
          className="field w-16"
          type="number"
          min={2}
          max={8}
          value={page.rows}
          onChange={(event) => updatePage((current) => reflowPage(current, current.cols, Number(event.target.value)))}
        />
        {layout.pages.length > 1 && (
          <button
            className="btn btn--danger"
            onClick={() => {
              onChange({ ...layout, pages: layout.pages.filter((entry) => entry.id !== page.id) })
              setPageIndex(0)
            }}
          >
            Delete Page
          </button>
        )}
      </div>

      <DeviceFrame
        width={frameWidth}
        height={frameHeight}
        orientation={orientation}
        cols={page.cols}
        rows={page.rows}
        onSizeChange={(width, height) => {
          setFrameWidth(width)
          setFrameHeight(height)
        }}
        onOrientationChange={setOrientation}
      >
        <div
          className="h-full w-full"
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${page.cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${page.rows}, minmax(0, 1fr))`,
            gridGap: `${layout.theme.gap}px`,
            padding: 8,
            background: layout.theme.background,
            color: layout.theme.text,
          }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={handleDrop}
          onClick={(event) => {
            if (event.target === event.currentTarget) onSelect?.(null)
          }}
        >
          {page.items.map((item) => (
            <div
              key={item.id}
              draggable
              onDragStart={() => setDrag({ source: 'item', id: item.id })}
              onClick={(event) => {
                event.stopPropagation()
                onSelect?.(item.id)
              }}
              className="flex flex-col items-center justify-center overflow-hidden text-center cursor-move"
              style={{
                gridColumn: `${item.x + 1} / span ${item.w}`,
                gridRow: `${item.y + 1} / span ${item.h}`,
                borderRadius: `${layout.theme.radius}px`,
                background: item.color ?? layout.theme.tile,
                border: item.id === selectedItemId ? `2px solid ${layout.theme.accent}` : `1px solid ${layout.theme.muted}44`,
                fontSize: 11,
                padding: 4,
              }}
            >
              <span className="truncate w-full">{item.kind === 'button' ? item.label : item.widget}</span>
              <span className="text-[9px] opacity-60">{item.w}×{item.h} @ {item.x},{item.y}</span>
            </div>
          ))}
        </div>
      </DeviceFrame>

      {message.length > 0 && <p className="text-xs text-amber-400">{message}</p>}

      <section className="card">
        <h3 className="text-sm font-semibold mb-2">Palette — drag onto the grid</h3>
        <div className="flex flex-wrap gap-2">
          {PALETTE.map((entry) => (
            <button
              key={entry.kind}
              draggable
              onDragStart={(event) => {
                const source: DragSource = { source: 'palette', kind: entry.kind }
                setDrag(source)
                event.dataTransfer.setData('text/plain', JSON.stringify(source))
              }}
              className="px-3 py-1.5 rounded-lg bg-white/10 text-xs"
            >
              {entry.label}
            </button>
          ))}
        </div>
        {pluginWidgets.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3">
            {pluginWidgets.map((entry) => (
              <button
                key={`${entry.pluginId}:${entry.widget}`}
                draggable
                onDragStart={(event) => {
                  const source: DragSource = {
                    source: 'plugin-widget',
                    pluginId: entry.pluginId,
                    widget: entry.widget,
                    name: entry.name,
                  }
                  setDrag(source)
                  event.dataTransfer.setData('text/plain', JSON.stringify(source))
                }}
                className="px-3 py-1.5 rounded-lg bg-blue-500/20 text-blue-300 text-xs"
              >
                {entry.name}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <h3 className="text-sm font-semibold mb-2">Selected tile</h3>
        {selected === null ? (
          <p className="text-xs muted">Select a tile to resize or delete it.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs">{selected.id}</span>
            <label className="text-xs muted">W
              <select
                className="field w-16 ml-1"
                value={selected.w}
                onChange={(event) => resizeSelected(Number(event.target.value), selected.h)}
              >
                {[1, 2, 3, 4].map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label className="text-xs muted">H
              <select
                className="field w-16 ml-1"
                value={selected.h}
                onChange={(event) => resizeSelected(selected.w, Number(event.target.value))}
              >
                {[1, 2, 3].map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <button
              className="btn btn--danger"
              onClick={() => {
                updatePage((current) => ({ ...current, items: current.items.filter((item) => item.id !== selected.id) }))
                onSelect?.(null)
              }}
            >
              Delete
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
