import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import { ConfigStore, getDataDir, MAX_HISTORY, writeJsonAtomic } from '../apps/agent/src/config.ts'
import { createDefaultLayout } from '@deck/shared'
import type { Layout } from '@deck/shared'

let dataDir: string
let store: ConfigStore

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-config-'))
  store = new ConfigStore(dataDir)
})

afterEach(async () => {
  await fs.rm(dataDir, { recursive: true, force: true })
})

async function readLayout(): Promise<Layout> {
  return JSON.parse(await fs.readFile(path.join(dataDir, 'layout.json'), 'utf8')) as Layout
}

async function historyFiles(): Promise<string[]> {
  return (await fs.readdir(path.join(dataDir, 'history'))).filter((name) => name.endsWith('.json')).sort()
}

describe('data directory', () => {
  it('honors DECK_HOME and falls back to ~/.deck', () => {
    const previous = process.env.DECK_HOME
    try {
      process.env.DECK_HOME = dataDir
      expect(getDataDir()).toBe(path.resolve(dataDir))

      delete process.env.DECK_HOME
      expect(getDataDir()).toBe(path.join(os.homedir(), '.deck'))
    } finally {
      if (previous === undefined) delete process.env.DECK_HOME
      else process.env.DECK_HOME = previous
    }
  })

  it('creates the documented subdirectories inside dataDir', async () => {
    await store.loadLayout()
    expect((await fs.stat(path.join(dataDir, 'history'))).isDirectory()).toBe(true)
    expect((await fs.stat(path.join(dataDir, 'cache'))).isDirectory()).toBe(true)
    expect((await fs.stat(path.join(dataDir, 'assets'))).isDirectory()).toBe(true)
  })
})

describe('writeJsonAtomic', () => {
  it('writes valid JSON and leaves no temp files behind', async () => {
    const file = path.join(dataDir, 'nested', 'value.json')
    await writeJsonAtomic(file, { a: 1 })

    expect(JSON.parse(await fs.readFile(file, 'utf8'))).toEqual({ a: 1 })
    expect((await fs.readdir(path.dirname(file))).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })
})

describe('ConfigStore.loadLayout', () => {
  it('creates and persists the default layout on first load', async () => {
    const layout = await store.loadLayout()

    expect(layout.pages).toHaveLength(2)
    expect(await readLayout()).toEqual(layout)
  })

  it('loads a previously saved layout', async () => {
    const first = await store.loadLayout()
    await store.saveLayout({ ...first, pages: [first.pages[0]] })

    const second = await store.loadLayout()
    expect(second.pages).toHaveLength(1)
  })
})

describe('ConfigStore.saveLayout', () => {
  it('validates the layout, snapshots the previous one, and writes the new one', async () => {
    const first = await store.loadLayout()
    expect(await historyFiles()).toHaveLength(0)

    const changed: Layout = { ...first, pages: [first.pages[0] as Layout['pages'][number]] }
    const saved = await store.saveLayout(changed)

    expect(saved.pages).toHaveLength(1)
    expect((await readLayout()).pages).toHaveLength(1)
    expect(await historyFiles()).toHaveLength(1)
  })

  it('rejects invalid input without touching layout.json or history', async () => {
    await store.loadLayout()

    await expect(store.saveLayout({ version: 99, pages: [] })).rejects.toThrow(/version/i)

    expect((await readLayout()).pages).toHaveLength(2)
    expect(await historyFiles()).toHaveLength(0)
  })

  it('caps history at 20 snapshots', async () => {
    let layout = await store.loadLayout()

    for (let i = 0; i < 25; i += 1) {
      layout = { ...layout, theme: { ...layout.theme, gap: i + 1 } }
      await store.saveLayout(layout)
    }

    expect(await historyFiles()).toHaveLength(MAX_HISTORY)
  })

  it('serializes concurrent saves without corrupting JSON or losing snapshots', async () => {
    const layout = await store.loadLayout()

    const writes = Array.from({ length: 10 }, (_, i) =>
      store.saveLayout({ ...layout, theme: { ...layout.theme, gap: i + 1 } }),
    )
    await Promise.all(writes)

    expect((await readLayout()).theme.gap).toBe(10)
    expect(await historyFiles()).toHaveLength(10)

    for (const name of await historyFiles()) {
      const raw = JSON.parse(await fs.readFile(path.join(dataDir, 'history', name), 'utf8')) as {
        createdAt: string
        layout: Layout
      }
      expect(raw.layout.version).toBe(1)
      expect(Number.isNaN(Date.parse(raw.createdAt))).toBe(false)
    }
  })
})

describe('ConfigStore.undoLayout', () => {
  it('restores the previous layout and decrements history', async () => {
    const first = await store.loadLayout()
    await store.saveLayout({ ...first, pages: [first.pages[0] as Layout['pages'][number]] })

    const result = await store.undoLayout()

    expect(result).not.toBeNull()
    expect(result?.layout.pages).toHaveLength(2)
    expect(result?.remainingUndoCount).toBe(0)
    expect((await readLayout()).pages).toHaveLength(2)
    expect(await historyFiles()).toHaveLength(0)
  })

  it('returns null when there is nothing to undo', async () => {
    await store.loadLayout()
    expect(await store.undoLayout()).toBeNull()
  })

  it('undoes multiple times in newest-first order', async () => {
    const first = await store.loadLayout()
    await store.saveLayout({ ...first, theme: { ...first.theme, gap: 1 } })
    await store.saveLayout({ ...first, theme: { ...first.theme, gap: 2 } })

    expect((await readLayout()).theme.gap).toBe(2)

    const firstUndo = await store.undoLayout()
    expect(firstUndo?.layout.theme.gap).toBe(1)
    expect(firstUndo?.remainingUndoCount).toBe(1)

    const secondUndo = await store.undoLayout()
    expect(secondUndo?.layout.theme.gap).toBe(first.theme.gap)
    expect(secondUndo?.remainingUndoCount).toBe(0)
  })
})

describe('ConfigStore.listHistory', () => {
  it('reports snapshot metadata newest first without exposing layout bodies', async () => {
    const layout = await store.loadLayout()
    await store.saveLayout({ ...layout, theme: { ...layout.theme, gap: 1 } })
    await store.saveLayout({ ...layout, theme: { ...layout.theme, gap: 2 } })

    const history = await store.listHistory()

    expect(history).toHaveLength(2)
    expect(history[0]?.id).toBeDefined()
    expect(Number.isNaN(Date.parse(history[0]?.createdAt ?? ''))).toBe(false)
    expect(Object.keys(history[0] ?? {}).sort()).toEqual(['createdAt', 'id'])
  })
})
