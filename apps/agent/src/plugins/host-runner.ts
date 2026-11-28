/**
 * Child-process bootstrap for code plugins.
 *
 * The plugin receives only a structured `ctx` object. There is no `require`,
 * no process environment beyond the allowlisted variables, and no direct
 * filesystem access — every privileged operation is an RPC to the agent,
 * which enforces permissions.
 */

import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

const pluginMain = process.argv[2]
if (pluginMain === undefined || pluginMain.length === 0) {
  console.error('plugin host: missing plugin main path')
  process.exit(1)
}

const TIMEOUT_MS = 10_000
const LOG_LIMIT = 200

type Pending = { resolve(value: unknown): void; reject(error: Error): void }
type Handler = (...args: unknown[]) => unknown

const pending = new Map<number, Pending>()
let nextId = 0

function send(message: unknown): void {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

function log(line: string): void {
  const trimmed = line.trim()
  if (trimmed.length === 0) return
  // Non-RPC output is captured by the parent into a bounded ring buffer.
  send({ type: 'log', line: trimmed.slice(0, LOG_LIMIT) })
}

function callParent(method: string, params: Record<string, unknown>): Promise<unknown> {
  const id = (nextId += 1)
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    send({ type: 'sdk', id, method, params })
    const timer = setTimeout(() => {
      if (pending.delete(id)) reject(new Error('SDK call timed out'))
    }, TIMEOUT_MS)
    timer.unref()
  })
}

const widgetHandlers = new Map<string, Handler>()
const actionHandlers = new Map<string, Handler>()
let cardHandler: Handler | null = null

const ctx = {
  net: {
    fetch: (url: string, init?: Record<string, unknown>) => callParent('net.fetch', { url, init }),
  },
  storage: {
    get: (key: string) => callParent('storage.get', { key }),
    set: (key: string, value: unknown) => callParent('storage.set', { key, value }),
  },
  notify: (title: string, body?: string, level?: string) =>
    callParent('notify', { title, body, level }),
  widgets: {
    provide: (widgetId: string, handler: Handler): void => {
      widgetHandlers.set(widgetId, handler)
    },
  },
  actions: {
    handle: (actionId: string, handler: Handler): void => {
      actionHandlers.set(actionId, handler)
    },
  },
  cards: {
    onAction: (handler: Handler): void => {
      cardHandler = handler
    },
  },
}

function parse(line: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(line)
    return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null
  } catch {
    log(line)
    return null
  }
}

const reader = createInterface({ input: process.stdin })
reader.on('line', (line) => {
  const message = parse(line)
  if (message === null) return

  if (message.type === 'sdk-response') {
    const id = message.id
    if (typeof id !== 'number') return
    const call = pending.get(id)
    if (call === undefined) return
    pending.delete(id)
    if (message.ok === true) call.resolve(message.data)
    else call.reject(new Error(typeof message.error === 'string' ? message.error : 'SDK call failed'))
    return
  }

  const id = message.id
  const method = message.method
  if (typeof id !== 'number' || typeof method !== 'string') return
  const params = (message.params ?? {}) as Record<string, unknown>

  void (async () => {
    try {
      let data: unknown = null

      if (method === 'provide') {
        const widgetId = String(params.widgetId ?? '')
        const handler = widgetHandlers.get(widgetId)
        if (handler === undefined) throw new Error('Unknown widget')
        data = await handler(params.settings ?? {})
      } else if (method === 'action') {
        const actionId = String(params.actionId ?? '')
        const handler = actionHandlers.get(actionId)
        if (handler === undefined) throw new Error('Unknown action')
        data = await handler(params.settings ?? {})
      } else if (method === 'card') {
        if (cardHandler === null) throw new Error('No card handler')
        data = await cardHandler(String(params.action ?? ''), params.args ?? {})
      } else {
        throw new Error('Unknown request method')
      }

      send({ type: 'response', id, ok: true, data })
    } catch (error) {
      send({ type: 'response', id, ok: false, error: (error as Error).message })
    }
  })()
})

const module_ = await import(pathToFileURL(pluginMain).href) as {
  register?: (sdk: typeof ctx) => void
  default?: (sdk: typeof ctx) => void
}
const register = module_.register ?? module_.default
if (typeof register === 'function') register(ctx)

send({ type: 'ready' })
