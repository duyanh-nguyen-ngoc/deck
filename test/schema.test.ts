import { describe, expect, it } from 'vitest'

import {
  ACTION_TYPES,
  TILE_STYLES,
  WIDGET_KINDS,
  isAction,
  isClientMessage,
} from '@deck/shared'

describe('schema constants', () => {
  it('exposes the canonical tile styles and widget kinds', () => {
    expect(TILE_STYLES).toEqual(['tint', 'solid', 'outline', 'ios'])
    expect(WIDGET_KINDS).toContain('nowplaying')
    expect(WIDGET_KINDS).toContain('notifications')
    expect(ACTION_TYPES).toContain('macro')
    expect(ACTION_TYPES).toHaveLength(10)
  })
})

describe('isAction', () => {
  it('accepts every supported action shape', () => {
    const actions = [
      { type: 'open', target: 'notepad.exe' },
      { type: 'hotkey', keys: 'ctrl+shift+s' },
      { type: 'type', text: 'hello' },
      { type: 'shell', command: 'dir' },
      { type: 'media', command: 'playpause' },
      { type: 'volume', command: 'up' },
      { type: 'page', page: 'home' },
      { type: 'lock' },
      { type: 'screenshot', mode: 'region' },
      { type: 'screenshot' },
      { type: 'macro', steps: [{ action: { type: 'lock' } }, { action: { type: 'hotkey', keys: 'alt+tab' }, delayMs: 250 }] },
    ]

    for (const action of actions) {
      expect(isAction(action), JSON.stringify(action)).toBe(true)
    }
  })

  it('rejects unknown action types and malformed payloads', () => {
    expect(isAction({ type: 'exec', command: 'calc' })).toBe(false)
    expect(isAction({ type: 'open' })).toBe(false)
    expect(isAction({ type: 'media', command: 'stop' })).toBe(false)
    expect(isAction({ type: 'macro', steps: 'nope' })).toBe(false)
    expect(isAction({ type: 'macro', steps: [{ action: { type: 'exec' } }] })).toBe(false)
    expect(isAction(null)).toBe(false)
    expect(isAction('lock')).toBe(false)
  })

  it('rejects nested macros beyond the depth guard', () => {
    let action: unknown = { type: 'lock' }
    for (let i = 0; i < 10; i += 1) {
      action = { type: 'macro', steps: [{ action }] }
    }
    expect(isAction(action)).toBe(false)
  })
})

describe('isClientMessage', () => {
  it('accepts reference-only action frames', () => {
    expect(isClientMessage({ type: 'action', pageId: 'home', itemId: 'lock' })).toBe(true)
  })

  it('rejects action frames carrying an inline action payload', () => {
    expect(
      isClientMessage({
        type: 'action',
        pageId: 'home',
        itemId: 'lock',
        action: { type: 'shell', command: 'calc' },
      }),
    ).toBe(false)
  })

  it('rejects action frames missing identifiers', () => {
    expect(isClientMessage({ type: 'action', pageId: 'home' })).toBe(false)
    expect(isClientMessage({ type: 'action', itemId: 'lock' })).toBe(false)
    expect(isClientMessage({ type: 'action', pageId: '', itemId: 'lock' })).toBe(false)
    expect(isClientMessage({ type: 'action', pageId: 1, itemId: 'lock' })).toBe(false)
  })

  it('accepts control frames for built-in widget controls', () => {
    expect(isClientMessage({ type: 'control', pageId: 'home', itemId: 'np', control: 'playpause' })).toBe(true)
    expect(isClientMessage({ type: 'control', pageId: 'home', itemId: 'np', control: 'volume', value: 40 })).toBe(true)
  })

  it('rejects control frames with unknown controls or non-numeric values', () => {
    expect(isClientMessage({ type: 'control', pageId: 'home', itemId: 'np', control: 'shutdown' })).toBe(false)
    expect(isClientMessage({ type: 'control', pageId: 'home', itemId: 'np', control: 'volume', value: '40' })).toBe(false)
    expect(isClientMessage({ type: 'control', pageId: 'home', itemId: 'np' })).toBe(false)
  })

  it('accepts ping and process frames', () => {
    expect(isClientMessage({ type: 'ping' })).toBe(true)
    expect(isClientMessage({ type: 'processes' })).toBe(true)
    expect(isClientMessage({ type: 'processes', sort: 'memory' })).toBe(true)
  })

  it('rejects unknown fields, unknown types, and non-objects', () => {
    expect(isClientMessage({ type: 'ping', extra: true })).toBe(false)
    expect(isClientMessage({ type: 'processes', sort: 'disk' })).toBe(false)
    expect(isClientMessage({ type: 'shutdown' })).toBe(false)
    expect(isClientMessage(null)).toBe(false)
    expect(isClientMessage([])).toBe(false)
    expect(isClientMessage('ping')).toBe(false)
  })
})
