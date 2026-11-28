import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { promises as fs } from 'node:fs'
import * as http from 'node:http'
import * as os from 'node:os'
import * as path from 'node:path'
import WebSocket from 'ws'

import { createAgent } from '../apps/agent/src/server.ts'
import type { AgentServer } from '../apps/agent/src/server.ts'
import type { Action } from '@deck/shared'

type Message = { type: string; [key: string]: unknown }

let dataDir: string
let agent: AgentServer
let port: number
let base: string
let actions: Action[]

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-server-'))
  actions = []
  agent = await createAgent({
    port: 0,
    dataDir,
    onAction: (resolved) => {
      actions.push(resolved.action)
    },
  })
  port = agent.port
  base = `http://127.0.0.1:${port}`
})

afterEach(async () => {
  await agent.close()
  await fs.rm(dataDir, { recursive: true, force: true })
})

function localHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    host: `localhost:${port}`,
    'content-type': 'application/json',
    'x-deck': '1',
    ...extra,
  }
}

/** Node fetch ignores a custom Host header, so use a raw request for rebinding tests. */
function rawGet(pathname: string, host: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const request = http.request(
      { hostname: '127.0.0.1', port, path: pathname, method: 'GET', headers: { host } },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
        response.on('end', () => {
          resolve({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        })
      },
    )
    request.on('error', reject)
    request.end()
  })
}

async function pair(): Promise<string> {
  const response = await fetch(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pin: agent.pairing.getPin(), name: 'Test Phone' }),
  })
  expect(response.status).toBe(200)
  return (response.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
}

type ConnectedClient = {
  ws: WebSocket
  messages: Message[]
}

async function connect(cookie?: string, origin?: string): Promise<ConnectedClient> {
  const messages: Message[] = []
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
    headers: {
      Origin: origin ?? `http://127.0.0.1:${port}`,
      ...(cookie === undefined ? {} : { Cookie: cookie }),
    },
  })

  ws.on('message', (data) => {
    messages.push(JSON.parse(data.toString()) as Message)
  })

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve())
    ws.once('error', reject)
  })

  return { ws, messages }
}

async function waitForMessage(client: ConnectedClient, type: string, timeoutMs = 2000): Promise<Message> {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const found = client.messages.find((message) => message.type === type)
    if (found !== undefined) return found
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`Timed out waiting for ${type}; saw ${client.messages.map((m) => m.type).join(', ')}`)
}

async function expectUpgradeRejected(cookie: string | undefined, origin: string, status: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      headers: {
        Origin: origin,
        ...(cookie === undefined ? {} : { Cookie: cookie }),
      },
    })

    ws.once('unexpected-response', (_request, response) => {
      try {
        expect(response.statusCode).toBe(status)
        resolve()
      } catch (error) {
        reject(error as Error)
      }
    })
    ws.once('open', () => {
      ws.close()
      reject(new Error('WebSocket unexpectedly opened'))
    })
    ws.once('error', () => undefined)
  })
}

describe('pairing endpoint', () => {
  it('pairs with a valid PIN and returns a device cookie', async () => {
    const response = await fetch(`${base}/api/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pin: agent.pairing.getPin(), name: 'Phone' }),
    })

    expect(response.status).toBe(200)
    const setCookie = response.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain('deck_token=')
    expect(setCookie).toContain('HttpOnly')
    expect(await agent.pairing.listDevices()).toHaveLength(1)
  })

  it('rejects a wrong PIN with 401', async () => {
    const pin = agent.pairing.getPin()
    const wrong = pin === '000000' ? '111111' : '000000'
    const response = await fetch(`${base}/api/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pin: wrong }),
    })

    expect(response.status).toBe(401)
    expect(await agent.pairing.listDevices()).toHaveLength(0)
  })

  it('returns 429 with Retry-After on the sixth failure', async () => {
    const pin = agent.pairing.getPin()
    const wrong = pin === '000000' ? '111111' : '000000'

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await fetch(`${base}/api/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pin: wrong }),
      })
      expect(response.status).toBe(401)
    }

    const limited = await fetch(`${base}/api/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pin: wrong }),
    })

    expect(limited.status).toBe(429)
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0)
  })
})

describe('WebSocket authentication', () => {
  it('rejects a plain GET /ws without a cookie', async () => {
    const response = await fetch(`${base}/ws`)
    expect(response.status).toBe(401)
  })

  it('rejects an upgrade without a cookie', async () => {
    await expectUpgradeRejected(undefined, `http://127.0.0.1:${port}`, 401)
  })

  it('rejects a valid cookie with a foreign Origin', async () => {
    const cookie = await pair()
    await expectUpgradeRejected(cookie, 'http://evil.com', 403)
  })

  it('accepts a paired cookie and matching Origin and sends the layout', async () => {
    const cookie = await pair()
    const client = await connect(cookie)

    try {
      const message = await waitForMessage(client, 'layout')
      const layout = message.layout as { version: number; pages: unknown[] }
      const frames = client.messages.filter((entry) => entry.type === 'assets' || entry.type === 'layout')

      expect(layout.version).toBe(1)
      expect(layout.pages).toHaveLength(2)
      expect(frames.length).toBeGreaterThanOrEqual(1)

      const last = frames.at(-1) as Message & { assetParts?: number }
      expect(last.assetParts ?? 0).toBeGreaterThanOrEqual(0)
    } finally {
      client.ws.close()
    }
  })

  it('answers ping with pong', async () => {
    const cookie = await pair()
    const client = await connect(cookie)

    try {
      client.ws.send(JSON.stringify({ type: 'ping' }))
      expect((await waitForMessage(client, 'pong')).type).toBe('pong')
    } finally {
      client.ws.close()
    }
  })
})

describe('localhost-only management routes', () => {
  it('rejects /api/layout from a LAN Host', async () => {
    const response = await rawGet('/api/layout', `192.168.1.50:${port}`)
    expect(response.status).toBe(403)
  })

  it('rejects PUT without x-deck and accepts it with x-deck, broadcasting the layout', async () => {
    const cookie = await pair()
    const client = await connect(cookie)

    try {
      const withoutCsrf = await fetch(`${base}/api/layout`, {
        method: 'PUT',
        headers: { host: `localhost:${port}`, 'content-type': 'application/json' },
        body: '{}',
      })
      expect(withoutCsrf.status).toBe(403)

      const layout = await agent.config.loadLayout()
      const updated = { ...layout, theme: { ...layout.theme, accent: '#123456' } }
      client.messages.length = 0

      const response = await fetch(`${base}/api/layout`, {
        method: 'PUT',
        headers: localHeaders(),
        body: JSON.stringify(updated),
      })
      expect(response.status).toBe(200)

      const broadcast = await waitForMessage(client, 'layout')
      const received = broadcast.layout as { theme: { accent: string } }
      expect(received.theme.accent).toBe('#123456')
    } finally {
      client.ws.close()
    }
  })

  it('serves /api/hello only on localhost and exposes the PIN and LAN URL', async () => {
    const ok = await rawGet('/api/hello', `localhost:${port}`)
    expect(ok.status).toBe(200)
    const body = JSON.parse(ok.body) as { pin: string; lanUrls: { base: string } }
    expect(body.pin).toMatch(/^\d{6}$/)
    expect(body.lanUrls.base).toContain('http://')

    const denied = await rawGet('/api/hello', `evil.com:${port}`)
    expect(denied.status).toBe(403)
  })

  it('never exposes management routes from a LAN Host', async () => {
    for (const route of ['/api/devices', '/api/webhooks', '/api/apps']) {
      const response = await rawGet(route, `192.168.1.50:${port}`)
      expect(response.status, route).toBe(403)
    }
  })
})

describe('authenticated LAN webhooks', () => {
  it('requires a Bearer secret and broadcasts pushed values', async () => {
    const cookie = await pair()
    const client = await connect(cookie)
    const webhook = await agent.webhooks.createWebhook('temp', 'Temperature')

    try {
      client.messages.length = 0

      const denied = await fetch(`${base}/api/push/temp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ value: '42' }),
      })
      expect(denied.status).toBe(401)

      const accepted = await fetch(`${base}/api/push/temp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${webhook.secret}`,
        },
        body: JSON.stringify({ value: '42', sub: 'celsius' }),
      })
      expect(accepted.status).toBe(200)

      const pushed = (await waitForMessage(client, 'pushed')).values as Record<string, { value: string }>
      expect(pushed.temp?.value).toBe('42')
    } finally {
      client.ws.close()
    }
  })

  it('broadcasts notifications with a valid secret', async () => {
    const cookie = await pair()
    const client = await connect(cookie)
    const webhook = await agent.webhooks.createWebhook('notify', 'Notifications')

    try {
      const response = await fetch(`${base}/api/notify`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${webhook.secret}`,
        },
        body: JSON.stringify({ title: 'Doorbell', body: 'Someone is at the door' }),
      })
      expect(response.status).toBe(200)

      const notification = (await waitForMessage(client, 'notify')).notification as { title: string }
      expect(notification.title).toBe('Doorbell')
    } finally {
      client.ws.close()
    }
  })
})

describe('reference-only action frames', () => {
  it('ignores unknown IDs and inline action payloads', async () => {
    const cookie = await pair()
    const client = await connect(cookie)

    try {
      client.ws.send(JSON.stringify({ type: 'action', pageId: 'bad', itemId: 'bad' }))
      client.ws.send(JSON.stringify({ type: 'action', itemId: 'lock' }))
      client.ws.send(
        JSON.stringify({
          type: 'action',
          pageId: 'home',
          itemId: 'lock',
          action: { type: 'shell', command: 'whoami' },
        }),
      )
      client.ws.send(JSON.stringify({ type: 'action', pageId: 'home', itemId: 'clock' }))

      await new Promise((resolve) => setTimeout(resolve, 100))
      expect(actions).toHaveLength(0)
    } finally {
      client.ws.close()
    }
  })

  it('executes a resolved action from the saved layout', async () => {
    const cookie = await pair()
    const client = await connect(cookie)

    try {
      client.ws.send(JSON.stringify({ type: 'action', pageId: 'home', itemId: 'lock' }))

      const started = Date.now()
      while (actions.length === 0 && Date.now() - started < 1500) {
        await new Promise((resolve) => setTimeout(resolve, 10))
      }

      expect(actions).toHaveLength(1)
      expect(actions[0]?.type).toBe('lock')
    } finally {
      client.ws.close()
    }
  })
})

describe('shutdown', () => {
  it('closes cleanly with active clients', async () => {
    const cookie = await pair()
    const client = await connect(cookie)
    expect(client.ws.readyState).toBe(WebSocket.OPEN)

    await agent.close()
    expect(client.ws.readyState).toBeGreaterThanOrEqual(WebSocket.CLOSING)
  })
})
