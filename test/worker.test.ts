import { describe, expect, it, vi } from 'vitest'

import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { ChildProcess, SpawnOptions } from 'node:child_process'

import { createPersistentWorker } from '../apps/agent/src/platform/win32/worker.ts'

class FakeChild extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  pid = 4242
  kill = vi.fn(() => {
    this.emit('exit', 1, null)
    return true
  })

  replies(line: string): void {
    this.stdout.write(`${line}\n`)
  }
}

function asChild(child: FakeChild): ChildProcess {
  return child as unknown as ChildProcess
}

function captureRequests(child: FakeChild): Array<Record<string, unknown>> {
  const requests: Array<Record<string, unknown>> = []
  child.stdin.on('data', (chunk) => {
    for (const line of String(chunk).split('\n')) {
      if (line.length === 0) continue
      requests.push(JSON.parse(line) as Record<string, unknown>)
    }
  })
  return requests
}

function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

describe('persistent NDJSON worker', () => {
  it('frames requests with monotonic ids and correlates out-of-order responses', async () => {
    const child = new FakeChild()
    const requests = captureRequests(child)
    const worker = createPersistentWorker({
      command: 'node',
      args: [],
      timeoutMs: 500,
      respawnDelayMs: 0,
      spawnProcess: () => asChild(child),
    })

    const volume = worker.call('volume.get')
    const apps = worker.call('apps.list')
    await settle()

    expect(requests).toEqual([
      { id: 1, op: 'volume.get' },
      { id: 2, op: 'apps.list' },
    ])

    child.replies(JSON.stringify({ id: 2, ok: true, data: ['notepad'] }))
    child.replies(JSON.stringify({ id: 1, ok: true, data: { level: 50, muted: false } }))

    expect(await volume).toEqual({ level: 50, muted: false })
    expect(await apps).toEqual(['notepad'])
    await worker.dispose()
  })

  it('sends extra payload fields with the request', async () => {
    const child = new FakeChild()
    const requests = captureRequests(child)
    const worker = createPersistentWorker({
      command: 'node',
      args: [],
      spawnProcess: () => asChild(child),
    })

    const promise = worker.call('type', { text: 'héllo 🎵' })
    await settle()

    expect(requests[0]).toEqual({ id: 1, op: 'type', text: 'héllo 🎵' })
    expect(JSON.stringify(requests[0])).toContain('héllo 🎵')

    child.replies(JSON.stringify({ id: 1, ok: true, data: null }))
    await promise
    await worker.dispose()
  })

  it('rejects a request that exceeds its timeout', async () => {
    const child = new FakeChild()
    const worker = createPersistentWorker({
      command: 'node',
      args: [],
      timeoutMs: 25,
      spawnProcess: () => asChild(child),
    })

    await expect(worker.call('volume.get')).rejects.toThrow(/timed out/i)
    await worker.dispose()
  })

  it('rejects error responses from the helper', async () => {
    const child = new FakeChild()
    const worker = createPersistentWorker({
      command: 'node',
      args: [],
      spawnProcess: () => asChild(child),
    })

    const promise = worker.call('lock')
    await settle()
    child.replies(JSON.stringify({ id: 1, ok: false, error: 'Access denied' }))

    await expect(promise).rejects.toThrow(/access denied/i)
    await worker.dispose()
  })

  it('rejects pending calls on crash and respawns for future calls', async () => {
    const first = new FakeChild()
    const second = new FakeChild()
    const children = [first, second]
    const worker = createPersistentWorker({
      command: 'node',
      args: [],
      respawnDelayMs: 0,
      spawnProcess: () => asChild(children.shift() ?? new FakeChild()),
    })

    const failed = worker.call('volume.get')
    await settle()
    first.emit('exit', 1, null)
    await expect(failed).rejects.toThrow(/exited/i)

    const next = worker.call('volume.get')
    await settle()
    second.replies(JSON.stringify({ id: 2, ok: true, data: { level: 20, muted: false } }))
    expect(await next).toEqual({ level: 20, muted: false })

    await worker.dispose()
  })

  it('ignores responses with unknown ids', async () => {
    const child = new FakeChild()
    const worker = createPersistentWorker({
      command: 'node',
      args: [],
      spawnProcess: () => asChild(child),
    })

    child.replies(JSON.stringify({ id: 999, ok: true, data: 'stray' }))
    const promise = worker.call('idle')
    await settle()
    child.replies(JSON.stringify({ id: 1, ok: true, data: 12.5 }))

    expect(await promise).toBe(12.5)
    await worker.dispose()
  })

  it('kills the child and rejects in-flight calls on dispose', async () => {
    const child = new FakeChild()
    const worker = createPersistentWorker({
      command: 'node',
      args: [],
      spawnProcess: () => asChild(child),
    })

    const pending = worker.call('volume.get')
    const disposed = worker.dispose()

    await expect(pending).rejects.toThrow(/disposed/i)
    await disposed
    expect(child.kill).toHaveBeenCalled()
  })
})

describe('spawn options', () => {
  it('uses the injected command and arguments', async () => {
    const child = new FakeChild()
    const spawnProcess = vi.fn(() => asChild(child))
    const env = { DECK_TEST: '1' } as NodeJS.ProcessEnv
    const worker = createPersistentWorker({
      command: 'powershell.exe',
      args: ['-NoProfile', '-File', 'input-helper.ps1'],
      cwd: 'D:\\Deck',
      env,
      spawnProcess,
    })

    await settle()
    expect(spawnProcess).toHaveBeenCalledWith(
      'powershell.exe',
      ['-NoProfile', '-File', 'input-helper.ps1'],
      expect.objectContaining({ cwd: 'D:\\Deck', env }),
    )
    await worker.dispose()
  })
})
