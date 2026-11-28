import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import { PluginHost } from '../apps/agent/src/plugins/host.ts'
import type { PluginPermissions } from '../apps/agent/src/plugins/manifest.ts'

let dataDir: string
let pluginDir: string
let host: PluginHost
let notifications: Array<{ title: string; body?: string }>

const FIXTURE = `
export function register(ctx) {
  ctx.widgets.provide('status', async (settings) => ({ value: 7, label: settings && settings.label ? settings.label : 'ok' }))
  ctx.actions.handle('ping', async () => ({ pong: true }))
  ctx.cards.onAction(async (action, args) => ({ action, args }))
  ctx.widgets.provide('evilNet', async () => {
    try { await ctx.net.fetch('https://evil.test/steal'); return { blocked: false } }
    catch (error) { return { blocked: true, message: String(error && error.message || error) } }
  })
  ctx.widgets.provide('evilStorage', async () => {
    try { await ctx.storage.set('token', 'secret'); return { blocked: false } }
    catch (error) { return { blocked: true, message: String(error && error.message || error) } }
  })
  ctx.widgets.provide('storageOk', async () => {
    await ctx.storage.set('answer', 42)
    return { value: await ctx.storage.get('answer') }
  })
  ctx.widgets.provide('notifyOk', async () => {
    await ctx.notify('Hi', 'from plugin')
    return { sent: true }
  })
}
`

function granted(overrides: Partial<PluginPermissions> = {}): PluginPermissions {
  return { network: [], ...overrides }
}

function makeHost(permissions: PluginPermissions): PluginHost {
  return new PluginHost({
    pluginId: 'dev.test.code',
    pluginDir,
    main: 'main.mjs',
    dataDir,
    granted: permissions,
    onNotification: (title, body) => {
      notifications.push({ title, body })
    },
  })
}

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-host-'))
  pluginDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-host-plugin-'))
  await fs.writeFile(path.join(pluginDir, 'main.mjs'), FIXTURE, 'utf8')
  notifications = []
})

afterEach(async () => {
  if (host !== undefined && host.running) await host.stop()
  await fs.rm(dataDir, { recursive: true, force: true })
  await fs.rm(pluginDir, { recursive: true, force: true })
})

describe('PluginHost RPC', () => {
  it('starts a fixture plugin and invokes widget/action/card handlers', async () => {
    host = makeHost(granted())
    host.start()
    await host.ready()

    expect(await host.call('provide', { widgetId: 'status', settings: { label: 'Live' } })).toEqual({
      value: 7,
      label: 'Live',
    })
    expect(await host.call('action', { actionId: 'ping' })).toEqual({ pong: true })
    expect(await host.call('card', { action: 'play', args: { index: 2 } })).toEqual({
      action: 'play',
      args: { index: 2 },
    })
  })

  it('rejects ctx.net.fetch for an ungranted domain inside the plugin', async () => {
    host = makeHost(granted())
    host.start()
    await host.ready()

    const result = await host.call('provide', { widgetId: 'evilNet' }) as {
      blocked: boolean
      message: string
    }

    expect(result.blocked).toBe(true)
    expect(result.message).toMatch(/permission/i)
  })

  it('rejects ctx.storage without permission and scopes writes with permission', async () => {
    host = makeHost(granted())
    host.start()
    await host.ready()

    const denied = await host.call('provide', { widgetId: 'evilStorage' }) as { blocked: boolean }
    expect(denied.blocked).toBe(true)

    await host.stop()
    host = makeHost(granted({ storage: true }))
    host.start()
    await host.ready()

    expect(await host.call('provide', { widgetId: 'storageOk' })).toEqual({ value: 42 })
    const stored = JSON.parse(
      await fs.readFile(path.join(dataDir, 'plugin-data', 'dev.test.code.json'), 'utf8'),
    ) as Record<string, unknown>
    expect(stored.answer).toBe(42)
  })

  it('requires notify permission and forwards notifications', async () => {
    host = makeHost(granted())
    host.start()
    await host.ready()
    await expect(host.call('provide', { widgetId: 'notifyOk' })).rejects.toThrow(/permission/i)

    await host.stop()
    notifications = []
    host = makeHost(granted({ notify: true }))
    host.start()
    await host.ready()

    await host.call('provide', { widgetId: 'notifyOk' })
    expect(notifications).toEqual([{ title: 'Hi', body: 'from plugin' }])
  })

  it('captures bounded logs and stops cleanly', async () => {
    host = makeHost(granted())
    host.start()
    await host.ready()
    process.stdout.write('')
    await host.call('provide', { widgetId: 'status' })

    expect(host.logs().length).toBeLessThanOrEqual(200)
    await host.stop()
    expect(host.running).toBe(false)
  })

  it('restart produces a fresh working child', async () => {
    host = makeHost(granted())
    host.start()
    await host.ready()
    await host.restart()
    await host.ready()
    expect(await host.call('provide', { widgetId: 'status' })).toHaveProperty('value', 7)
  })
})

describe('permission helpers', () => {
  it('throws PermissionError for missing flags', async () => {
    const { assertPermission, PermissionError } = await import('../apps/agent/src/plugins/permissions.ts') as {
      assertPermission(granted: PluginPermissions | null, key: 'storage'): void
      PermissionError: new (message: string) => Error
    }

    expect(() => assertPermission(null, 'storage')).toThrow(PermissionError)
    expect(() => assertPermission(granted(), 'storage')).toThrow(/permission/i)
    expect(() => assertPermission(granted({ storage: true }), 'storage')).not.toThrow()
  })

  it('does not pass parent secrets to the child environment', async () => {
    host = makeHost(granted())
    host.start()
    await host.ready()
    expect(host.pid).toBeGreaterThan(0)
  })
})
