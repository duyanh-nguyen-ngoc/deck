import { describe, expect, it } from 'vitest'

import type { CpuInfo } from 'node:os'

import {
  RingBuffer,
  SAMPLE_INTERVAL_MS,
  StatsService,
  computeCpuPercent,
  computeNetworkRate,
} from '../apps/agent/src/stats.ts'
import { createNullPlatform } from '../apps/agent/src/platform/index.ts'

function cpu(user: number, sys: number, idle: number): CpuInfo {
  return {
    model: 'test',
    speed: 0,
    times: { user, nice: 0, sys, idle, irq: 0 },
  }
}

describe('computeCpuPercent', () => {
  it('computes utilization from tick deltas across cores', () => {
    const prev = [cpu(1000, 100, 900), cpu(500, 100, 400)]
    const next = [cpu(1100, 150, 950), cpu(600, 150, 450)]

    // Each core: 150 busy ticks out of 200 total => 75%.
    expect(computeCpuPercent(prev, next)).toBe(75)
  })

  it('handles mixed deltas and idle-only changes', () => {
    const prev = [cpu(100, 50, 850)]
    const next = [cpu(200, 100, 900)]

    // 150 busy ticks out of 200 total ticks = 75%.
    expect(computeCpuPercent(prev, next)).toBe(75)
    expect(computeCpuPercent(prev, prev)).toBe(0)
    expect(computeCpuPercent([], [])).toBe(0)
    expect(computeCpuPercent([cpu(10, 0, 0)], [cpu(5, 0, 0)])).toBe(0)
  })
})

describe('computeNetworkRate', () => {
  it('clamps counter wraps and negative deltas to zero', () => {
    expect(computeNetworkRate(100, 200, 2)).toBe(0)
    expect(computeNetworkRate(100, 100, 2)).toBe(0)
    expect(computeNetworkRate(100, 100, 0)).toBe(0)
  })

  it('returns bytes per second', () => {
    expect(computeNetworkRate(1_000_000, 900_000, 2)).toBe(50_000)
  })
})

describe('StatsService.sample', () => {
  it('computes CPU utilization from the previous snapshot, not the current one', async () => {
    const first = [cpu(100, 50, 850)]
    const second = [cpu(200, 100, 900)]
    const snapshots = [first, second, second, second]
    const service = StatsService({
      platform: createNullPlatform(),
      cpus: () => snapshots.shift() ?? second,
      intervalMs: 60_000,
    })

    service.start()
    const deadline = Date.now() + 2000
    while (service.latest() === null && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }

    expect(service.latest()?.cpu).toBe(75)
    await service.stop()
  })
})

describe('RingBuffer', () => {
  it('caps at 450 samples and keeps the newest values', () => {
    const buffer = new RingBuffer<number>(450)
    for (let i = 0; i < 500; i += 1) buffer.push(i)

    expect(buffer.values()).toHaveLength(450)
    expect(buffer.values()[0]).toBe(50)
    expect(buffer.values().at(-1)).toBe(499)
  })

  it('slices 60s, 300s, and 900s windows at the 2s sample rate', () => {
    const buffer = new RingBuffer<number>(450)
    for (let i = 0; i < 450; i += 1) buffer.push(i)

    expect(SAMPLE_INTERVAL_MS).toBe(2000)
    expect(buffer.window(60)).toHaveLength(30)
    expect(buffer.window(300)).toHaveLength(150)
    expect(buffer.window(900)).toHaveLength(450)
    expect(buffer.window(30).at(-1)).toBe(449)
  })

  it('returns an empty window for an empty buffer', () => {
    expect(new RingBuffer<number>().window(60)).toEqual([])
  })
})
