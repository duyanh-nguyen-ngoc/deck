/**
 * Canonical Deck schema.
 *
 * Every runtime string union is also exported as an `as const` array so that
 * validation code and the management UI can enumerate the same values without
 * duplicating literals. No TypeScript `enum` is used: `erasableSyntaxOnly`
 * forbids it, and the agent runs `.ts` files directly under Node 26.
 */

export const TILE_STYLES = ['tint', 'solid', 'outline', 'ios'] as const
export type TileStyle = (typeof TILE_STYLES)[number]

export const WIDGET_KINDS = [
  'clock',
  'cpu',
  'memory',
  'gpu',
  'network',
  'uptime',
  'nowplaying',
  'weather',
  'value',
  'notifications',
  'plugin',
] as const
export type WidgetKind = (typeof WIDGET_KINDS)[number]

export const ACTION_TYPES = [
  'open',
  'hotkey',
  'type',
  'shell',
  'media',
  'volume',
  'page',
  'lock',
  'screenshot',
  'macro',
  'plugin',
] as const
export type ActionType = (typeof ACTION_TYPES)[number]

export const MEDIA_COMMANDS = ['playpause', 'next', 'previous'] as const
export type MediaCommand = (typeof MEDIA_COMMANDS)[number]

export const VOLUME_COMMANDS = ['up', 'down', 'mute'] as const
export type VolumeCommand = (typeof VOLUME_COMMANDS)[number]

export const SCREENSHOT_MODES = ['region', 'window', 'screen'] as const
export type ScreenshotMode = (typeof SCREENSHOT_MODES)[number]

export const CONTROL_COMMANDS = ['playpause', 'next', 'previous', 'volume'] as const
export type ControlCommand = (typeof CONTROL_COMMANDS)[number]

export const THEME_MODES = ['dark', 'light', 'auto'] as const
export type ThemeMode = (typeof THEME_MODES)[number]

export const CLOCK_STYLES = ['digital', 'analog', 'flip', 'minimal', 'world'] as const
export type ClockStyle = (typeof CLOCK_STYLES)[number]

export const CHART_STYLES = ['sparkline', 'area', 'bars', 'gauge', 'ring', 'bar', 'number'] as const
export type ChartStyle = (typeof CHART_STYLES)[number]

export const NOTIFICATION_LEVELS = ['info', 'warn', 'error'] as const
export type NotificationLevel = (typeof NOTIFICATION_LEVELS)[number]

/** The only renderers a plugin is allowed to emit to a phone. */
export const PLUGIN_RENDERERS = [
  'stat',
  'gauge',
  'text',
  'list',
  'chart',
  'image',
  'status',
  'card',
] as const
export type PluginRenderer = (typeof PLUGIN_RENDERERS)[number]

export const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}(\.[a-z0-9][a-z0-9_-]{0,47}){1,4}$/

export type PluginSettingsValue = string | number | boolean
export type PluginRef = {
  id: string
  widget: string
  settings?: Record<string, PluginSettingsValue>
  view?: { style?: string }
}

export type PluginPayload =
  | { render: PluginRenderer; data: unknown }
  | { error: string }

/** Maximum nesting depth accepted for macro actions. */
export const MAX_ACTION_DEPTH = 4

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export type Action =
  | { type: 'open'; target: string }
  | { type: 'hotkey'; keys: string }
  | { type: 'type'; text: string }
  | { type: 'shell'; command: string }
  | { type: 'media'; command: MediaCommand }
  | { type: 'volume'; command: VolumeCommand }
  | { type: 'page'; page: string }
  | { type: 'lock' }
  | { type: 'screenshot'; mode?: ScreenshotMode }
  | { type: 'macro'; steps: MacroStep[] }
  | {
      type: 'plugin'
      plugin: string
      action: string
      settings?: Record<string, PluginSettingsValue>
    }

export type MacroStep = {
  action: Action
  delayMs?: number
}

// ---------------------------------------------------------------------------
// Tiles
// ---------------------------------------------------------------------------

export type ClockOptions = {
  style?: ClockStyle
  hour12?: boolean
  seconds?: boolean
  showDate?: boolean
  timeZone?: string
  zones?: string[]
  label?: string
}

export type MetricOptions = {
  chart?: ChartStyle
  window?: 60 | 300 | 900
  showDelta?: boolean
  showSub?: boolean
}

export type WeatherOptions = {
  latitude?: number
  longitude?: number
  locationName?: string
  unit?: 'c' | 'f'
}

export type ButtonItem = {
  id: string
  kind: 'button'
  label: string
  icon?: string
  color?: string
  style?: TileStyle
  hideLabel?: boolean
  x: number
  y: number
  w: number
  h: number
  action?: Action
}

export type WidgetItem = {
  id: string
  kind: 'widget'
  widget: WidgetKind
  color?: string
  style?: TileStyle
  hideLabel?: boolean
  x: number
  y: number
  w: number
  h: number
  clock?: ClockOptions
  metric?: MetricOptions
  weather?: WeatherOptions
  pushKey?: string
  label?: string
  plugin?: PluginRef
}

export type Item = ButtonItem | WidgetItem

// ---------------------------------------------------------------------------
// Pages, theme, layout
// ---------------------------------------------------------------------------

export type Page = {
  id: string
  name: string
  cols: number
  rows: number
  items: Item[]
}

export type Theme = {
  mode: ThemeMode
  accent: string
  background: string
  tile: string
  text: string
  muted: string
  radius: number
  gap: number
  tileStyle: TileStyle
  preset?: string
}

export type Layout = {
  version: 1
  theme: Theme
  pages: Page[]
}

// ---------------------------------------------------------------------------
// Telemetry payloads
// ---------------------------------------------------------------------------

export type SystemStats = {
  at: number
  cpu: number
  memory: { used: number; total: number; percent: number }
  gpu: { percent: number; name?: string } | null
  network: { rxPerSec: number; txPerSec: number }
  uptimeSec: number
  history?: {
    cpu: number[]
    memory: number[]
    rxPerSec: number[]
    txPerSec: number[]
  }
}

export type MediaState = {
  title: string
  artist: string
  album?: string
  playing: boolean
  artwork?: string | null
  artworkHash?: string
  positionSec?: number
  durationSec?: number
  app?: string
  at: number
}

export type WeatherData = {
  locationName: string
  latitude: number
  longitude: number
  unit: 'c' | 'f'
  current: {
    temp: number
    code: number
    description: string
    humidity?: number
    windKph?: number
  }
  daily: Array<{ date: string; min: number; max: number; code: number }>
  at: number
}

export type ProcessInfo = {
  pid: number
  name: string
  cpu: number
  memory: number
}

export type PushValue = {
  value: string
  sub?: string
  at: number
}

export type Notification = {
  id: string
  title: string
  body?: string
  level?: NotificationLevel
  at: number
}

// ---------------------------------------------------------------------------
// WebSocket messages
// ---------------------------------------------------------------------------

export type ServerMessage =
  | { type: 'assets'; assets: Record<string, string> }
  | { type: 'layout'; layout: Layout; assets?: Record<string, string>; assetParts?: number }
  | { type: 'stats'; stats: SystemStats }
  | { type: 'media'; media: MediaState | null }
  | { type: 'weather'; weather: Record<string, WeatherData> }
  | { type: 'pushed'; values: Record<string, PushValue | null> }
  | { type: 'notify'; notification: Notification }
  | { type: 'processes'; processes: ProcessInfo[] }
  | { type: 'plugin'; items: Record<string, PluginPayload> }
  | { type: 'reload' }
  | { type: 'pong' }

/**
 * SECURITY: client frames carry references only. The server always resolves
 * `pageId`/`itemId` against its own saved layout and never executes an inline
 * action object sent by a client.
 */
export type ClientMessage =
  | { type: 'action'; pageId: string; itemId: string }
  | {
      type: 'control'
      pageId: string
      itemId: string
      control: ControlCommand
      value?: number
    }
  | { type: 'processes'; sort?: 'cpu' | 'memory' }
  | {
      type: 'plugin-card-action'
      pageId: string
      itemId: string
      action: string
      args?: Record<string, PluginSettingsValue>
    }
  | { type: 'ping' }

// ---------------------------------------------------------------------------
// Runtime guards
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isSettingsMap(value: unknown): value is Record<string, PluginSettingsValue> {
  return (
    isRecord(value) &&
    Object.values(value).every(
      (entry) => typeof entry === 'string' || typeof entry === 'number' || typeof entry === 'boolean',
    )
  )
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key))
}

function isMember<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
}

function isMacroStep(value: unknown, depth: number): value is MacroStep {
  if (!isRecord(value)) return false
  if (!hasOnlyKeys(value, ['action', 'delayMs'])) return false
  if (value.delayMs !== undefined && (typeof value.delayMs !== 'number' || !Number.isFinite(value.delayMs))) {
    return false
  }
  return isAction(value.action, depth)
}

/** Runtime check for a single `Action`, including bounded macro nesting. */
export function isAction(value: unknown, depth = 0): value is Action {
  if (!isRecord(value)) return false
  if (depth > MAX_ACTION_DEPTH) return false

  switch (value.type) {
    case 'open':
      return hasOnlyKeys(value, ['type', 'target']) && isNonEmptyString(value.target)
    case 'hotkey':
      return hasOnlyKeys(value, ['type', 'keys']) && isNonEmptyString(value.keys)
    case 'type':
      return hasOnlyKeys(value, ['type', 'text']) && typeof value.text === 'string'
    case 'shell':
      return hasOnlyKeys(value, ['type', 'command']) && isNonEmptyString(value.command)
    case 'media':
      return hasOnlyKeys(value, ['type', 'command']) && isMember(value.command, MEDIA_COMMANDS)
    case 'volume':
      return hasOnlyKeys(value, ['type', 'command']) && isMember(value.command, VOLUME_COMMANDS)
    case 'page':
      return hasOnlyKeys(value, ['type', 'page']) && isNonEmptyString(value.page)
    case 'lock':
      return hasOnlyKeys(value, ['type'])
    case 'screenshot':
      return (
        hasOnlyKeys(value, ['type', 'mode']) &&
        (value.mode === undefined || isMember(value.mode, SCREENSHOT_MODES))
      )
    case 'macro':
      return (
        hasOnlyKeys(value, ['type', 'steps']) &&
        Array.isArray(value.steps) &&
        value.steps.every((step) => isMacroStep(step, depth + 1))
      )
    case 'plugin':
      return (
        hasOnlyKeys(value, ['type', 'plugin', 'action', 'settings']) &&
        isNonEmptyString(value.plugin) &&
        isNonEmptyString(value.action) &&
        (value.settings === undefined || isSettingsMap(value.settings))
      )
    default:
      return false
  }
}

/**
 * Validates a phone -> server frame.
 *
 * Rejects anything that is not exactly one of the four reference-only shapes,
 * which blocks a compromised or malicious client from smuggling an action
 * payload (for example `{ type: "action", action: { type: "shell" } }`).
 */
export function isClientMessage(value: unknown): value is ClientMessage {
  if (!isRecord(value)) return false

  switch (value.type) {
    case 'action':
      return (
        hasOnlyKeys(value, ['type', 'pageId', 'itemId']) &&
        isNonEmptyString(value.pageId) &&
        isNonEmptyString(value.itemId)
      )
    case 'control':
      return (
        hasOnlyKeys(value, ['type', 'pageId', 'itemId', 'control', 'value']) &&
        isNonEmptyString(value.pageId) &&
        isNonEmptyString(value.itemId) &&
        isMember(value.control, CONTROL_COMMANDS) &&
        (value.value === undefined || (typeof value.value === 'number' && Number.isFinite(value.value)))
      )
    case 'processes':
      return (
        hasOnlyKeys(value, ['type', 'sort']) &&
        (value.sort === undefined || value.sort === 'cpu' || value.sort === 'memory')
      )
    case 'plugin-card-action':
      return (
        hasOnlyKeys(value, ['type', 'pageId', 'itemId', 'action', 'args']) &&
        isNonEmptyString(value.pageId) &&
        isNonEmptyString(value.itemId) &&
        isNonEmptyString(value.action) &&
        (value.args === undefined || isSettingsMap(value.args))
      )
    case 'ping':
      return hasOnlyKeys(value, ['type'])
    default:
      return false
  }
}
