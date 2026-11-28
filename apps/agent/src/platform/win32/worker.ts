/**
 * Persistent PowerShell NDJSON worker manager.
 *
 * One child process is kept alive for the lifetime of the agent. Requests are
 * correlated by an incrementing `id`, responses may arrive out of order, and
 * a crashed helper is automatically respawned so a stalled WinRT call can
 * never block keyboard input.
 */

import { spawn } from 'node:child_process'
import type { ChildProcess, SpawnOptions } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

export type WorkerResponse<T = unknown> = {
  id: number
  ok: boolean
  data?: T
  error?: string
}

type PendingCall = {
  id: number
  line: string
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

export type SpawnProcess = (
  command: string,
  args: string[],
  options: SpawnOptions,
) => ChildProcess

export type PersistentWorkerOptions = {
  command: string
  args: string[]
  cwd?: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
  respawnDelayMs?: number
  spawnProcess?: SpawnProcess
  onError?: (error: Error) => void
}

export type PersistentWorker = {
  call<T = unknown>(op: string, payload?: Record<string, unknown>): Promise<T>
  dispose(): Promise<void>
  readonly pid: number | undefined
}

export function createPersistentWorker(options: PersistentWorkerOptions): PersistentWorker {
  const timeoutMs = options.timeoutMs ?? 5_000
  const respawnDelayMs = options.respawnDelayMs ?? 150

  let child: ChildProcess | null = null
  let disposed = false
  let nextId = 0
  let respawnTimer: NodeJS.Timeout | null = null
  const pending = new Map<number, PendingCall>()
  const queued: PendingCall[] = []

  function writeCall(call: PendingCall): void {
    const active = child
    if (active === null || active.stdin === null || active.stdin.destroyed) {
      queued.push(call)
      return
    }
    active.stdin.write(call.line, (error) => {
      if (error === undefined || error === null) return
      pending.delete(call.id)
      clearTimeout(call.timer)
      call.reject(error)
    })
  }

  function failPending(error: Error): void {
    for (const [id, call] of pending) {
      pending.delete(id)
      clearTimeout(call.timer)
      call.reject(error)
    }
    queued.length = 0
  }

  function handleLine(line: string): void {
    let response: WorkerResponse
    try {
      response = JSON.parse(line) as WorkerResponse
    } catch {
      return
    }
    if (response === null || typeof response.id !== 'number') return

    const call = pending.get(response.id)
    if (call === undefined) return

    pending.delete(response.id)
    clearTimeout(call.timer)
    if (response.ok === true) call.resolve(response.data)
    else call.reject(new Error(response.error ?? `Worker request ${response.id} failed`))
  }

  function spawnChild(): void {
    const spawnOptions: SpawnOptions = {
      cwd: options.cwd,
      env: options.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    }

    const spawned = (options.spawnProcess ?? spawn)(options.command, options.args, spawnOptions)
    child = spawned

    spawned.once('error', (error: Error) => {
      options.onError?.(error)
      failPending(new Error(`worker error: ${error.message}`))
    })

    spawned.once('exit', () => {
      if (child === spawned) child = null
      failPending(new Error('worker exited unexpectedly'))

      if (!disposed && respawnTimer === null) {
        respawnTimer = setTimeout(() => {
          respawnTimer = null
          if (!disposed) spawnChild()
        }, respawnDelayMs)
      }
    })

    if (spawned.stdout !== null) {
      const reader = createInterface({ input: spawned.stdout })
      reader.on('line', handleLine)
    }
    // Drain stderr so a chatty helper cannot fill the pipe and stall.
    spawned.stderr?.on('data', () => undefined)

    while (queued.length > 0) {
      const queuedCall = queued.shift()
      if (queuedCall !== undefined) writeCall(queuedCall)
    }
  }

  spawnChild()

  function call<T>(op: string, payload: Record<string, unknown> = {}): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (disposed) {
        reject(new Error('worker disposed'))
        return
      }

      const id = (nextId += 1)
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`worker request ${id} timed out after ${timeoutMs}ms`))
      }, timeoutMs)

      const entry: PendingCall = {
        id,
        line: `${JSON.stringify({ ...payload, id, op })}\n`,
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      }

      pending.set(id, entry)
      writeCall(entry)
    })
  }

  async function dispose(): Promise<void> {
    if (disposed) return
    disposed = true

    if (respawnTimer !== null) {
      clearTimeout(respawnTimer)
      respawnTimer = null
    }

    failPending(new Error('worker disposed'))

    const current = child
    child = null
    if (current === null) return

    const exited = new Promise<void>((resolve) => {
      current.once('exit', () => resolve())
    })
    const timeout = new Promise<void>((resolve) => {
      setTimeout(resolve, 1000).unref()
    })

    if (!current.killed) current.kill()
    await Promise.race([exited, timeout])
  }

  return {
    call,
    dispose,
    get pid(): number | undefined {
      return child?.pid
    },
  }
}

const INPUT_HELPER = fileURLToPath(new URL('./input-helper.ps1', import.meta.url))

/** Long-lived input/audio helper used for latency-sensitive Win32 calls. */
export function createInputWorker(options: Partial<PersistentWorkerOptions> = {}): PersistentWorker {
  return createPersistentWorker({
    command: 'powershell.exe',
    args: [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      INPUT_HELPER,
    ],
    timeoutMs: 5_000,
    ...options,
  })
}
