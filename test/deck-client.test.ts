import { describe, expect, it } from 'vitest'

import {
  backoffDelay,
  createDeckState,
  reduceServerMessage,
} from '../apps/deck/src/client.ts'
import { createDefaultLayout } from '@deck/shared'
import type { Layout, MediaState, Notification, SystemStats } from '@deck/shared'

const LAYOUT: Layout = createDefaultLayout()

const STATS: SystemStats = {
  at: 1,
  cpu: 42,
  memory: { used: 1024, total: 2048, percent: 50 },
  gpu: null,
  network: { rxPerSec: 10, txPerSec: 20 },
  uptimeSec: 100,
}

const MEDIA: MediaState = {
  title: 'Song',
  artist: 'Artist',
  playing: true,
  at: 2,
}

describe('reduceServerMessage — chunked assets', () => {
  it('assembles three asset parts before applying the layout', () => {
    let state = createDeckState()

    state = reduceServerMessage(state, { type: 'assets', assets: { a: 'A' } })
    state = reduceServerMessage(state, { type: 'assets', assets: { b: 'B' } })
    state = reduceServerMessage(state, { type: 'assets', assets: { c: 'C' } })

    expect(state.layout).toBeNull()
    expect(state.stagedAssets).toEqual({ a: 'A', b: 'B', c: 'C' })

    state = reduceServerMessage(state, { type: 'layout', layout: LAYOUT, assetParts: 3 })

    expect(state.layout).toEqual(LAYOUT)
    expect(state.assets).toEqual({ a: 'A', b: 'B', c: 'C' })
    expect(state.stagedAssets).toEqual({})
    expect(state.receivedParts).toBe(0)
  })

  it('waits for all parts before committing', () => {
    let state = createDeckState()
    state = reduceServerMessage(state, { type: 'assets', assets: { a: 'A' } })
    state = reduceServerMessage(state, { type: 'layout', layout: LAYOUT, assetParts: 2 })

    expect(state.layout).toBeNull()
    expect(state.receivedParts).toBe(1)

    state = reduceServerMessage(state, { type: 'assets', assets: { b: 'B' } })
    // The layout is only applied when the final part announces it again.
    expect(state.layout).toBeNull()

    state = reduceServerMessage(state, { type: 'layout', layout: LAYOUT, assetParts: 2 })
    expect(state.layout).toEqual(LAYOUT)
    expect(state.assets).toEqual({ a: 'A', b: 'B' })
  })

  it('replaces assets cleanly for an inline layout frame', () => {
    let state = createDeckState()
    state = reduceServerMessage(state, { type: 'assets', assets: { stale: 'X' } })
    state = reduceServerMessage(state, {
      type: 'layout',
      layout: LAYOUT,
      assets: { fresh: 'Y' },
    })

    expect(state.assets).toEqual({ fresh: 'Y' })
    expect(state.stagedAssets).toEqual({})
    expect(state.layout).toEqual(LAYOUT)
  })

  it('ignores malformed frames without changing state', () => {
    const state = createDeckState()
    expect(reduceServerMessage(state, null)).toBe(state)
    expect(reduceServerMessage(state, { type: 'unknown' })).toBe(state)
    expect(reduceServerMessage(state, { type: 'action', pageId: 'x', itemId: 'y' })).toBe(state)
  })
})

describe('reduceServerMessage — live slices', () => {
  it('updates stats, media, pushed values, and weather', () => {
    let state = createDeckState()
    state = reduceServerMessage(state, { type: 'stats', stats: STATS })
    state = reduceServerMessage(state, { type: 'media', media: MEDIA })
    state = reduceServerMessage(state, { type: 'pushed', values: { temp: { value: '42', at: 3 } } })
    state = reduceServerMessage(state, {
      type: 'weather',
      weather: { home: { locationName: 'Home' } },
    })

    expect(state.stats).toEqual(STATS)
    expect(state.media).toEqual(MEDIA)
    expect(state.pushed.temp?.value).toBe('42')
    expect(state.weather.home?.locationName).toBe('Home')
  })

  it('appends notifications to a bounded toast queue', () => {
    let state = createDeckState()
    const notification: Notification = { id: 'n1', title: 'Doorbell', at: 4 }

    for (let i = 0; i < 12; i += 1) {
      state = reduceServerMessage(state, {
        type: 'notify',
        notification: { ...notification, id: `n${i}` },
      })
    }

    expect(state.notifications).toHaveLength(5)
    expect(state.notifications[0]?.id).toBe('n11')
    expect(state.notifications.at(-1)?.id).toBe('n7')
  })

  it('replaces the process list', () => {
    const state = reduceServerMessage(createDeckState(), {
      type: 'processes',
      processes: [{ pid: 1, name: 'app', cpu: 10, memory: 20 }],
    })
    expect(state.processes).toEqual([{ pid: 1, name: 'app', cpu: 10, memory: 20 }])
  })

  it('sets the connection status from transport events', () => {
    expect(reduceServerMessage(createDeckState(), { type: '__status', status: 'connected' }).status).toBe('connected')
    expect(reduceServerMessage(createDeckState(), { type: '__status', status: 'unpaired' }).status).toBe('unpaired')
  })
})

describe('reconnect backoff', () => {
  it('doubles from 500ms to a 10s cap', () => {
    expect(backoffDelay(0)).toBe(500)
    expect(backoffDelay(1)).toBe(1000)
    expect(backoffDelay(2)).toBe(2000)
    expect(backoffDelay(3)).toBe(4000)
    expect(backoffDelay(10)).toBe(10_000)
    expect(backoffDelay(-1)).toBe(500)
  })
})
