/**
 * Persistent configuration store.
 *
 * Layout data lives in `~/.deck/` (or `DECK_HOME`) and is always written via
 * a temp-file + rename so a crash cannot leave a truncated `layout.json`.
 * Every public store operation runs through a small in-process queue so
 * rapid edits cannot race each other.
 */

import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import { CONFIG_DIR_NAME, createDefaultLayout, validateLayout } from '@deck/shared'
import type { Layout } from '@deck/shared'

/** Maximum number of undo snapshots kept on disk. */
export const MAX_HISTORY = 20

/** Number of days a paired device token remains valid. */
export const DEVICE_TTL_DAYS = 90

export type HistoryEntry = {
  id: string
  createdAt: string
}

type Snapshot = {
  createdAt: string
  layout: Layout
}

/** Resolves the config directory, allowing isolated tests via `DECK_HOME`. */
export function getDataDir(): string {
  const override = process.env.DECK_HOME
  if (override !== undefined && override.length > 0) {
    return path.resolve(override)
  }
  return path.join(os.homedir(), CONFIG_DIR_NAME)
}

export function getSubDirs(dataDir: string): {
  history: string
  cache: string
  assets: string
} {
  return {
    history: path.join(dataDir, 'history'),
    cache: path.join(dataDir, 'cache'),
    assets: path.join(dataDir, 'assets'),
  }
}

/** Writes JSON to a temp file in the same directory, then atomically renames. */
export async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true })

  const tempPath = `${filePath}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(tempPath, JSON.stringify(data, null, 2), 'utf8')
    await fs.rename(tempPath, filePath)
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => undefined)
    throw error
  }
}

export class ConfigStore {
  readonly dataDir: string
  readonly historyDir: string

  private queue: Promise<unknown> = Promise.resolve()
  private sequence = 0

  constructor(dataDir: string = getDataDir()) {
    this.dataDir = path.resolve(dataDir)
    this.historyDir = getSubDirs(this.dataDir).history
  }

  private get layoutPath(): string {
    return path.join(this.dataDir, 'layout.json')
  }

  /** Serializes mutations so concurrent callers observe a consistent order. */
  private run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation)
    this.queue = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  private async ensureDirs(): Promise<void> {
    const dirs = getSubDirs(this.dataDir)
    await Promise.all(
      Object.values(dirs).map((dir) => fs.mkdir(dir, { recursive: true })),
    )
  }

  private async readCurrentLayout(): Promise<Layout | null> {
    try {
      const raw = await fs.readFile(this.layoutPath, 'utf8')
      return validateLayout(JSON.parse(raw) as unknown)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }

  private async readSnapshotNames(): Promise<string[]> {
    let names: string[]
    try {
      names = await fs.readdir(this.historyDir)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    return names.filter((name) => name.endsWith('.json')).sort()
  }

  private async snapshot(layout: Layout): Promise<void> {
    this.sequence += 1
    const createdAt = new Date().toISOString()
    const stamp = createdAt.replaceAll(':', '-')
    const id = `${stamp}-${this.sequence}`
    await writeJsonAtomic(path.join(this.historyDir, `${id}.json`), { createdAt, layout } satisfies Snapshot)

    const names = await this.readSnapshotNames()
    const excess = names.length - MAX_HISTORY
    if (excess > 0) {
      for (const name of names.slice(0, excess)) {
        await fs.rm(path.join(this.historyDir, name), { force: true })
      }
    }
  }

  /** Loads the saved layout, creating the default one on first run. */
  async loadLayout(): Promise<Layout> {
    return this.run(async () => {
      await this.ensureDirs()

      const existing = await this.readCurrentLayout()
      if (existing !== null) return existing

      const layout = createDefaultLayout()
      await writeJsonAtomic(this.layoutPath, layout)
      return layout
    })
  }

  /** Validates and saves a layout, snapshotting the previous one first. */
  async saveLayout(next: unknown): Promise<Layout> {
    return this.run(async () => {
      const layout = validateLayout(next)
      await this.ensureDirs()

      const previous = await this.readCurrentLayout()
      if (previous !== null) await this.snapshot(previous)

      await writeJsonAtomic(this.layoutPath, layout)
      return layout
    })
  }

  /** Restores the newest snapshot, or returns `null` when history is empty. */
  async undoLayout(): Promise<{ layout: Layout; remainingUndoCount: number } | null> {
    return this.run(async () => {
      await this.ensureDirs()

      const names = await this.readSnapshotNames()
      const newest = names.at(-1)
      if (newest === undefined) return null

      const snapshot = JSON.parse(
        await fs.readFile(path.join(this.historyDir, newest), 'utf8'),
      ) as Snapshot
      const layout = validateLayout(snapshot.layout)

      await writeJsonAtomic(this.layoutPath, layout)
      await fs.rm(path.join(this.historyDir, newest), { force: true })

      return { layout, remainingUndoCount: names.length - 1 }
    })
  }

  /** Lists undo snapshots newest first. */
  async listHistory(): Promise<HistoryEntry[]> {
    await this.ensureDirs()
    const entries: HistoryEntry[] = []

    for (const name of (await this.readSnapshotNames()).reverse()) {
      const snapshot = JSON.parse(
        await fs.readFile(path.join(this.historyDir, name), 'utf8'),
      ) as Snapshot
      entries.push({ id: name.replace(/\.json$/, ''), createdAt: snapshot.createdAt })
    }

    return entries
  }
}
