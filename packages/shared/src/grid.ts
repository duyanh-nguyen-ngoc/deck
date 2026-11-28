/**
 * Grid geometry, layout normalization, and the default starter deck.
 *
 * Everything here is pure and deterministic: inputs are never mutated, and
 * every function returns a fresh object so callers can safely compare or
 * revert snapshots.
 */

import {
  PLUGIN_ID_RE,
  TILE_STYLES,
  THEME_MODES,
  WIDGET_KINDS,
  isAction,
} from './schema.ts'
import type {
  ButtonItem,
  ClockOptions,
  Item,
  Layout,
  MetricOptions,
  Page,
  PluginRef,
  Theme,
  WeatherOptions,
  WidgetItem,
} from './schema.ts'

export const DEFAULT_COLS = 5
export const DEFAULT_ROWS = 3
export const MIN_COLS = 2
export const MAX_COLS = 10
export const MIN_ROWS = 2
export const MAX_ROWS = 8

export type Rect = {
  x: number
  y: number
  w: number
  h: number
}

export const DEFAULT_THEME: Theme = {
  mode: 'dark',
  accent: '#4f8cff',
  background: '#0b0f14',
  tile: '#161c24',
  text: '#e8eef7',
  muted: '#8b98a9',
  radius: 16,
  gap: 8,
  tileStyle: 'tint',
  preset: 'dark',
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

/** True when two rectangles share at least one grid cell. */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/** True when a rectangle is integral and fully inside a `cols` x `rows` grid. */
export function fitsInGrid(rect: Rect, cols: number, rows: number): boolean {
  return (
    Number.isInteger(rect.x) &&
    Number.isInteger(rect.y) &&
    Number.isInteger(rect.w) &&
    Number.isInteger(rect.h) &&
    rect.x >= 0 &&
    rect.y >= 0 &&
    rect.w >= 1 &&
    rect.h >= 1 &&
    rect.x + rect.w <= cols &&
    rect.y + rect.h <= rows
  )
}

/**
 * Scans the grid row-major for the first free slot that fits a `w` x `h` tile.
 */
export function findFirstFit(
  items: readonly Rect[],
  w: number,
  h: number,
  cols: number,
  rows: number,
): { x: number; y: number } | null {
  if (w < 1 || h < 1 || w > cols || h > rows) return null

  for (let y = 0; y <= rows - h; y += 1) {
    for (let x = 0; x <= cols - w; x += 1) {
      const candidate: Rect = { x, y, w, h }
      if (!items.some((item) => rectsOverlap(item, candidate))) {
        return { x, y }
      }
    }
  }

  return null
}

// ---------------------------------------------------------------------------
// Normalization helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isMember<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function uniqueId(candidate: string, used: Set<string>): string {
  if (!used.has(candidate)) return candidate
  let suffix = 2
  while (used.has(`${candidate}-${suffix}`)) suffix += 1
  return `${candidate}-${suffix}`
}

function normalizeTheme(raw: unknown): Theme {
  const source = isRecord(raw) ? raw : {}

  const theme: Theme = {
    mode: isMember(source.mode, THEME_MODES) ? source.mode : DEFAULT_THEME.mode,
    accent: asString(source.accent) ?? DEFAULT_THEME.accent,
    background: asString(source.background) ?? DEFAULT_THEME.background,
    tile: asString(source.tile) ?? DEFAULT_THEME.tile,
    text: asString(source.text) ?? DEFAULT_THEME.text,
    muted: asString(source.muted) ?? DEFAULT_THEME.muted,
    radius: clampInt(source.radius, 0, 64, DEFAULT_THEME.radius),
    gap: clampInt(source.gap, 0, 48, DEFAULT_THEME.gap),
    tileStyle: isMember(source.tileStyle, TILE_STYLES) ? source.tileStyle : DEFAULT_THEME.tileStyle,
  }

  const preset = asString(source.preset)
  if (preset !== undefined) theme.preset = preset

  return theme
}

function normalizeItem(
  raw: unknown,
  index: number,
  cols: number,
  rows: number,
  placed: Item[],
  usedIds: Set<string>,
): Item | null {
  if (!isRecord(raw)) {
    throw new Error(`page item ${index} must be an object`)
  }

  const kind = raw.kind
  if (kind !== 'button' && kind !== 'widget') {
    throw new Error(`page item ${index} has unknown kind: ${String(kind)}`)
  }

  const id = uniqueId(asString(raw.id) ?? `item-${index + 1}`, usedIds)
  const w = clampInt(raw.w, 1, cols, 1)
  const h = clampInt(raw.h, 1, rows, 1)

  let item: Item

  if (kind === 'button') {
    const button: ButtonItem = {
      id,
      kind: 'button',
      label: asString(raw.label) ?? id,
      x: 0,
      y: 0,
      w,
      h,
    }

    const icon = asString(raw.icon)
    if (icon !== undefined) button.icon = icon
    const color = asString(raw.color)
    if (color !== undefined) button.color = color
    if (isMember(raw.style, TILE_STYLES)) button.style = raw.style
    if (typeof raw.hideLabel === 'boolean') button.hideLabel = raw.hideLabel

    if (raw.action !== undefined) {
      if (!isAction(raw.action)) {
        throw new Error(`page item ${index} (${id}) has an invalid action`)
      }
      button.action = raw.action
    }

    item = button
  } else {
    if (!isMember(raw.widget, WIDGET_KINDS)) {
      throw new Error(`page item ${index} (${id}) has unknown widget: ${String(raw.widget)}`)
    }

    const widget: WidgetItem = {
      id,
      kind: 'widget',
      widget: raw.widget,
      x: 0,
      y: 0,
      w,
      h,
    }

    const color = asString(raw.color)
    if (color !== undefined) widget.color = color
    if (isMember(raw.style, TILE_STYLES)) widget.style = raw.style
    if (typeof raw.hideLabel === 'boolean') widget.hideLabel = raw.hideLabel
    const label = asString(raw.label)
    if (label !== undefined) widget.label = label
    const pushKey = asString(raw.pushKey)
    if (pushKey !== undefined) widget.pushKey = pushKey
    if (isRecord(raw.clock)) widget.clock = { ...raw.clock } as ClockOptions
    if (isRecord(raw.metric)) widget.metric = { ...raw.metric } as MetricOptions
    if (isRecord(raw.weather)) widget.weather = { ...raw.weather } as WeatherOptions

    if (raw.plugin !== undefined) {
      if (!isRecord(raw.plugin)) {
        throw new Error(`page item ${index} (${id}) has an invalid plugin reference`)
      }
      const pluginRef = raw.plugin
      if (
        typeof pluginRef.id !== 'string' ||
        !PLUGIN_ID_RE.test(pluginRef.id) ||
        typeof pluginRef.widget !== 'string' ||
        pluginRef.widget.length === 0
      ) {
        throw new Error(`page item ${index} (${id}) has an invalid plugin reference`)
      }

      const plugin: PluginRef = { id: pluginRef.id, widget: pluginRef.widget }
      if (isRecord(pluginRef.settings)) {
        const settings: Record<string, string | number | boolean> = {}
        for (const [key, value] of Object.entries(pluginRef.settings)) {
          if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
            settings[key] = value
          }
        }
        plugin.settings = settings
      }
      if (isRecord(pluginRef.view) && typeof pluginRef.view.style === 'string') {
        plugin.view = { style: pluginRef.view.style }
      }
      widget.plugin = plugin
    }

    item = widget
  }

  let position: { x: number; y: number } | null = null

  if (Number.isInteger(raw.x) && Number.isInteger(raw.y)) {
    const candidate: Rect = { x: raw.x as number, y: raw.y as number, w, h }
    if (fitsInGrid(candidate, cols, rows) && !placed.some((other) => rectsOverlap(other, candidate))) {
      position = { x: candidate.x, y: candidate.y }
    }
  }

  if (position === null) {
    position = findFirstFit(placed, w, h, cols, rows)
  }

  if (position === null) {
    position = findFirstFit(placed, 1, 1, cols, rows)
    if (position !== null) {
      item.w = 1
      item.h = 1
    }
  }

  if (position === null) return null

  item.x = position.x
  item.y = position.y
  usedIds.add(id)
  return item
}

function normalizePage(raw: unknown, index: number, usedPageIds: Set<string>): Page {
  if (!isRecord(raw)) {
    throw new Error(`page ${index} must be an object`)
  }

  const cols = clampInt(raw.cols, MIN_COLS, MAX_COLS, DEFAULT_COLS)
  const rows = clampInt(raw.rows, MIN_ROWS, MAX_ROWS, DEFAULT_ROWS)
  const id = uniqueId(asString(raw.id) ?? `page-${index + 1}`, usedPageIds)
  usedPageIds.add(id)

  if (raw.items !== undefined && !Array.isArray(raw.items)) {
    throw new Error(`page ${index} (${id}) items must be an array`)
  }

  const rawItems = Array.isArray(raw.items) ? raw.items : []
  const placed: Item[] = []
  const usedItemIds = new Set<string>()

  for (let itemIndex = 0; itemIndex < rawItems.length; itemIndex += 1) {
    const item = normalizeItem(rawItems[itemIndex], itemIndex, cols, rows, placed, usedItemIds)
    if (item !== null) placed.push(item)
  }

  return {
    id,
    name: asString(raw.name) ?? `Page ${index + 1}`,
    cols,
    rows,
    items: placed,
  }
}

/**
 * Validates and normalizes an arbitrary value into a safe {@link Layout}.
 *
 * - Structural problems (not an object, wrong version, no pages, unknown tile
 *   kind, malformed action) throw a descriptive error.
 * - Recoverable problems (missing theme fields, missing coordinates, overlaps,
 *   out-of-range sizes, duplicate ids) are normalized deterministically.
 * - Tiles that cannot be placed anywhere are dropped.
 */
export function validateLayout(raw: unknown): Layout {
  if (!isRecord(raw)) {
    throw new Error('layout must be an object')
  }

  if (raw.version !== undefined && raw.version !== 1) {
    throw new Error(`unsupported layout version: ${String(raw.version)} (expected 1)`)
  }

  if (!Array.isArray(raw.pages)) {
    throw new Error('layout.pages must be an array')
  }

  if (raw.pages.length === 0) {
    throw new Error('layout.pages must contain at least one page')
  }

  const usedPageIds = new Set<string>()
  const pages = raw.pages.map((page, index) => normalizePage(page, index, usedPageIds))

  return {
    version: 1,
    theme: normalizeTheme(raw.theme),
    pages,
  }
}

/**
 * Re-fits a page into a new grid size.
 *
 * Tiles keep their position when they still fit without overlapping; the rest
 * are auto-placed, shrinking only when they are larger than the new grid. A
 * tile that cannot be placed even at 1x1 is dropped.
 */
export function reflowPage(page: Page, newCols: number, newRows: number): Page {
  const cols = clampInt(newCols, MIN_COLS, MAX_COLS, DEFAULT_COLS)
  const rows = clampInt(newRows, MIN_ROWS, MAX_ROWS, DEFAULT_ROWS)
  const placed: Item[] = []

  for (const source of page.items) {
    const item: Item = { ...source, w: Math.min(source.w, cols), h: Math.min(source.h, rows) }

    if (fitsInGrid(item, cols, rows) && !placed.some((other) => rectsOverlap(other, item))) {
      placed.push(item)
      continue
    }

    let position = findFirstFit(placed, item.w, item.h, cols, rows)

    if (position === null) {
      position = findFirstFit(placed, 1, 1, cols, rows)
      if (position !== null) {
        item.w = 1
        item.h = 1
      }
    }

    if (position === null) continue

    item.x = position.x
    item.y = position.y
    placed.push(item)
  }

  return {
    id: page.id,
    name: page.name,
    cols,
    rows,
    items: placed,
  }
}

// ---------------------------------------------------------------------------
// Default starter deck
// ---------------------------------------------------------------------------

/** Builds the two page starter layout described in `PLAN.md`. */
export function createDefaultLayout(): Layout {
  const home: Page = {
    id: 'home',
    name: 'Home',
    cols: DEFAULT_COLS,
    rows: DEFAULT_ROWS,
    items: [
      {
        id: 'clock',
        kind: 'widget',
        widget: 'clock',
        x: 0,
        y: 0,
        w: 2,
        h: 1,
        clock: { style: 'digital', seconds: false, showDate: true },
      },
      { id: 'cpu', kind: 'widget', widget: 'cpu', x: 2, y: 0, w: 1, h: 1, metric: { chart: 'ring' } },
      {
        id: 'memory',
        kind: 'widget',
        widget: 'memory',
        x: 3,
        y: 0,
        w: 1,
        h: 1,
        metric: { chart: 'ring' },
      },
      {
        id: 'lock',
        kind: 'button',
        label: 'Lock PC',
        icon: 'lock',
        x: 4,
        y: 0,
        w: 1,
        h: 1,
        action: { type: 'lock' },
      },
      { id: 'nowplaying', kind: 'widget', widget: 'nowplaying', x: 0, y: 1, w: 3, h: 2 },
      {
        id: 'volume-down',
        kind: 'button',
        label: 'Vol -',
        icon: 'volume-down',
        x: 3,
        y: 1,
        w: 1,
        h: 1,
        action: { type: 'volume', command: 'down' },
      },
      {
        id: 'mute',
        kind: 'button',
        label: 'Mute',
        icon: 'volume-mute',
        x: 4,
        y: 1,
        w: 1,
        h: 1,
        action: { type: 'volume', command: 'mute' },
      },
      {
        id: 'volume-up',
        kind: 'button',
        label: 'Vol +',
        icon: 'volume-up',
        x: 3,
        y: 2,
        w: 1,
        h: 1,
        action: { type: 'volume', command: 'up' },
      },
      {
        id: 'screenshot',
        kind: 'button',
        label: 'Screenshot',
        icon: 'camera',
        x: 4,
        y: 2,
        w: 1,
        h: 1,
        action: { type: 'screenshot', mode: 'region' },
      },
    ],
  }

  const shortcuts: Page = {
    id: 'shortcuts',
    name: 'Shortcuts',
    cols: DEFAULT_COLS,
    rows: DEFAULT_ROWS,
    items: [
      {
        id: 'playpause',
        kind: 'button',
        label: 'Play',
        icon: 'play',
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        action: { type: 'media', command: 'playpause' },
      },
      {
        id: 'next',
        kind: 'button',
        label: 'Next',
        icon: 'next',
        x: 1,
        y: 0,
        w: 1,
        h: 1,
        action: { type: 'media', command: 'next' },
      },
      {
        id: 'previous',
        kind: 'button',
        label: 'Prev',
        icon: 'previous',
        x: 2,
        y: 0,
        w: 1,
        h: 1,
        action: { type: 'media', command: 'previous' },
      },
      {
        id: 'copy',
        kind: 'button',
        label: 'Copy',
        icon: 'copy',
        x: 3,
        y: 0,
        w: 1,
        h: 1,
        action: { type: 'hotkey', keys: 'ctrl+c' },
      },
      {
        id: 'paste',
        kind: 'button',
        label: 'Paste',
        icon: 'paste',
        x: 4,
        y: 0,
        w: 1,
        h: 1,
        action: { type: 'hotkey', keys: 'ctrl+v' },
      },
      {
        id: 'task-manager',
        kind: 'button',
        label: 'Task Mgr',
        icon: 'activity',
        x: 0,
        y: 1,
        w: 1,
        h: 1,
        action: { type: 'hotkey', keys: 'ctrl+shift+escape' },
      },
    ],
  }

  return {
    version: 1,
    theme: { ...DEFAULT_THEME },
    pages: [home, shortcuts],
  }
}
