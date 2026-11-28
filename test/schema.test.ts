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
    expect(ACTION_TYPES).toHaveLength(11)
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

describe('plugin schema', () => {
  it('exposes the eight safe renderers and reverse-DNS id pattern', async () => {
    const shared = await import('@deck/shared') as {
      PLUGIN_RENDERERS: readonly string[]
      PLUGIN_ID_RE: RegExp
    }

    expect(shared.PLUGIN_RENDERERS).toEqual([
      'stat', 'gauge', 'text', 'list', 'chart', 'image', 'status', 'card',
    ])
    expect(shared.PLUGIN_ID_RE.test('dev.author.stocks')).toBe(true)
    expect(shared.PLUGIN_ID_RE.test('Bad ID')).toBe(false)
    expect(shared.PLUGIN_ID_RE.test('dev.author.stocks;evil')).toBe(false)
  })

  it('accepts plugin actions but rejects missing fields', async () => {
    const { isAction } = await import('@deck/shared') as {
      isAction(value: unknown): boolean
    }

    expect(isAction({ type: 'plugin', plugin: 'dev.me.obs', action: 'toggle' })).toBe(true)
    expect(isAction({ type: 'plugin', plugin: 'dev.me.obs' })).toBe(false)
    expect(isAction({ type: 'plugin', action: 'toggle' })).toBe(false)
    expect(isAction({
      type: 'plugin',
      plugin: 'dev.me.obs',
      action: 'toggle',
      settings: { source: 'mic' },
    })).toBe(true)
  })

  it('accepts reference-only plugin-card-action frames and rejects inline payloads', async () => {
    const { isClientMessage } = await import('@deck/shared') as {
      isClientMessage(value: unknown): boolean
    }

    expect(isClientMessage({
      type: 'plugin-card-action',
      pageId: 'home',
      itemId: 'card-1',
      action: 'play',
    })).toBe(true)
    expect(isClientMessage({
      type: 'plugin-card-action',
      pageId: 'home',
      itemId: 'card-1',
      action: 'play',
      args: { index: 2 },
    })).toBe(true)
    expect(isClientMessage({
      type: 'plugin-card-action',
      pageId: 'home',
      itemId: 'card-1',
      action: 'play',
      run: 'shell',
    })).toBe(false)
    expect(isClientMessage({ type: 'plugin-card-action', pageId: 'home', action: 'play' })).toBe(false)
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
