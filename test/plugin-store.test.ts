import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import { PluginStore } from '../apps/agent/src/plugins/store.ts'
import type { GitHubFetch } from '../apps/agent/src/plugins/store.ts'

let dataDir: string
let fixtureDir: string
let store: PluginStore

const MANIFEST = {
  id: 'dev.test.hello',
  name: 'Hello Plugin',
  version: '1.0.0',
  main: null,
  permissions: { network: ['api.example.com'] },
  settings: [{ key: 'unit', type: 'string', label: 'Unit', default: 'c' }],
  widgets: [{ id: 'value', name: 'Value', render: 'stat', source: { http: { url: 'https://api.example.com/value' } } }],
  actions: [],
}

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-plugins-'))
  fixtureDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-fixture-'))
  await fs.writeFile(path.join(fixtureDir, 'deck.json'), JSON.stringify(MANIFEST), 'utf8')
  await fs.writeFile(path.join(fixtureDir, 'plugin.js'), 'module.exports = 1\n', 'utf8')
  store = new PluginStore(dataDir)
})

afterEach(async () => {
  await fs.rm(dataDir, { recursive: true, force: true })
  await fs.rm(fixtureDir, { recursive: true, force: true })
})

describe('PluginStore local install', () => {
  it('installs from a local folder with granted null and no implicit permissions', async () => {
    const installed = await store.installFromLocal(fixtureDir)

    expect(installed.id).toBe('dev.test.hello')
    expect(installed.granted).toBeNull()
    expect(installed.enabled).toBe(true)
    expect(installed.manifest.name).toBe('Hello Plugin')
    expect(installed.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(await fs.readFile(path.join(dataDir, 'plugins', 'dev.test.hello', 'deck.json'), 'utf8')).toContain('Hello Plugin')

    const persisted = JSON.parse(await fs.readFile(path.join(dataDir, 'plugins.json'), 'utf8')) as {
      plugins: Record<string, { granted: unknown }>
    }
    expect(persisted.plugins['dev.test.hello']?.granted).toBeNull()
  })

  it('rejects an invalid manifest and leaves no installed files', async () => {
    await fs.writeFile(path.join(fixtureDir, 'deck.json'), JSON.stringify({ ...MANIFEST, id: 'Bad ID' }), 'utf8')
    await expect(store.installFromLocal(fixtureDir)).rejects.toThrow(/id/i)
    expect(await store.list()).toEqual([])
  })

  it('replaces an existing install with the same id', async () => {
    await store.installFromLocal(fixtureDir)
    await fs.writeFile(path.join(fixtureDir, 'deck.json'), JSON.stringify({ ...MANIFEST, version: '1.0.1' }), 'utf8')
    const replaced = await store.installFromLocal(fixtureDir)

    expect(replaced.manifest.version).toBe('1.0.1')
    expect(await store.list()).toHaveLength(1)
  })
})

describe('PluginStore state management', () => {
  it('grants, toggles, configures, persists, and removes state', async () => {
    await store.installFromLocal(fixtureDir)

    const granted = await store.grantPermissions('dev.test.hello', {
      network: ['api.example.com'],
      shell: false,
    })
    expect(granted.granted?.network).toEqual(['api.example.com'])

    const disabled = await store.setEnabled('dev.test.hello', false)
    expect(disabled.enabled).toBe(false)

    const configured = await store.setSettings('dev.test.hello', { unit: 'f' })
    expect(configured.settings.unit).toBe('f')

    const reopened = new PluginStore(dataDir)
    const reloaded = await reopened.get('dev.test.hello')
    expect(reloaded?.granted?.network).toEqual(['api.example.com'])
    expect(reloaded?.enabled).toBe(false)
    expect(reloaded?.settings.unit).toBe('f')

    expect(await reopened.remove('dev.test.hello')).toBe(true)
    expect(await reopened.list()).toEqual([])
  })

  it('rejects malformed permission grants', async () => {
    await store.installFromLocal(fixtureDir)
    await expect(store.grantPermissions('dev.test.hello', { network: ['ftp://evil'] })).rejects.toThrow(/network/i)
    expect((await store.get('dev.test.hello'))?.granted).toBeNull()
  })

  it('returns null for missing plugins', async () => {
    expect(await store.get('dev.test.missing')).toBeNull()
    expect(await store.remove('dev.test.missing')).toBe(false)
  })
})

describe('PluginStore GitHub install', () => {
  it('installs from an owner/repo slug using an injected fetch function', async () => {
    const calls: string[] = []
    const fetchFn: GitHubFetch = async (url) => {
      calls.push(url)
      if (url.includes('/git/trees/')) {
        return {
          ok: true,
          json: async () => ({
            tree: [
              { path: 'deck.json', type: 'blob' },
              { path: 'plugin.js', type: 'blob' },
            ],
          }),
          text: async () => '',
        }
      }
      if (url.endsWith('/deck.json')) {
        return { ok: true, json: async () => ({}), text: async () => JSON.stringify({ ...MANIFEST, id: 'dev.test.remote' }) }
      }
      return { ok: true, json: async () => ({}), text: async () => 'console.log("remote")\n' }
    }

    const installed = await store.installFromGitHub('acme/deck-plugin', fetchFn)

    expect(installed.id).toBe('dev.test.remote')
    expect(calls.some((url) => url.includes('api.github.com'))).toBe(true)
    expect(calls.some((url) => url.includes('raw.githubusercontent.com'))).toBe(true)
    expect(await fs.readFile(path.join(dataDir, 'plugins', 'dev.test.remote', 'plugin.js'), 'utf8')).toContain('remote')
  })
})
