/**
 * Plugin installation and persisted state.
 *
 * Installing a plugin never grants permissions: `granted` starts as `null`
 * and the no-code/code runtimes refuse to do anything until the user
 * explicitly grants permissions in the management UI.
 */

import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'

import { writeJsonAtomic } from '../config.ts'
import { parseManifest, validatePermissions } from './manifest.ts'
import type { PluginManifest, PluginPermissions } from './manifest.ts'
import type { PluginSettingsValue } from '@deck/shared'

export type PluginSource = {
  kind: 'local' | 'github'
  detail: string
}

export type PluginState = {
  id: string
  manifest: PluginManifest
  source: PluginSource
  sha256: string
  installedAt: string
  enabled: boolean
  granted: PluginPermissions | null
  settings: Record<string, PluginSettingsValue>
}

type PersistedFile = {
  version: 1
  plugins: Record<string, PluginState>
}

export type GitHubFetch = (url: string) => Promise<{
  ok: boolean
  json(): Promise<unknown>
  text(): Promise<string>
}>

const EXCLUDED_SEGMENTS = new Set(['.git', 'node_modules', '.vscode', '__pycache__'])
const MAX_FILES = 200
const MAX_FILE_BYTES = 1_000_000

async function listFiles(root: string): Promise<string[]> {
  const found: string[] = []

  async function walk(dir: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (EXCLUDED_SEGMENTS.has(entry.name)) continue
        await walk(path.join(dir, entry.name))
      } else if (entry.isFile()) {
        found.push(path.relative(root, path.join(dir, entry.name)).split(path.sep).join('/'))
      }
    }
  }

  await walk(root)
  return found.sort()
}

async function hashFiles(root: string, files: string[]): Promise<string> {
  const hash = createHash('sha256')
  for (const relative of files) {
    hash.update(relative)
    hash.update(await fs.readFile(path.join(root, relative)))
  }
  return hash.digest('hex')
}

function readManifestString(files: Record<string, string>): string {
  const raw = files['deck.json'] ?? files['nookdeck.json']
  if (raw === undefined) throw new Error('plugin manifest deck.json or nookdeck.json is missing')
  return raw.replace(/^\uFEFF/, '')
}

function parseSlugOrUrl(input: string): { owner: string; repo: string; branch: string; subpath: string } {
  const value = input.trim()
  const slug = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(value)
  if (slug !== null) {
    return { owner: slug[1] as string, repo: slug[2] as string, branch: 'main', subpath: '' }
  }

  const url = new URL(value)
  if (url.hostname.toLowerCase() !== 'github.com') throw new Error('only github.com URLs are supported')
  const parts = url.pathname.split('/').filter((part) => part.length > 0)
  const owner = parts[0]
  const repo = parts[1]
  if (owner === undefined || repo === undefined) throw new Error('GitHub URL must include owner and repo')

  let branch = 'main'
  let subpath = ''
  if (parts[2] === 'tree' && parts[3] !== undefined) {
    branch = parts[3]
    subpath = parts.slice(4).join('/')
  }
  return { owner, repo, branch, subpath }
}

export class PluginStore {
  private readonly dataDir: string
  private readonly statePath: string
  private readonly pluginsDir: string
  private state: PersistedFile = { version: 1, plugins: {} }

  constructor(dataDir: string) {
    this.dataDir = dataDir
    this.statePath = path.join(dataDir, 'plugins.json')
    this.pluginsDir = path.join(dataDir, 'plugins')
  }

  async load(): Promise<void> {
    try {
      const parsed: unknown = JSON.parse(await fs.readFile(this.statePath, 'utf8'))
      if (typeof parsed !== 'object' || parsed === null) throw new Error('plugins.json must be an object')
      const file = parsed as PersistedFile
      if (file.version !== 1 || typeof file.plugins !== 'object' || file.plugins === null) {
        throw new Error('unsupported plugins.json version')
      }
      this.state = { version: 1, plugins: file.plugins }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
  }

  async list(): Promise<PluginState[]> {
    await this.load()
    return Object.values(this.state.plugins)
  }

  async get(id: string): Promise<PluginState | null> {
    await this.load()
    return this.state.plugins[id] ?? null
  }

  pluginDir(id: string): string {
    return path.join(this.pluginsDir, id)
  }

  private async persist(): Promise<void> {
    await writeJsonAtomic(this.statePath, this.state)
  }

  private async commit(
    id: string,
    manifest: PluginManifest,
    files: Record<string, string>,
    source: PluginSource,
    previous?: PluginState,
  ): Promise<PluginState> {
    const targetDir = this.pluginDir(id)
    await fs.mkdir(targetDir, { recursive: true })
    await fs.rm(targetDir, { recursive: true, force: true })
    await fs.mkdir(targetDir, { recursive: true })

    for (const [relative, content] of Object.entries(files)) {
      const normalized = relative.split(path.sep).join('/')
      if (normalized.startsWith('/') || normalized.split('/').includes('..')) {
        throw new Error(`unsafe plugin file path: ${relative}`)
      }
      const destination = path.join(targetDir, normalized)
      await fs.mkdir(path.dirname(destination), { recursive: true })
      await fs.writeFile(destination, content, 'utf8')
    }

    const hash = createHash('sha256')
    for (const relative of Object.keys(files).sort()) {
      hash.update(relative)
      hash.update(files[relative] ?? '')
    }

    const state: PluginState = {
      id,
      manifest,
      source,
      sha256: hash.digest('hex'),
      installedAt: previous?.installedAt ?? new Date().toISOString(),
      enabled: previous?.enabled ?? true,
      granted: previous?.granted ?? null,
      settings: previous?.settings ?? {},
    }

    await this.load()
    this.state.plugins[id] = state
    await this.persist()
    return state
  }

  async installFromLocal(dirPath: string): Promise<PluginState> {
    const resolved = path.resolve(dirPath)
    const relativeFiles = await listFiles(resolved)
    if (relativeFiles.length === 0 || relativeFiles.length > MAX_FILES) {
      throw new Error('plugin directory is empty or has too many files')
    }

    const files: Record<string, string> = {}
    for (const relative of relativeFiles) {
      files[relative] = await fs.readFile(path.join(resolved, relative), 'utf8')
    }
    const manifest = parseManifest(JSON.parse(readManifestString(files)) as unknown)

    await fs.mkdir(this.pluginsDir, { recursive: true })
    return this.commit(
      manifest.id,
      manifest,
      files,
      { kind: 'local', detail: resolved },
      (await this.get(manifest.id)) ?? undefined,
    )
  }

  async installFromGitHub(urlOrSlug: string, fetchFn: GitHubFetch): Promise<PluginState> {
    const { owner, repo, branch, subpath } = parseSlugOrUrl(urlOrSlug)
    const treeUrl = `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`
    const treeResponse = await fetchFn(treeUrl)
    if (!treeResponse.ok) throw new Error('GitHub tree request failed')

    const tree = await treeResponse.json() as { tree?: Array<{ path?: string; type?: string }> }
    const blobs = (tree.tree ?? [])
      .filter((entry) => entry.type === 'blob' && typeof entry.path === 'string')
      .map((entry) => entry.path as string)
      .filter((entry) => subpath.length === 0 || entry.startsWith(`${subpath}/`))
      .filter((entry) => !entry.split('/').some((segment) => EXCLUDED_SEGMENTS.has(segment)))
      .slice(0, MAX_FILES)

    const files: Record<string, string> = {}
    for (const entry of blobs) {
      const relative = subpath.length === 0 ? entry : entry.slice(subpath.length + 1)
      const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${entry}`
      const response = await fetchFn(rawUrl)
      if (!response.ok) throw new Error('GitHub file request failed')
      const text = await response.text()
      if (Buffer.byteLength(text, 'utf8') > MAX_FILE_BYTES) throw new Error('plugin file is too large')
      files[relative] = text
    }

    const manifest = parseManifest(JSON.parse(readManifestString(files)) as unknown)
    return this.commit(
      manifest.id,
      manifest,
      files,
      { kind: 'github', detail: `${owner}/${repo}@${branch}${subpath.length > 0 ? `/${subpath}` : ''}` },
      (await this.get(manifest.id)) ?? undefined,
    )
  }

  async grantPermissions(id: string, permissions: unknown): Promise<PluginState> {
    const state = await this.require(id)
    const granted = validatePermissions(permissions)
    state.granted = granted
    await this.persist()
    return state
  }

  async setEnabled(id: string, enabled: boolean): Promise<PluginState> {
    const state = await this.require(id)
    state.enabled = enabled === true
    await this.persist()
    return state
  }

  async setSettings(id: string, settings: unknown): Promise<PluginState> {
    const state = await this.require(id)
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
      throw new Error('settings must be an object')
    }
    const next: Record<string, PluginSettingsValue> = {}
    for (const [key, value] of Object.entries(settings)) {
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        next[key] = value
      }
    }
    state.settings = next
    await this.persist()
    return state
  }

  async remove(id: string): Promise<boolean> {
    await this.load()
    if (this.state.plugins[id] === undefined) return false
    delete this.state.plugins[id]
    await this.persist()
    await fs.rm(this.pluginDir(id), { recursive: true, force: true })
    return true
  }

  private async require(id: string): Promise<PluginState> {
    const state = this.state.plugins[id]
    if (state === undefined) throw new Error(`plugin not installed: ${id}`)
    return state
  }
}
