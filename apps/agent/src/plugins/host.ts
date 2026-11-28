/**
 * Isolated host for one code plugin.
 *
 * One child process per plugin, NDJSON stdio RPC, permission-checked SDK
 * calls, scoped storage and a bounded log ring buffer. The child never sees
 * the agent's environment or config files.
 */

import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

import { writeJsonAtomic } from '../config.ts'
import type { PluginPermissions } from './manifest.ts'
import { PermissionError, assertPermission, hostAllowed } from './permissions.ts'

const HOST_RUNNER = fileURLToPath(new URL('./host-runner.ts', import.meta.url))
const LOG_LIMIT = 200

export type PluginHostOptions = {
  pluginId: string
  pluginDir: string
  main: string
  dataDir: string
  granted: PluginPermissions | null
  onNotification?(title: string, body?: string, level?: string): void
  fetchFn?: (url: string, init?: Record<string, unknown>) => Promise<{ ok: boolean }>
  timeoutMs?: number
}

type PendingCall = {
  resolve(value: unknown): void
  reject(error: Error): void
  timer: NodeJS.Timeout
}

export class PluginHost {
  private child: ChildProcess | null = null
  private readonly pending = new Map<number, PendingCall>()
  private readonly logsBuffer: string[] = []
  private nextId = 0
  private nextRequestId = 0
  private stopped = false
  private readyWaiters: Array<{ resolve(): void; reject(error: Error): void }> = []
  private isReady = false

  private readonly options: PluginHostOptions

  constructor(options: PluginHostOptions) {
    this.options = options
  }

  get running(): boolean {
    return this.child !== null && !this.stopped
  }

  get pid(): number {
    return this.child?.pid ?? 0
  }

  logs(): string[] {
    return [...this.logsBuffer]
  }

  start(): void {
    if (this.child !== null || this.stopped) return
    this.isReady = false

    const mainPath = path.resolve(this.options.pluginDir, this.options.main)
    const child = spawn(process.execPath, [HOST_RUNNER, mainPath], {
      cwd: this.options.pluginDir,
      env: {
        PATH: process.env.PATH ?? process.env.Path ?? '',
        DECK_PLUGIN_ID: this.options.pluginId,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.child = child

    const reader = createInterface({ input: child.stdout ?? process.stdout })
    reader.on('line', (line) => {
      void this.handleLine(line)
    })
    child.stderr?.on('data', (chunk) => this.log(String(chunk)))
    child.once('exit', () => this.handleExit())
    child.once('error', (error) => this.handleExit(error))
  }

  async ready(): Promise<void> {
    if (this.isReady) return
    if (this.child === null) throw new Error('plugin host is not running')

    return new Promise<void>((resolve, reject) => {
      this.readyWaiters.push({ resolve, reject })
      const timer = setTimeout(() => {
        reject(new Error('plugin ready timeout'))
      }, this.options.timeoutMs ?? 10_000)
      timer.unref()
    })
  }

  async call(method: 'provide' | 'action' | 'card', params: Record<string, unknown> = {}): Promise<unknown> {
    const child = this.child
    if (child === null || child.stdin === null) throw new Error('plugin host is not running')

    const id = (this.nextRequestId += 1)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`plugin call ${method} timed out`))
      }, this.options.timeoutMs ?? 10_000)

      this.pending.set(id, { resolve, reject, timer })
      child.stdin?.write(`${JSON.stringify({ type: 'request', id, method, params })}\n`, (error) => {
        if (error === undefined || error === null) return
        this.pending.delete(id)
        clearTimeout(timer)
        reject(error)
      })
    })
  }

  async stop(): Promise<void> {
    if (this.stopped) return
    this.stopped = true

    for (const [id, call] of this.pending) {
      this.pending.delete(id)
      clearTimeout(call.timer)
      call.reject(new Error('Plugin stopped'))
    }
    this.failReady(new Error('Plugin stopped'))

    const child = this.child
    this.child = null
    if (child === null) return

    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 1000).unref())
    if (!child.killed) child.kill()
    await Promise.race([exited, timeout])
  }

  async restart(): Promise<void> {
    await this.stop()
    this.stopped = false
    this.start()
  }

  private log(line: string): void {
    this.logsBuffer.push(line.slice(0, 500))
    if (this.logsBuffer.length > LOG_LIMIT) this.logsBuffer.splice(0, this.logsBuffer.length - LOG_LIMIT)
  }

  private parse(line: string): Record<string, unknown> | null {
    try {
      const value: unknown = JSON.parse(line)
      return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null
    } catch {
      this.log(line)
      return null
    }
  }

  private async handleLine(line: string): Promise<void> {
    const message = this.parse(line)
    if (message === null) return

    if (message.type === 'log') {
      this.log(typeof message.line === 'string' ? message.line : '')
      return
    }

    if (message.type === 'ready') {
      this.isReady = true
      const waiters = this.readyWaiters.splice(0)
      for (const waiter of waiters) waiter.resolve()
      return
    }

    if (message.type === 'response') {
      const id = message.id
      if (typeof id !== 'number') return
      const call = this.pending.get(id)
      if (call === undefined) return
      this.pending.delete(id)
      clearTimeout(call.timer)
      if (message.ok === true) call.resolve(message.data)
      else call.reject(new Error(typeof message.error === 'string' ? message.error : 'plugin call failed'))
      return
    }

    if (message.type === 'sdk') {
      const id = message.id
      if (typeof id !== 'number') return
      const method = String(message.method ?? '')
      const params = (message.params ?? {}) as Record<string, unknown>
      let data: unknown = null

      try {
        data = await this.handleSdk(method, params)
        this.write(`{"type":"sdk-response","id":${id},"ok":true,"data":${JSON.stringify(data ?? null)}}\n`)
      } catch (error) {
        const reason = error instanceof PermissionError ? error.message : 'SDK call failed'
        this.write(`{"type":"sdk-response","id":${id},"ok":false,"error":${JSON.stringify(reason)}}\n`)
      }
    }
  }

  private async handleSdk(method: string, params: Record<string, unknown>): Promise<unknown> {
    const granted = this.options.granted

    if (method === 'net.fetch') {
      const url = String(params.url ?? '')
      if (!hostAllowed(url, granted?.network ?? [])) {
        throw new PermissionError('Network permission denied')
      }
      const fetchFn = this.options.fetchFn ?? (async (target: string) => ({ ok: (await fetch(target)).ok }))
      return fetchFn(url, params.init as Record<string, unknown> | undefined)
    }

    if (method === 'storage.get' || method === 'storage.set') {
      assertPermission(granted, 'storage')
      const file = path.join(this.options.dataDir, 'plugin-data', `${this.options.pluginId}.json`)
      await fs.mkdir(path.dirname(file), { recursive: true })

      let data: Record<string, unknown> = {}
      try {
        data = JSON.parse(await fs.readFile(file, 'utf8')) as Record<string, unknown>
      } catch {
        data = {}
      }

      const key = String(params.key ?? '')
      if (method === 'storage.get') return data[key] ?? null

      data[key] = params.value
      await writeJsonAtomic(file, data)
      return null
    }

    if (method === 'notify') {
      assertPermission(granted, 'notify')
      this.options.onNotification?.(
        String(params.title ?? ''),
        params.body === undefined ? undefined : String(params.body),
        params.level === undefined ? undefined : String(params.level),
      )
      return null
    }

    throw new Error('Unknown SDK method')
  }

  private write(line: string): void {
    const stdin = this.child?.stdin
    if (stdin !== undefined && stdin !== null && !stdin.destroyed) {
      stdin.write(line)
    }
  }

  private handleExit(error?: Error): void {
    if (error !== undefined) this.log(error.message)
    else this.log('Plugin stopped')

    for (const [id, call] of this.pending) {
      this.pending.delete(id)
      clearTimeout(call.timer)
      call.reject(new Error('Plugin stopped'))
    }
    this.failReady(new Error('Plugin stopped'))
    this.child = null
  }

  private failReady(error: Error): void {
    const waiters = this.readyWaiters.splice(0)
    for (const waiter of waiters) waiter.reject(error)
  }
}
