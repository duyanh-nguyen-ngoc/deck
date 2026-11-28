import { describe, expect, it } from 'vitest'

import { ASSETS_PART_MAX, layoutFrames, splitAssets } from '@deck/shared'
import type { Layout } from '@deck/shared'

const encoder = new TextEncoder()
const bytes = (value: string): number => encoder.encode(value).length

const LAYOUT: Layout = {
  version: 1,
  theme: {
    mode: 'dark',
    accent: '#4f8cff',
    background: '#0b0f14',
    tile: '#161c24',
    text: '#e8eef7',
    muted: '#8b98a9',
    radius: 16,
    gap: 8,
    tileStyle: 'tint',
  },
  pages: [
    {
      id: 'home',
      name: 'Home',
      cols: 5,
      rows: 3,
      items: [
        { id: 'clock', kind: 'widget', widget: 'clock', x: 0, y: 0, w: 2, h: 1 },
      ],
    },
  ],
}

type Assets = Record<string, string>

function parseFrames(frames: string[]): unknown[] {
  return frames.map((frame) => JSON.parse(frame) as unknown)
}

function mergeAssets(frames: unknown[]): Assets {
  const merged: Assets = {}
  for (const frame of frames) {
    const parsed = frame as { type?: string; assets?: Assets }
    if (parsed.type === 'assets' && parsed.assets) {
      Object.assign(merged, parsed.assets)
    }
  }
  return merged
}

describe('splitAssets', () => {
  it('returns no parts for an empty asset map', () => {
    expect(splitAssets({})).toEqual([])
  })

  it('keeps small maps in a single part', () => {
    const assets: Assets = { a: 'data:image/png;base64,AAA', b: 'data:image/png;base64,BBB' }
    const parts = splitAssets(assets)
    expect(parts).toHaveLength(1)
    expect(parts[0]).toEqual(assets)
  })

  it('splits large maps into frames that stay within the byte cap', () => {
    const assets: Assets = {}
    for (let i = 0; i < 300; i += 1) {
      assets[`icon-${i}`] = `data:image/png;base64,${'A'.repeat(2048)}`
    }

    const parts = splitAssets(assets)
    expect(parts.length).toBeGreaterThan(1)

    for (const part of parts) {
      const frame = JSON.stringify({ type: 'assets', assets: part })
      expect(bytes(frame)).toBeLessThanOrEqual(ASSETS_PART_MAX)
    }

    expect(Object.assign({}, ...parts)).toEqual(assets)
  })

  it('accounts for JSON escaping when measuring entries', () => {
    const assets: Assets = {
      quotes: `"${'"'.repeat(120)}"`,
      slashes: `\\${'\\'.repeat(120)}`,
      unicode: `héllo-${'ü'.repeat(120)}`,
    }

    const parts = splitAssets(assets, 600)
    expect(parts.length).toBeGreaterThan(1)
    for (const part of parts) {
      const frame = JSON.stringify({ type: 'assets', assets: part })
      expect(bytes(frame)).toBeLessThanOrEqual(600)
    }
    expect(Object.assign({}, ...parts)).toEqual(assets)
  })

  it('places a single oversized entry alone without looping forever', () => {
    const huge = `data:image/png;base64,${'B'.repeat(ASSETS_PART_MAX + 1024)}`
    const parts = splitAssets({ huge, small: 'x' })
    expect(parts).toHaveLength(2)
    expect(parts[0]).toEqual({ huge })
    expect(parts[1]).toEqual({ small: 'x' })
  })

  it('terminates with a tiny cap', () => {
    const parts = splitAssets({ a: '1', b: '2', c: '3' }, 1)
    expect(parts).toHaveLength(3)
    expect(Object.assign({}, ...parts)).toEqual({ a: '1', b: '2', c: '3' })
  })
})

describe('layoutFrames', () => {
  it('sends a single inline layout frame for empty assets', () => {
    const frames = layoutFrames(LAYOUT, {})
    expect(frames).toHaveLength(1)

    const parsed = JSON.parse(frames[0] ?? '') as { type: string; assets?: Assets; layout: Layout }
    expect(parsed.type).toBe('layout')
    expect(parsed.assets).toEqual({})
    expect(parsed.layout).toEqual(LAYOUT)
  })

  it('inlines small asset maps', () => {
    const assets: Assets = { a: 'data:image/png;base64,AAA' }
    const frames = layoutFrames(LAYOUT, assets)
    expect(frames).toHaveLength(1)

    const parsed = JSON.parse(frames[0] ?? '') as { type: string; assets?: Assets }
    expect(parsed.type).toBe('layout')
    expect(parsed.assets).toEqual(assets)
  })

  it('chunks oversized asset maps and announces the part count', () => {
    const assets: Assets = {}
    for (let i = 0; i < 200; i += 1) {
      assets[`icon-${i}`] = `data:image/png;base64,${'C'.repeat(4096)}`
    }

    const frames = layoutFrames(LAYOUT, assets)
    expect(frames.length).toBeGreaterThan(2)

    const parsed = parseFrames(frames)
    const assetFrames = parsed.filter((frame) => (frame as { type?: string }).type === 'assets')
    const layoutFrame = parsed.at(-1) as { type: string; assetParts?: number; assets?: Assets; layout: Layout }

    expect(assetFrames).toHaveLength(frames.length - 1)
    expect(layoutFrame.type).toBe('layout')
    expect(layoutFrame.assetParts).toBe(assetFrames.length)
    expect(layoutFrame.assets).toBeUndefined()
    expect(layoutFrame.layout).toEqual(LAYOUT)
    expect(mergeAssets(parsed)).toEqual(assets)

    for (const frame of frames.slice(0, -1)) {
      expect(bytes(frame)).toBeLessThanOrEqual(ASSETS_PART_MAX)
    }
  })

  it('budgets the assets frame wrapper, not just the asset map', () => {
    const both: Assets = { a: 'x'.repeat(100), b: 'y'.repeat(100) }
    const rawMapBytes = bytes(JSON.stringify(both))
    const wrappedBytes = bytes(JSON.stringify({ type: 'assets', assets: both }))
    const cap = wrappedBytes - 1

    // The raw map fits the cap, but the wrapped frame does not.
    expect(rawMapBytes).toBeLessThanOrEqual(cap)

    const parts = splitAssets(both, cap)
    expect(parts).toHaveLength(2)

    for (const part of parts) {
      expect(bytes(JSON.stringify({ type: 'assets', assets: part }))).toBeLessThanOrEqual(cap)
    }
  })

  it('handles an oversized single entry end to end', () => {
    const assets: Assets = { huge: `data:image/png;base64,${'D'.repeat(ASSETS_PART_MAX + 512)}` }
    const frames = layoutFrames(LAYOUT, assets)
    expect(frames).toHaveLength(2)

    const parsed = parseFrames(frames)
    expect((parsed[0] as { type: string }).type).toBe('assets')
    expect((parsed[1] as { type: string; assetParts?: number }).assetParts).toBe(1)
    expect(mergeAssets(parsed)).toEqual(assets)
  })
})
