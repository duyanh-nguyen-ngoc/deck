/**
 * WebSocket asset framing.
 *
 * Old iOS Safari (NSURLSession) drops WebSocket frames larger than roughly
 * 1 MB, and behaves badly well before that. Assets (icon and artwork data
 * URIs) are therefore split into frames of at most {@link ASSETS_PART_MAX}
 * bytes before the layout frame that references them.
 *
 * Sizes are measured on the serialized frame, not on the asset map, because
 * the JSON wrapper itself costs bytes.
 */

import type { Layout, ServerMessage } from './schema.ts'

/** Hard per-frame byte cap for asset frames. */
export const ASSETS_PART_MAX = 256 * 1024

const ASSETS_PREFIX = '{"type":"assets","assets":{'
const ASSETS_SUFFIX = '}}'

const encoder = new TextEncoder()

function byteLength(value: string): number {
  return encoder.encode(value).length
}

/** Bytes contributed by one `"key":value` pair, including JSON escaping. */
function entryBytes(key: string, value: string): number {
  return byteLength(JSON.stringify(key)) + 1 + byteLength(JSON.stringify(value))
}

/**
 * Packs asset entries into as few parts as possible without letting a
 * serialized `{ type: "assets", assets }` frame exceed `max`.
 *
 * An entry that cannot fit on its own is placed alone in its own part; that is
 * the only case where a frame may exceed `max`.
 */
export function splitAssets(
  assets: Record<string, string>,
  max: number = ASSETS_PART_MAX,
): Array<Record<string, string>> {
  const parts: Array<Record<string, string>> = []
  const wrapperBytes = byteLength(ASSETS_PREFIX) + byteLength(ASSETS_SUFFIX)

  let current: Record<string, string> = {}
  let entries = 0
  let contentBytes = 0

  const flush = (): void => {
    if (entries === 0) return
    parts.push(current)
    current = {}
    entries = 0
    contentBytes = 0
  }

  for (const [key, value] of Object.entries(assets)) {
    const size = entryBytes(key, value)

    // `entries` also equals the number of commas needed to append this entry.
    if (entries > 0 && wrapperBytes + contentBytes + size + entries > max) {
      flush()
    }

    current[key] = value
    contentBytes += size
    entries += 1
  }

  flush()
  return parts
}

/**
 * Builds the ordered frames for a layout update.
 *
 * - Small asset maps are inlined into the layout frame (one frame total).
 * - Larger maps are sent as `assets` frames followed by a `layout` frame that
 *   carries only `assetParts`, so the phone can assemble them in order.
 */
export function layoutFrames(
  layout: Layout,
  assets: Record<string, string> = {},
  max: number = ASSETS_PART_MAX,
): string[] {
  const inlineFrame = JSON.stringify({ type: 'layout', layout, assets } satisfies ServerMessage)
  if (byteLength(inlineFrame) <= max) {
    return [inlineFrame]
  }

  const parts = splitAssets(assets, max)
  const frames = parts.map((part) =>
    JSON.stringify({ type: 'assets', assets: part } satisfies ServerMessage),
  )

  frames.push(
    JSON.stringify({ type: 'layout', layout, assetParts: parts.length } satisfies ServerMessage),
  )

  return frames
}
