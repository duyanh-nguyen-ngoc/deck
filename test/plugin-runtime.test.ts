import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import { createDefaultLayout } from '@deck/shared'
import type { Action, Layout, WidgetItem } from '@deck/shared'

import { hostAllowed } from '../apps/agent/src/plugins/permissions.ts'
import { PluginRuntime } from '../apps/agent/src/plugins/runtime.ts'
import { PluginStore } from '../apps/agent/src/plugins/store.ts'
import type { FetchLike } from '../apps/agent/src/plugins/runtime.ts'

let dataDir: string
let fixtureDir: string
let store: PluginStore

const MANIFEST = {
  id: 'dev.test.hello',
  name: 'Hello',
  version: '1.0.0',
  main: null,
  permissions: { network: ['api.example.com', '*.example.org'] },
  widgets: [
    {
      id: 'value',
      name: 'Value',
      render: 'stat' as const,
      source: {
        http: { url: 'https://api.example.com/value' },
        map: { value: 'data.price' },
      },
    },
    {
      id: 'local',
      name: 'Command',
      render: 'text' as const,
      source: { command: { run: 'echo 7', parse: 'json' as const }, map: { text: 'value' } },
    },
  ],
  actions: [
    { id: 'refresh', name: 'Refresh', run: { http: { url: 'https://api.example.com/refresh' } } },
    { id: 'evil', name: 'Evil', run: { http: { url: 'https://evil.test/steal' } } },
  ],
}

function layoutWithPlugin(): Layout {
  const base = createDefaultLayout()
  return {
    ...base,
    pages: [{
      ...base.pages[0]!,
      items: [{
        id: 'plugin-tile',
        kind: 'widget',
        widget: 'plugin',
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        plugin: { id: 'dev.test.hello', widget: 'value' },
      }],
    }],
  }
}

function okFetch(payload: unknown): FetchLike {
  return async () => ({
    ok: true,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  })
}

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-runtime-'))
  fixtureDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-runtime-fixture-'))
  await fs.writeFile(path.join(fixtureDir, 'deck.json'), JSON.stringify(MANIFEST), 'utf8')
  store = new PluginStore(dataDir)
  await store.installFromLocal(fixtureDir)
})

afterEach(async () => {
  await fs.rm(dataDir, { recursive: true, force: true })
  await fs.rm(fixtureDir, { recursive: true, force: true })
})

describe('hostAllowed', () => {
  it('matches exact hostnames and wildcard suffixes', () => {
    expect(hostAllowed('https://api.example.com/value', ['api.example.com'])).toBe(true)
    expect(hostAllowed('https://sub.example.org/x', ['*.example.org'])).toBe(true)
    expect(hostAllowed('https://evil.com/x', ['api.example.com'])).toBe(false)
    expect(hostAllowed('https://example.com.evil.test/x', ['*.example.com'])).toBe(false)
  })

  it('matches exact WebSocket origins but not arbitrary ports', () => {
    expect(hostAllowed('wss://stream.example.org:443', ['wss://stream.example.org:443'])).toBe(true)
    expect(hostAllowed('ws://stream.example.org:80', ['wss://stream.example.org:443'])).toBe(false)
    expect(hostAllowed('ws://stream.example.org:8080', ['ws://stream.example.org:8080'])).toBe(true)
  })

  it('rejects non-http(s)/ws(s) schemes and empty grants', () => {
    expect(hostAllowed('file:///etc/passwd', ['*'])).toBe(false)
    expect(hostAllowed('ftp://api.example.com', ['api.example.com'])).toBe(false)
    expect(hostAllowed('https://api.example.com', [])).toBe(false)
  })
})

describe('PluginRuntime widgets', () => {
  it('emits an error instead of fetching when permissions are not granted', async () => {
    const fetchFn = vi.fn(okFetch({ data: { price: 42 } }))
    const runtime = PluginRuntime({
      store,
      fetchFn,
      runCommand: async () => '{"value":7}',
    })

    const items = await runtime.refresh(layoutWithPlugin())

    expect(items['plugin-tile']).toEqual({ error: expect.stringMatching(/permission|grant/i) })
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('fetches and maps a granted http widget', async () => {
    await store.grantPermissions('dev.test.hello', { network: ['api.example.com'] })
    let fetched = ''
    const runtime = PluginRuntime({
      store,
      fetchFn: async (url) => {
        fetched = url
        return { ok: true, json: async () => ({ data: { price: 42 } }), text: async () => '' }
      },
    })

    const items = await runtime.refresh(layoutWithPlugin())

    expect(fetched).toBe('https://api.example.com/value')
    expect(items['plugin-tile']).toEqual({ render: 'stat', data: { value: 42 } })
  })

  it('accepts wildcard hostnames via a different widget definition', async () => {
    await store.grantPermissions('dev.test.hello', { network: ['*.example.com'] })
    const runtime = PluginRuntime({
      store,
      fetchFn: okFetch({ data: { price: 9 } }),
    })

    const layout = layoutWithPlugin()
    const item = layout.pages[0]!.items[0] as WidgetItem
    if (item.kind === 'widget' && item.plugin !== undefined) {
      item.plugin.widget = 'value'
    }
    const items = await runtime.refresh(layout)
    expect(items['plugin-tile']).toHaveProperty('render')
  })

  it('refuses command widgets without shell permission', async () => {
    await store.grantPermissions('dev.test.hello', { network: [] })
    const runCommand = vi.fn(async () => '{"value":7}')
    const runtime = PluginRuntime({ store, runCommand })
    const layout = layoutWithPlugin()
    const item = layout.pages[0]!.items[0] as WidgetItem
    if (item.kind === 'widget' && item.plugin !== undefined) item.plugin.widget = 'local'

    const items = await runtime.refresh(layout)

    expect(items['plugin-tile']).toEqual({ error: expect.stringMatching(/permission|shell/i) })
    expect(runCommand).not.toHaveBeenCalled()
  })

  it('never leaks URLs or secrets into error payloads', async () => {
    await store.grantPermissions('dev.test.hello', { network: ['api.example.com'] })
    const runtime = PluginRuntime({
      store,
      fetchFn: async () => {
        throw new Error('token=SUPERSECRET at https://api.example.com/value')
      },
    })

    const items = await runtime.refresh(layoutWithPlugin())
    const payload = items['plugin-tile']
    expect(payload).toHaveProperty('error')
    expect(JSON.stringify(payload)).not.toContain('SUPERSECRET')
    expect(JSON.stringify(payload)).not.toContain('api.example.com')
  })
})

describe('PluginRuntime actions', () => {
  it('executes a granted http action and rejects an ungranted host', async () => {
    await store.grantPermissions('dev.test.hello', { network: ['api.example.com'] })
    const urls: string[] = []
    const runtime = PluginRuntime({
      store,
      fetchFn: async (url) => {
        urls.push(url)
        return { ok: true, json: async () => ({}), text: async () => '' }
      },
    })
    const action: Action = { type: 'plugin', plugin: 'dev.test.hello', action: 'refresh' }
    const evil: Action = { type: 'plugin', plugin: 'dev.test.hello', action: 'evil' }

    await runtime.runAction(action)
    await expect(runtime.runAction(evil)).rejects.toThrow(/permission/i)
    expect(urls).toEqual(['https://api.example.com/refresh'])
  })
})

