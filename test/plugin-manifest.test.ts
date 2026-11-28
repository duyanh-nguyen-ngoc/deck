import { describe, expect, it } from 'vitest'

import { parseManifest } from '../apps/agent/src/plugins/manifest.ts'

const NO_CODE = {
  id: 'dev.author.stocks',
  name: 'Stocks',
  version: '1.2.3',
  author: 'Author',
  main: null,
  permissions: {
    network: ['api.example.com', '*.example.org', 'wss://stream.example.com:443'],
    notify: false,
  },
  settings: [
    { key: 'symbol', type: 'string', label: 'Symbol', default: 'AAPL' },
    { key: 'unit', type: 'select', label: 'Unit', options: ['c', 'f'] },
  ],
  widgets: [
    {
      id: 'price',
      name: 'Price',
      render: 'stat',
      sizes: ['1x1', '2x1'],
      source: {
        http: { url: 'https://api.example.com/price', every: 60 },
        map: { value: 'data.price' },
      },
    },
  ],
  actions: [
    { id: 'refresh', name: 'Refresh', run: { http: { url: 'https://api.example.com/refresh' } } },
  ],
}

const CODE = {
  ...NO_CODE,
  id: 'dev.author.obs',
  name: 'OBS Bridge',
  main: 'src/index.ts',
  permissions: { network: [], shell: false, storage: true, notify: true },
  widgets: [{ id: 'status', name: 'Status', render: 'status', source: { agent: { every: 5 } } }],
  actions: [{ id: 'toggle', name: 'Toggle', run: { agent: true } }],
}

describe('parseManifest', () => {
  it('parses a valid no-code deck.json manifest', () => {
    const parsed = parseManifest(NO_CODE)

    expect(parsed.id).toBe('dev.author.stocks')
    expect(parsed.main).toBeNull()
    expect(parsed.permissions.network).toHaveLength(3)
    expect(parsed.widgets[0]?.render).toBe('stat')
    expect(parsed.actions[0]?.run.http?.url).toBe('https://api.example.com/refresh')
  })

  it('parses a valid code nookdeck.json manifest', () => {
    const parsed = parseManifest(CODE)

    expect(parsed.main).toBe('src/index.ts')
    expect(parsed.permissions.storage).toBe(true)
    expect(parsed.widgets[0]?.source.agent?.every).toBe(5)
    expect(parsed.actions[0]?.run.agent).toBe(true)
  })

  it('accepts a bare minimal manifest', () => {
    const parsed = parseManifest({ id: 'dev.me.clock', name: 'Clock', version: '0.1.0', main: null })
    expect(parsed.permissions.network).toEqual([])
    expect(parsed.widgets).toEqual([])
    expect(parsed.actions).toEqual([])
  })

  it('rejects invalid reverse-DNS ids', () => {
    expect(() => parseManifest({ ...NO_CODE, id: 'Bad ID' })).toThrow(/id/i)
    expect(() => parseManifest({ ...NO_CODE, id: 'node' })).toThrow(/id/i)
    expect(() => parseManifest({ ...NO_CODE, id: 'dev.author.stocks;evil' })).toThrow(/id/i)
  })

  it('rejects absolute or traversing main paths', () => {
    expect(() => parseManifest({ ...NO_CODE, main: '../evil.js' })).toThrow(/main/i)
    expect(() => parseManifest({ ...NO_CODE, main: '/etc/passwd' })).toThrow(/main/i)
    expect(() => parseManifest({ ...NO_CODE, main: 'src/../../evil.js' })).toThrow(/main/i)
  })

  it('rejects renderers that are not in the safe set', () => {
    expect(() => parseManifest({
      ...NO_CODE,
      widgets: [{ id: 'raw', name: 'Raw', render: 'html', source: { agent: {} } }],
    })).toThrow(/render/i)
    expect(() => parseManifest({
      ...NO_CODE,
      widgets: [{ id: 'js', name: 'JS', render: 'script', source: { agent: {} } }],
    })).toThrow(/render/i)
  })

  it('rejects malformed network permission entries', () => {
    expect(() => parseManifest({
      ...NO_CODE,
      permissions: { network: ['ftp://evil.com'] },
    })).toThrow(/network/i)
    expect(() => parseManifest({
      ...NO_CODE,
      permissions: { network: ['not a host!'] },
    })).toThrow(/network/i)
    expect(() => parseManifest({
      ...NO_CODE,
      permissions: { network: ['https://api.example.com/path'] },
    })).toThrow(/network/i)
  })

  it('rejects malformed settings and unknown setting types', () => {
    expect(() => parseManifest({
      ...NO_CODE,
      settings: [{ key: 'x', type: 'html', label: 'X' }],
    })).toThrow(/settings/i)
    expect(() => parseManifest({
      ...NO_CODE,
      settings: [{ key: '', type: 'string', label: 'X' }],
    })).toThrow(/settings/i)
  })

  it('rejects a bogus version and unknown source/action shapes', () => {
    expect(() => parseManifest({ ...NO_CODE, version: 'latest' })).toThrow(/version/i)
    expect(() => parseManifest({
      ...NO_CODE,
      widgets: [{ id: 'x', name: 'X', render: 'stat', source: { eval: 'alert(1)' } }],
    })).toThrow(/source/i)
    expect(() => parseManifest({
      ...NO_CODE,
      actions: [{ id: 'x', name: 'X', run: { shell: 'calc' } }],
    })).toThrow(/run/i)
  })
})
