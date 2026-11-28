/**
 * Two-second system telemetry sampler with a 15-minute ring buffer.
 *
 * CPU and network values are derived from tick/byte deltas. GPU utilization
 * comes from a single long-lived `nvidia-smi` process; if it is unavailable,
 * `gpu` is null and the UI hides the tile.
 */

import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import * as os from 'node:os'
import type { CpuInfo } from 'node:os'

import type { SystemStats } from '@deck/shared'
import type { Platform } from './platform/types.ts'

export const SAMPLE_INTERVAL_MS = 2_000
export const MAX_SAMPLES = 450

export function computeCpuPercent(previous: readonly CpuInfo[], current: readonly CpuInfo[]): number {
  let idleDelta = 0
  let totalDelta = 0

  for (let i = 0; i < Math.min(previous.length, current.length); i += 1) {
    const before = previous[i]?.times
    const after = current[i]?.times
    if (before === undefined || after === undefined) continue

    const idle = after.idle - before.idle
    const total =
      after.user - before.user +
      after.nice - before.nice +
      after.sys - before.sys +
      idle +
      after.irq - before.irq

    if (total > 0) {
      idleDelta += idle
      totalDelta += total
    }
  }

  if (totalDelta <= 0) return 0
  return Math.max(0, Math.min(100, ((totalDelta - idleDelta) / totalDelta) * 100))
}

/** Bytes-per-second with counter wraps and backwards deltas clamped to zero. */
export function computeNetworkRate(current: number, previous: number, elapsedSec: number): number {
  if (elapsedSec <= 0) return 0
  const delta = current - previous
  if (delta <= 0) return 0
  return delta / elapsedSec
}

/** Fixed-size newest-first-in-time buffer. */
export class RingBuffer<T> {
  private readonly items: T[] = []
  private readonly capacity: number

  constructor(capacity: number = MAX_SAMPLES) {
    this.capacity = capacity
  }

  push(value: T): void {
    this.items.push(value)
    if (this.items.length > this.capacity) {
      this.items.splice(0, this.items.length - this.capacity)
    }
  }

  values(): T[] {
    return [...this.items]
  }

  /** Last `seconds` worth of samples at the configured sample interval. */
  window(seconds: number): T[] {
    const count = Math.ceil((seconds * 1000) / SAMPLE_INTERVAL_MS)
    if (count <= 0) return []
    return this.items.slice(-count)
  }
}

export type StatsServiceOptions = {
  platform: Platform
  intervalMs?: number
  gpu?: boolean
  onSample?: (stats: SystemStats) => void
  spawnProcess?: typeof spawn
  /** Injectable for deterministic tests; defaults to `os.cpus`. */
  cpus?: () => CpuInfo[]
}

export type StatsService = {
  start(): void
  stop(): Promise<void>
  latest(): SystemStats | null
  history(): { cpu: number[]; memory: number[]; rxPerSec: number[]; txPerSec: number[] }
}

function parseGpuLine(line: string): SystemStats['gpu'] {
  const parts = line.split(',').map((part) => part.trim())
  const percent = Number(parts[0])
  if (!Number.isFinite(percent)) return null
  return { percent: Math.max(0, Math.min(100, percent)) }
}

export function StatsService(options: StatsServiceOptions): StatsService {
  const intervalMs = options.intervalMs ?? SAMPLE_INTERVAL_MS
  const cpuHistory = new RingBuffer<number>(MAX_SAMPLES)
  const memoryHistory = new RingBuffer<number>(MAX_SAMPLES)
  const rxHistory = new RingBuffer<number>(MAX_SAMPLES)
  const txHistory = new RingBuffer<number>(MAX_SAMPLES)

  const readCpus = options.cpus ?? os.cpus
  let previousCpu = readCpus()
  let previousNet: { rxBytes: number; txBytes: number } | null = null
  let previousAt = Date.now()
  let gpu: SystemStats['gpu'] = null
  let gpuProcess: ChildProcess | null = null
  let timer: NodeJS.Timeout | null = null
  let last: SystemStats | null = null

  function history(): { cpu: number[]; memory: number[]; rxPerSec: number[]; txPerSec: number[] } {
    return {
      cpu: cpuHistory.window(900),
      memory: memoryHistory.window(900),
      rxPerSec: rxHistory.window(900),
      txPerSec: txHistory.window(900),
    }
  }

  async function sample(): Promise<void> {
    const now = Date.now()
    const currentCpu = readCpus()
    const total = os.totalmem()
    const used = total - os.freemem()
    const elapsedSec = Math.max(0.001, (now - previousAt) / 1000)

    const currentNet = await options.platform.netCounters()
    const rxBps =
      currentNet !== null && previousNet !== null
        ? computeNetworkRate(currentNet.rxBytes, previousNet.rxBytes, elapsedSec)
        : 0
    const txBps =
      currentNet !== null && previousNet !== null
        ? computeNetworkRate(currentNet.txBytes, previousNet.txBytes, elapsedSec)
        : 0

    // The delta must be computed before replacing the previous snapshot.
    const percent = computeCpuPercent(previousCpu, currentCpu)
    previousCpu = currentCpu
    previousNet = currentNet
    previousAt = now

    cpuHistory.push(percent)
    memoryHistory.push(total > 0 ? (used / total) * 100 : 0)
    rxHistory.push(rxBps)
    txHistory.push(txBps)

    last = {
      at: now,
      cpu: percent,
      memory: { used, total, percent: total > 0 ? (used / total) * 100 : 0 },
      gpu,
      network: { rxPerSec: rxBps, txPerSec: txBps },
      uptimeSec: os.uptime(),
      history: history(),
    }
    options.onSample?.(last)
  }

  function startGpu(): void {
    if (options.gpu !== true) return

    const spawnProcess = options.spawnProcess ?? spawn
    gpuProcess = spawnProcess(
      'nvidia-smi',
      [
        '--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu',
        '--format=csv,noheader,nounits',
        '-l',
        '2',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
    )

    let pending = ''
    gpuProcess.stdout?.on('data', (chunk: Buffer) => {
      pending += chunk.toString()
      const lines = pending.split(/\r?\n/)
      pending = lines.pop() ?? ''
      for (const line of lines) {
        if (line.trim().length > 0) gpu = parseGpuLine(line)
      }
    })
    gpuProcess.on('error', () => {
      gpu = null
    })
  }

  return {
    start() {
      if (timer !== null) return
      startGpu()
      void sample()
      timer = setInterval(() => void sample(), intervalMs)
    },

    async stop() {
      if (timer !== null) {
        clearInterval(timer)
        timer = null
      }
      if (gpuProcess !== null) {
        gpuProcess.kill()
        gpuProcess = null
      }
    },

    latest() {
      return last
    },

    history,
  }
}
