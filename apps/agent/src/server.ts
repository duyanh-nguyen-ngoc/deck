/**
 * Deck local agent: one `node:http` server for the phone deck, localhost-only
 * management APIs, token-authenticated LAN webhooks, and a WebSocket
 * broadcaster.
 *
 * Client action frames are references only. The server resolves every action
 * against its own saved layout before dispatching, so a phone can never send
 * an inline shell command.
 */

import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import * as http from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import * as path from 'node:path'

import { WebSocket, WebSocketServer } from 'ws'

import {
  DEFAULT_PORT,
  isClientMessage,
  layoutFrames,
} from '@deck/shared'
import type {
  Action,
  ButtonItem,
  Layout,
  Notification,
  Page,
  ServerMessage,
} from '@deck/shared'

import { ActionRunner } from './actions.ts'
import { ConfigStore, getDataDir } from './config.ts'
import { localRequestError, wsOriginAllowed } from './guard.ts'
import { getLanAddresses, phoneAllowedNames, phoneUrls } from './net.ts'
import { createNullPlatform } from './platform/index.ts'
import type { Platform } from './platform/types.ts'
import { PairingService } from './pairing.ts'
import { PinRateLimiter } from './ratelimit.ts'
import { PluginRuntime } from './plugins/runtime.ts'
import { PluginStore } from './plugins/store.ts'
import { StatsService } from './stats.ts'
import { WeatherService } from './weather.ts'
import { WebhookStore } from './webhooks.ts'

export const AGENT_VERSION = '0.1.0'

export type ResolvedAction = {
  action: Action
  item: ButtonItem
  page: Page
}

export type ResolvedControl = {
  control: 'playpause' | 'next' | 'previous' | 'volume'
  value: number | undefined
  itemId: string
  page: Page
}

export type AgentOptions = {
  port?: number
  dataDir?: string
  onAction?: (resolved: ResolvedAction) => void
  onControl?: (resolved: ResolvedControl) => void
  logger?: (message: string) => void
  staticRoots?: { deck?: string; manage?: string }
  /** Inject a real platform; omitted in tests to keep them OS-independent. */
  platform?: Platform
  disposePlatformOnClose?: boolean
}

export type AgentServer = {
  server: http.Server
  wss: WebSocketServer
  port: number
  dataDir: string
  config: ConfigStore
  pairing: PairingService
  limiter: PinRateLimiter
  webhooks: WebhookStore
  pluginStore: PluginStore
  platform: Platform
  getLayout(): Promise<Layout>
  broadcast(message: ServerMessage): void
  close(): Promise<void>
}

const DECK_PLACEHOLDER = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Deck</title></head>
<body><h1>Deck phone panel</h1><p>The built phone UI is not available yet. It will be served here in Phase 4.</p></body></html>`

const MANAGE_PLACEHOLDER = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Deck management</title></head>
<body><h1>Deck management</h1><p>The built management UI is not available yet. It will be served here in Phase 5.</p></body></html>`

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  })
  response.end(payload)
}

function sendText(response: ServerResponse, status: number, text: string, contentType = 'text/plain; charset=utf-8'): void {
  response.writeHead(status, {
    'content-type': contentType,
    'content-length': Buffer.byteLength(text),
  })
  response.end(text)
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.from(chunk))
  const raw = Buffer.concat(chunks).toString('utf8')
  if (raw.length === 0) return {}
  const parsed: unknown = JSON.parse(raw)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('JSON body must be an object')
  }
  return parsed as Record<string, unknown>
}

function rejectUpgrade(socket: import('node:stream').Duplex, status: number, reason: string): void {
  socket.write(
    `HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  )
  socket.destroy()
}

async function serveStatic(
  root: string | undefined,
  pathname: string,
  response: ServerResponse,
): Promise<boolean> {
  if (root === undefined) return false

  let relative = pathname.replace(/^\/+/, '')
  if (relative.length === 0 || relative.endsWith('/')) relative += 'index.html'

  const base = path.resolve(root)
  const resolved = path.resolve(base, relative)
  if (resolved !== base && !resolved.startsWith(base + path.sep)) return false

  try {
    const data = await fs.readFile(resolved)
    const ext = path.extname(resolved).toLowerCase()
    const contentType =
      ext === '.html'
        ? 'text/html; charset=utf-8'
        : ext === '.js'
          ? 'text/javascript; charset=utf-8'
          : ext === '.css'
            ? 'text/css; charset=utf-8'
            : ext === '.json' || ext === '.webmanifest'
              ? 'application/json; charset=utf-8'
              : ext === '.svg'
                ? 'image/svg+xml'
                : ext === '.png'
                  ? 'image/png'
                  : 'application/octet-stream'
    response.writeHead(200, { 'content-type': contentType })
    response.end(data)
    return true
  } catch {
    return false
  }
}

export async function createAgent(options: AgentOptions = {}): Promise<AgentServer> {
  const requestedPort = options.port ?? DEFAULT_PORT
  let port = requestedPort
  const dataDir = options.dataDir ?? getDataDir()
  const log = options.logger ?? ((message: string) => console.log(message))

  const config = new ConfigStore(dataDir)
  const pairing = new PairingService(dataDir)
  const limiter = PinRateLimiter()
  const webhooks = new WebhookStore(dataDir)
  const platform = options.platform ?? createNullPlatform()
  const actionRunner = ActionRunner(platform)
  const pluginStore = new PluginStore(dataDir)
  const pluginRuntime = PluginRuntime({
    store: pluginStore,
    actionRunner,
    dataDir,
    onNotification: (title, body, level) => {
      broadcast({
        type: 'notify',
        notification: {
          id: randomUUID(),
          title,
          body,
          level: level === 'warn' || level === 'error' ? level : 'info',
          at: Date.now(),
        },
      })
    },
  })
  const weather = WeatherService()
  const wss = new WebSocketServer({ noServer: true })

  let currentLayout = await config.loadLayout()
  let cachedMedia: import('@deck/shared').MediaState | null = null
  const weatherByKey: Record<string, import('@deck/shared').WeatherData> = {}
  let pluginItems: Record<string, import('@deck/shared').PluginPayload> = {}
  const backgroundTimers: NodeJS.Timeout[] = []

  const stats = StatsService({
    platform,
    gpu: options.platform !== undefined,
    onSample: (sample) => broadcast({ type: 'stats', stats: sample }),
  })
  let closed = false

  async function getLayout(): Promise<Layout> {
    return currentLayout
  }

  function broadcast(message: ServerMessage): void {
    const payload = JSON.stringify(message)
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(payload)
    }
  }

  function sendLayout(client: WebSocket, layout: Layout = currentLayout): void {
    if (client.readyState !== WebSocket.OPEN) return
    for (const frame of layoutFrames(layout, {})) client.send(frame)
  }

  function sendSnapshot(client: WebSocket): void {
    if (client.readyState !== WebSocket.OPEN) return

    const latest = stats.latest()
    if (latest !== null) client.send(JSON.stringify({ type: 'stats', stats: latest } satisfies ServerMessage))
    client.send(JSON.stringify({ type: 'media', media: cachedMedia } satisfies ServerMessage))
    if (Object.keys(weatherByKey).length > 0) {
      client.send(JSON.stringify({ type: 'weather', weather: weatherByKey } satisfies ServerMessage))
    }
    if (Object.keys(pluginItems).length > 0) {
      client.send(JSON.stringify({ type: 'plugin', items: pluginItems } satisfies ServerMessage))
    }
    client.send(JSON.stringify({ type: 'pushed', values: webhooks.getPushedValues() } satisfies ServerMessage))
  }

  async function refreshMedia(): Promise<void> {
    try {
      const media = await platform.readMedia()
      if (JSON.stringify(media) !== JSON.stringify(cachedMedia)) {
        cachedMedia = media
        broadcast({ type: 'media', media })
      }
    } catch (error) {
      log(`[deck] media read failed: ${(error as Error).message}`)
    }
  }

  async function refreshPlugins(): Promise<void> {
    try {
      pluginItems = await pluginRuntime.refresh(currentLayout)
      broadcast({ type: 'plugin', items: pluginItems })
    } catch (error) {
      log(`[deck] plugin refresh failed: ${(error as Error).message}`)
    }
  }

  async function refreshWeather(): Promise<void> {
    const locations: Array<{ latitude: number; longitude: number; name: string; unit: 'c' | 'f' }> = []

    for (const page of currentLayout.pages) {
      for (const item of page.items) {
        if (item.kind !== 'widget' || item.widget !== 'weather') continue
        const options = item.weather
        locations.push({
          latitude: options?.latitude ?? 10.82,
          longitude: options?.longitude ?? 106.63,
          name: options?.locationName ?? 'Current location',
          unit: options?.unit ?? 'c',
        })
      }
    }

    for (const location of locations) {
      try {
        const data = await weather.getWeather(
          location.latitude,
          location.longitude,
          location.name,
          location.unit,
        )
        weatherByKey[data.locationName] = data
      } catch (error) {
        log(`[deck] weather refresh failed: ${(error as Error).message}`)
      }
    }

    if (Object.keys(weatherByKey).length > 0) {
      broadcast({ type: 'weather', weather: weatherByKey })
    }
  }

  async function resolveAction(pageId: string, itemId: string): Promise<ResolvedAction | null> {
    const page = currentLayout.pages.find((candidate) => candidate.id === pageId)
    if (page === undefined) return null

    const item = page.items.find((candidate) => candidate.id === itemId)
    if (item === undefined || item.kind !== 'button' || item.action === undefined) return null

    return { action: item.action, item, page }
  }

  async function handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
    const pathname = url.pathname
    const method = request.method ?? 'GET'

    try {
      if (pathname === '/ws') {
        sendText(response, 401, 'Unauthorized: use a WebSocket upgrade with a paired cookie')
        return
      }

      const isManagement =
        (pathname.startsWith('/api/') &&
          pathname !== '/api/pair' &&
          !pathname.startsWith('/api/push/') &&
          pathname !== '/api/notify') ||
        pathname === '/manage' ||
        pathname.startsWith('/manage/')

      if (isManagement) {
        const error = localRequestError({
          port,
          method,
          headers: request.headers,
        })
        if (error !== null) {
          sendText(response, 403, error)
          return
        }
      }

      if (pathname === '/api/pair' && method === 'POST') {
        const ip = request.socket.remoteAddress ?? 'unknown'
        const rate = limiter.check(ip)
        if (!rate.allowed) {
          response.setHeader('Retry-After', String(rate.retryAfterSec ?? 60))
          sendJson(response, 429, { error: 'Too Many Requests' })
          return
        }

        let body: Record<string, unknown>
        try {
          body = await readJson(request)
        } catch {
          sendJson(response, 400, { error: 'Invalid JSON body' })
          return
        }

        const pin = typeof body.pin === 'string' ? body.pin : ''
        const name = typeof body.name === 'string' ? body.name : 'Phone'
        const result = await pairing.pair(pin, name)

        if (result === null) {
          const { rotatePin } = limiter.recordFailure(ip)
          if (rotatePin) {
            pairing.rotatePin()
            log('[deck] PIN rotated after the global failure threshold')
          }
          log(`[deck] failed pairing attempt from ${ip}`)
          sendJson(response, 401, { error: 'Invalid PIN' })
          return
        }

        limiter.recordSuccess(ip)
        response.setHeader('Set-Cookie', result.cookieHeader)
        sendJson(response, 200, { device: pairing.summary(result.device) })
        return
      }

      if (pathname.startsWith('/api/push/') && method === 'POST') {
        const key = decodeURIComponent(pathname.slice('/api/push/'.length))
        if (!(await webhooks.verifyWebhook(key, request.headers.authorization))) {
          sendJson(response, 401, { error: 'Invalid webhook secret' })
          return
        }

        let body: Record<string, unknown>
        try {
          body = await readJson(request)
        } catch {
          sendJson(response, 400, { error: 'Invalid JSON body' })
          return
        }

        const value = typeof body.value === 'string' ? body.value : String(body.value ?? '')
        const sub = typeof body.sub === 'string' ? body.sub : undefined
        const entry = webhooks.setPush(key, value, sub)
        broadcast({ type: 'pushed', values: webhooks.getPushedValues() })
        sendJson(response, 200, { ok: true, at: entry.at })
        return
      }

      if (pathname === '/api/notify' && method === 'POST') {
        let body: Record<string, unknown>
        try {
          body = await readJson(request)
        } catch {
          sendJson(response, 400, { error: 'Invalid JSON body' })
          return
        }

        const key = typeof body.key === 'string' ? body.key : 'notify'
        const secret = extractBearer(request.headers.authorization)
        const verified =
          secret !== null && (await webhooks.verifyWebhook(key, `Bearer ${secret}`))

        if (!verified) {
          sendJson(response, 401, { error: 'Invalid webhook secret' })
          return
        }

        const notification = webhooks.addNotification({
          title: typeof body.title === 'string' ? body.title : 'Notification',
          body: typeof body.body === 'string' ? body.body : undefined,
          level:
            body.level === 'info' || body.level === 'warn' || body.level === 'error'
              ? body.level
              : 'info',
        })
        broadcast({ type: 'notify', notification })
        sendJson(response, 200, notification)
        return
      }

      if (pathname === '/api/hello' && method === 'GET') {
        sendJson(response, 200, {
          version: AGENT_VERSION,
          port,
          lanUrls: phoneUrls(port, pairing.getPin()),
          pin: pairing.getPin(),
        })
        return
      }

      if (pathname === '/api/layout' && method === 'GET') {
        sendJson(response, 200, currentLayout)
        return
      }

      if (pathname === '/api/layout' && method === 'PUT') {
        let body: unknown
        try {
          body = await readJson(request)
        } catch {
          sendJson(response, 400, { error: 'Invalid JSON body' })
          return
        }

        currentLayout = await config.saveLayout(body)
        for (const frame of layoutFrames(currentLayout, {})) broadcast(JSON.parse(frame) as ServerMessage)
        void refreshPlugins()
        sendJson(response, 200, currentLayout)
        return
      }

      if (pathname === '/api/layout/undo' && method === 'POST') {
        const result = await config.undoLayout()
        if (result === null) {
          sendJson(response, 404, { error: 'Nothing to undo' })
          return
        }
        currentLayout = result.layout
        for (const frame of layoutFrames(currentLayout, {})) broadcast(JSON.parse(frame) as ServerMessage)
        void refreshPlugins()
        sendJson(response, 200, result)
        return
      }

      if (pathname === '/api/devices' && method === 'GET') {
        sendJson(response, 200, await pairing.listDevices())
        return
      }

      const deviceMatch = /^\/api\/devices\/([^/]+)$/.exec(pathname)
      if (deviceMatch !== null && method === 'DELETE') {
        const removed = await pairing.revokeDevice(decodeURIComponent(deviceMatch[1] ?? ''))
        sendJson(response, removed ? 200 : 404, { removed })
        return
      }

      if (pathname === '/api/pair/pin' && method === 'POST') {
        sendJson(response, 200, { pin: pairing.rotatePin() })
        return
      }

      if (pathname === '/api/webhooks' && method === 'GET') {
        sendJson(response, 200, await webhooks.listWebhooks())
        return
      }

      if (pathname === '/api/webhooks' && method === 'POST') {
        const body = await readJson(request)
        const key = typeof body.key === 'string' ? body.key : ''
        const label = typeof body.label === 'string' ? body.label : key
        try {
          const created = await webhooks.createWebhook(key, label)
          sendJson(response, 201, created)
        } catch (error) {
          sendJson(response, 400, { error: (error as Error).message })
        }
        return
      }

      const webhookMatch = /^\/api\/webhooks\/([^/]+)$/.exec(pathname)
      if (webhookMatch !== null && method === 'DELETE') {
        const removed = await webhooks.deleteWebhook(decodeURIComponent(webhookMatch[1] ?? ''))
        sendJson(response, removed ? 200 : 404, { removed })
        return
      }

      if (pathname === '/api/apps' && method === 'GET') {
        sendJson(response, 200, await platform.listApps())
        return
      }

      if (pathname === '/api/apps/icon' && method === 'GET') {
        const id = url.searchParams.get('id') ?? ''
        if (id.length === 0) {
          sendJson(response, 400, { error: 'Missing id' })
          return
        }
        const icon = await platform.getAppIcon(id)
        if (icon === null) {
          sendJson(response, 404, { error: 'Icon unavailable' })
          return
        }
        sendJson(response, 200, { icon })
        return
      }

      if (pathname === '/api/weather' && method === 'GET') {
        sendJson(response, 200, weatherByKey)
        return
      }

      if (pathname === '/api/weather/geocode' && method === 'GET') {
        const query = url.searchParams.get('q') ?? ''
        if (query.length === 0) {
          sendJson(response, 400, { error: 'Missing q' })
          return
        }
        sendJson(response, 200, await weather.geocode(query))
        return
      }

      if (pathname === '/api/plugins' && method === 'GET') {
        sendJson(response, 200, await pluginStore.list())
        return
      }

      if (pathname === '/api/plugins' && method === 'POST') {
        const body = await readJson(request)
        const source = typeof body.source === 'string' ? body.source.trim() : ''
        if (source.length === 0) {
          sendJson(response, 400, { error: 'Missing source' })
          return
        }

        try {
          const { existsSync } = await import('node:fs')
          const isLocal = existsSync(source) || source.startsWith('local:')
          const state = isLocal
            ? await pluginStore.installFromLocal(source.startsWith('local:') ? source.slice(6) : source)
            : await pluginStore.installFromGitHub(source, (url) => fetch(url))
          sendJson(response, 201, state)
          void refreshPlugins()
        } catch (error) {
          sendJson(response, 400, { error: (error as Error).message })
        }
        return
      }

      const pluginControlMatch = /^\/api\/plugins\/([^/]+)\/(logs|restart|stop)$/.exec(pathname)
      if (pluginControlMatch !== null) {
        const id = decodeURIComponent(pluginControlMatch[1] ?? '')
        const operation = pluginControlMatch[2]

        if (operation === 'logs' && method === 'GET') {
          sendJson(response, 200, { lines: pluginRuntime.getHost(id)?.logs() ?? [] })
          return
        }
        if (operation === 'restart' && method === 'POST') {
          sendJson(response, 200, { restarted: await pluginRuntime.restartHost(id) })
          void refreshPlugins()
          return
        }
        if (operation === 'stop' && method === 'POST') {
          sendJson(response, 200, { stopped: await pluginRuntime.stopHost(id) })
          return
        }
      }

      const pluginActionMatch = /^\/api\/plugins\/([^/]+)\/(grant|enabled|settings)$/.exec(pathname)
      if (pluginActionMatch !== null) {
        const id = decodeURIComponent(pluginActionMatch[1] ?? '')
        const operation = pluginActionMatch[2]
        const body = await readJson(request)

        try {
          const state =
            operation === 'grant'
              ? await pluginStore.grantPermissions(id, body.permissions)
              : operation === 'enabled'
                ? await pluginStore.setEnabled(id, body.enabled === true)
                : await pluginStore.setSettings(id, body)
          sendJson(response, 200, state)
          void refreshPlugins()
        } catch (error) {
          sendJson(response, 400, { error: (error as Error).message })
        }
        return
      }

      const pluginMatch = /^\/api\/plugins\/([^/]+)$/.exec(pathname)
      if (pluginMatch !== null && method === 'DELETE') {
        const removed = await pluginStore.remove(decodeURIComponent(pluginMatch[1] ?? ''))
        sendJson(response, removed ? 200 : 404, { removed })
        void refreshPlugins()
        return
      }

      if (pathname.startsWith('/api/')) {
        sendJson(response, 404, { error: 'Unknown endpoint' })
        return
      }

      if (pathname === '/manage' || pathname.startsWith('/manage/')) {
        const staticPath = pathname === '/manage' ? '/index.html' : pathname.slice('/manage'.length)
        if (await serveStatic(options.staticRoots?.manage, staticPath, response)) return
        sendText(response, 200, MANAGE_PLACEHOLDER, 'text/html; charset=utf-8')
        return
      }

      if (await serveStatic(options.staticRoots?.deck, pathname, response)) return
      sendText(response, 200, DECK_PLACEHOLDER, 'text/html; charset=utf-8')
    } catch (error) {
      log(`[deck] request error: ${(error as Error).message}`)
      if (!response.headersSent) sendJson(response, 500, { error: 'Internal Server Error' })
    }
  }

  function extractBearer(authorization: string | undefined): string | null {
    if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) return null
    const secret = authorization.slice('Bearer '.length).trim()
    return secret.length > 0 ? secret : null
  }

  const server = http.createServer((request, response) => {
    void handleRequest(request, response)
  })

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
    if (url.pathname !== '/ws') {
      socket.destroy()
      return
    }

    if (
      !wsOriginAllowed({
        origin: request.headers.origin,
        host: request.headers.host,
        port,
        allowedPhoneNames: phoneAllowedNames(),
      })
    ) {
      rejectUpgrade(socket, 403, 'Forbidden')
      return
    }

    void pairing.authenticateCookie(request.headers.cookie).then((device) => {
      if (device === null) {
        rejectUpgrade(socket, 401, 'Unauthorized')
        return
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request)
      })
    })
  })

  wss.on('connection', (client) => {
    sendLayout(client)
    sendSnapshot(client)

    client.on('message', (data) => {
      let message: unknown
      try {
        message = JSON.parse(data.toString())
      } catch {
        return
      }
      if (!isClientMessage(message)) return

      if (message.type === 'ping') {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify({ type: 'pong' } satisfies ServerMessage))
        }
        return
      }

      if (message.type === 'action') {
        void resolveAction(message.pageId, message.itemId).then(async (resolved) => {
          if (resolved === null) return
          options.onAction?.(resolved)
          try {
            if (resolved.action.type === 'plugin') await pluginRuntime.runAction(resolved.action)
            else await actionRunner.run(resolved.action)
          } catch (error) {
            log(`[deck] action failed: ${(error as Error).message}`)
          }
        })
        return
      }

      if (message.type === 'control') {
        const page = currentLayout.pages.find((candidate) => candidate.id === message.pageId)
        if (page === undefined) return
        const item = page.items.find((candidate) => candidate.id === message.itemId)
        // Built-in controls are only valid on a Now Playing widget.
        if (item === undefined || item.kind !== 'widget' || item.widget !== 'nowplaying') return

        options.onControl?.({
          control: message.control,
          value: message.value,
          itemId: message.itemId,
          page,
        })

        void (async () => {
          try {
            if (message.control === 'volume') {
              const level = Math.max(0, Math.min(100, Math.round(message.value ?? 0)))
              await platform.setVolume({ level })
            } else {
              await platform.mediaCommand(message.control)
            }
            await refreshMedia()
          } catch (error) {
            log(`[deck] control failed: ${(error as Error).message}`)
          }
        })()
        return
      }

      if (message.type === 'processes') {
        void platform.topProcesses(message.sort).then((processes) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify({ type: 'processes', processes } satisfies ServerMessage))
          }
        })
        return
      }

      if (message.type === 'plugin-card-action') {
        const page = currentLayout.pages.find((candidate) => candidate.id === message.pageId)
        const item = page?.items.find((candidate) => candidate.id === message.itemId)
        if (
          item === undefined ||
          item.kind !== 'widget' ||
          item.widget !== 'plugin' ||
          item.plugin === undefined
        ) {
          return
        }

        void pluginRuntime
          .cardAction(item.plugin.id, message.action, message.args)
          .then(async () => {
            const items = await pluginRuntime.refresh(currentLayout)
            if (client.readyState === WebSocket.OPEN) {
              client.send(JSON.stringify({ type: 'plugin', items } satisfies ServerMessage))
            }
          })
          .catch((error) => log(`[deck] plugin card action failed: ${(error as Error).message}`))
      }
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '0.0.0.0', () => {
      server.off('error', reject)
      resolve()
    })
  })

  const address = server.address()
  port = typeof address === 'object' && address !== null ? address.port : requestedPort

  stats.start()
  log('[deck] stats sampler started (2s interval, 450 samples retained)')
  void refreshMedia()
  void refreshWeather()
  void refreshPlugins()
  backgroundTimers.push(setInterval(() => void refreshMedia(), 2_000))
  backgroundTimers.push(setInterval(() => void refreshWeather(), 15 * 60_000))
  backgroundTimers.push(setInterval(() => void refreshPlugins(), 5_000))

  async function close(): Promise<void> {
    if (closed) return
    closed = true

    for (const timer of backgroundTimers) clearInterval(timer)
    await stats.stop()
    await pluginRuntime.dispose()

    for (const client of wss.clients) client.terminate()
    await new Promise<void>((resolve) => wss.close(() => resolve()))
    await new Promise<void>((resolve) => server.close(() => resolve()))

    if (options.disposePlatformOnClose === true && typeof platform.dispose === 'function') {
      await platform.dispose()
    }
  }

  return {
    server,
    wss,
    port,
    dataDir,
    config,
    pairing,
    limiter,
    webhooks,
    pluginStore,
    platform,
    getLayout,
    broadcast,
    close,
  }
}

