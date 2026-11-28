/**
 * Phone-side WebSocket client.
 *
 * The frame reducer is deliberately pure and separated from the transport so
 * asset chunk assembly and state transitions can be tested without a socket.
 */

import type {
  Layout,
  MediaState,
  Notification,
  PluginPayload,
  ProcessInfo,
  PushValue,
  SystemStats,
  WeatherData,
} from '@deck/shared'

export const MAX_NOTIFICATIONS = 5
export const HEARTBEAT_MS = 25_000
export const MAX_BACKOFF_MS = 10_000

export type ConnectionStatus = 'connecting' | 'connected' | 'unpaired' | 'disconnected'

export type DeckState = {
  status: ConnectionStatus
  assets: Record<string, string>
  stagedAssets: Record<string, string>
  receivedParts: number
  layout: Layout | null
  stats: SystemStats | null
  media: MediaState | null
  weather: Record<string, WeatherData>
  pushed: Record<string, PushValue | null>
  notifications: Notification[]
  processes: ProcessInfo[]
  pluginItems: Record<string, PluginPayload>
}

export type ControlCommand = 'playpause' | 'next' | 'previous' | 'volume'

type StatusFrame = { type: '__status'; status: ConnectionStatus }

export function createDeckState(): DeckState {
  return {
    status: 'connecting',
    assets: {},
    stagedAssets: {},
    receivedParts: 0,
    layout: null,
    stats: null,
    media: null,
    weather: {},
    pushed: {},
    notifications: [],
    processes: [],
    pluginItems: {},
  }
}

export function backoffDelay(attempt: number): number {
  if (!Number.isFinite(attempt) || attempt < 0) return 500
  return Math.min(MAX_BACKOFF_MS, 500 * 2 ** attempt)
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Applies one server frame, returning a NEW state (or the same state for junk). */
export function reduceServerMessage(state: DeckState, message: unknown): DeckState {
  if (!isObject(message) || typeof message.type !== 'string') return state

  switch (message.type) {
    case '__status': {
      const frame = message as unknown as StatusFrame
      return { ...state, status: frame.status }
    }

    case 'assets': {
      if (!isObject(message.assets)) return state
      const stagedAssets: Record<string, string> = { ...state.stagedAssets }
      for (const [key, value] of Object.entries(message.assets)) {
        if (typeof value === 'string') stagedAssets[key] = value
      }
      return { ...state, stagedAssets, receivedParts: state.receivedParts + 1 }
    }

    case 'layout': {
      if (!isObject(message.layout)) return state
      const layout = message.layout as unknown as Layout
      let assets = state.assets
      let stagedAssets = state.stagedAssets
      let receivedParts = state.receivedParts

      if (isObject(message.assets)) {
        assets = { ...(message.assets as Record<string, string>) }
        stagedAssets = {}
        receivedParts = 0
      } else {
        const expected = typeof message.assetParts === 'number' ? message.assetParts : 0
        if (expected > 0 && state.receivedParts < expected) {
          // Hold the layout until every announced asset frame has arrived.
          return { ...state, layout: null }
        }
        if (expected > 0) {
          assets = { ...stagedAssets }
          stagedAssets = {}
          receivedParts = 0
        }
      }

      return { ...state, layout, assets, stagedAssets, receivedParts }
    }

    case 'stats':
      return isObject(message.stats) ? { ...state, stats: message.stats as unknown as SystemStats } : state

    case 'media':
      return {
        ...state,
        media: message.media === null ? null : isObject(message.media) ? (message.media as unknown as MediaState) : state.media,
      }

    case 'weather':
      return isObject(message.weather) ? { ...state, weather: message.weather as Record<string, WeatherData> } : state

    case 'pushed':
      return isObject(message.values) ? { ...state, pushed: message.values as Record<string, PushValue | null> } : state

    case 'notify': {
      if (!isObject(message.notification)) return state
      const notification = message.notification as unknown as Notification
      return {
        ...state,
        notifications: [notification, ...state.notifications].slice(0, MAX_NOTIFICATIONS),
      }
    }

    case 'processes':
      return Array.isArray(message.processes)
        ? { ...state, processes: message.processes as ProcessInfo[] }
        : state

    case 'plugin':
      return isObject(message.items)
        ? { ...state, pluginItems: message.items as Record<string, PluginPayload> }
        : state

    case 'reload': {
      const location = (globalThis as unknown as { location?: { reload(): void } }).location
      location?.reload()
      return state
    }

    case 'pong':
      return state

    default:
      return state
  }
}

type SocketLike = {
  send(data: string): void
  close(): void
  onopen: (() => void) | null
  onclose: (() => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onerror: (() => void) | null
}

type SocketConstructor = new (url: string) => SocketLike

export type DeckClient = {
  start(): void
  stop(): void
  getState(): DeckState
  subscribe(listener: (state: DeckState) => void): () => void
  pair(pin: string, name?: string): Promise<{ ok: boolean; retryAfter?: number; error?: string }>
  sendAction(pageId: string, itemId: string): void
  sendControl(pageId: string, itemId: string, control: ControlCommand, value?: number): void
  requestProcesses(sort?: 'cpu' | 'memory'): void
  sendPluginCardAction(
    pageId: string,
    itemId: string,
    action: string,
    args?: Record<string, string | number | boolean>,
  ): void
}

export function createDeckClient(url?: string): DeckClient {
  let state = createDeckState()
  const listeners = new Set<(state: DeckState) => void>()
  let socket: SocketLike | null = null
  let stopped = false
  let attempt = 0
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null

  const browserLocation = (globalThis as unknown as { location?: { protocol: string; host: string } }).location
  const endpoint =
    url ??
    `${browserLocation?.protocol === 'https:' ? 'wss' : 'ws'}://${browserLocation?.host ?? 'localhost:7420'}/ws`

  function publish(next: DeckState): void {
    state = next
    for (const listener of listeners) listener(state)
  }

  function send(frame: unknown): void {
    if (socket !== null) socket.send(JSON.stringify(frame))
  }

  function clearTimers(): void {
    if (reconnectTimer !== null) clearTimeout(reconnectTimer)
    if (heartbeatTimer !== null) clearInterval(heartbeatTimer)
    reconnectTimer = null
    heartbeatTimer = null
  }

  function scheduleReconnect(): void {
    if (stopped || reconnectTimer !== null) return
    const delay = backoffDelay(attempt)
    attempt += 1
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      connect()
    }, delay)
  }

  function connect(): void {
    if (stopped) return
    publish({ ...state, status: 'connecting' })

    const Socket = (globalThis as unknown as { WebSocket?: SocketConstructor }).WebSocket
    if (Socket === undefined) return

    const nextSocket = new Socket(endpoint)
    socket = nextSocket

    nextSocket.onopen = () => {
      attempt = 0
      publish({ ...state, status: 'connected' })
      if (heartbeatTimer !== null) clearInterval(heartbeatTimer)
      heartbeatTimer = setInterval(() => send({ type: 'ping' }), HEARTBEAT_MS)
    }

    nextSocket.onmessage = (event) => {
      let frame: unknown
      try {
        frame = typeof event.data === 'string' ? JSON.parse(event.data) : null
      } catch {
        return
      }
      publish(reduceServerMessage(state, frame))
    }

    nextSocket.onerror = () => {
      // `onclose` follows; avoid double scheduling here.
    }

    nextSocket.onclose = () => {
      if (socket === nextSocket) socket = null
      if (heartbeatTimer !== null) {
        clearInterval(heartbeatTimer)
        heartbeatTimer = null
      }
      if (stopped) return
      scheduleReconnect()
    }
  }

  return {
    start() {
      stopped = false
      connect()
    },

    stop() {
      stopped = true
      clearTimers()
      if (socket !== null) socket.close()
      socket = null
    },

    getState() {
      return state
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    async pair(pin, name = 'Phone') {
      try {
        const response = await fetch('/api/pair', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ pin, name }),
        })

        if (response.status === 429) {
          return { ok: false, retryAfter: Number(response.headers.get('retry-after') ?? 60), error: 'rate_limited' }
        }
        if (response.status === 401) {
          publish({ ...state, status: 'unpaired' })
          return { ok: false, error: 'invalid_pin' }
        }
        if (!response.ok) return { ok: false, error: 'pair_failed' }

        publish({ ...state, status: 'connecting' })
        attempt = 0
        connect()
        return { ok: true }
      } catch (error) {
        return { ok: false, error: (error as Error).message }
      }
    },

    sendAction(pageId, itemId) {
      send({ type: 'action', pageId, itemId })
    },

    sendControl(pageId, itemId, control, value) {
      send({ type: 'control', pageId, itemId, control, value })
    },

    requestProcesses(sort = 'cpu') {
      send({ type: 'processes', sort })
    },

    sendPluginCardAction(pageId, itemId, action, args) {
      send({ type: 'plugin-card-action', pageId, itemId, action, args })
    },
  }
}
