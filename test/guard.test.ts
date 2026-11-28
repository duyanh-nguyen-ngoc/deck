import { describe, expect, it } from 'vitest'

import {
  CSRF_HEADER,
  CSRF_VALUE,
  LOCAL_NAMES,
  hostAllowed,
  localRequestError,
  originAllowed,
  parseAuthority,
  parseHttpOrigin,
  wsOriginAllowed,
} from '../apps/agent/src/guard.ts'

const PORT = 7420

function headers(extra: Record<string, string> = {}): Record<string, string> {
  return { host: `localhost:${PORT}`, ...extra }
}

describe('parseAuthority', () => {
  it('parses hostnames, IPv4, and bracketed IPv6 with explicit ports', () => {
    expect(parseAuthority('localhost:7420')).toEqual({ host: 'localhost', port: 7420 })
    expect(parseAuthority('192.168.1.10:7420')).toEqual({ host: '192.168.1.10', port: 7420 })
    expect(parseAuthority('[::1]:7420')).toEqual({ host: '[::1]', port: 7420 })
    expect(parseAuthority('LOCALHOST:7420')).toEqual({ host: 'localhost', port: 7420 })
  })

  it('defaults to port 80 and rejects malformed authorities', () => {
    expect(parseAuthority('localhost')).toEqual({ host: 'localhost', port: 80 })
    expect(parseAuthority('[::1]')).toEqual({ host: '[::1]', port: 80 })
    expect(parseAuthority('localhost:abc')).toBeNull()
    expect(parseAuthority('localhost:0')).toBeNull()
    expect(parseAuthority('')).toBeNull()
    expect(parseAuthority('::1:7420')).toBeNull()
  })
})

describe('hostAllowed / originAllowed', () => {
  it('requires an exact hostname and port match', () => {
    expect(hostAllowed('localhost:7420', PORT)).toBe(true)
    expect(hostAllowed('127.0.0.1:7420', PORT)).toBe(true)
    expect(hostAllowed('[::1]:7420', PORT)).toBe(true)
    expect(hostAllowed('localhost:9999', PORT)).toBe(false)
    expect(hostAllowed('localhost', PORT)).toBe(false)
    expect(hostAllowed('evil.com:7420', PORT)).toBe(false)
    expect(hostAllowed('LOCAlHOST:7420', PORT)).toBe(true)
  })

  it('accepts custom allowed names only when the port matches', () => {
    const names = ['192.168.1.10']
    expect(hostAllowed('192.168.1.10:7420', PORT, names)).toBe(true)
    expect(hostAllowed('192.168.1.10:9999', PORT, names)).toBe(false)
  })

  it('allows absent Origin but rejects null, https, and foreign origins', () => {
    expect(originAllowed(undefined, PORT)).toBe(true)
    expect(originAllowed('http://localhost:7420', PORT)).toBe(true)
    expect(originAllowed('http://127.0.0.1:7420', PORT)).toBe(true)
    expect(originAllowed('http://[::1]:7420', PORT)).toBe(true)
    expect(originAllowed('null', PORT)).toBe(false)
    expect(originAllowed('https://localhost:7420', PORT)).toBe(false)
    expect(originAllowed('http://evil.com:7420', PORT)).toBe(false)
    expect(originAllowed('http://localhost:9999', PORT)).toBe(false)
    expect(originAllowed('http://localhost:7420/path', PORT)).toBe(false)
    expect(parseHttpOrigin('http://192.168.1.10:7420')).toEqual({ host: '192.168.1.10', port: 7420 })
  })

  it('exposes the canonical constant values', () => {
    expect(CSRF_HEADER).toBe('x-deck')
    expect(CSRF_VALUE).toBe('1')
    expect(LOCAL_NAMES).toEqual(['localhost', '127.0.0.1', '[::1]'])
  })
})

describe('localRequestError', () => {
  it('allows GET from every local hostname', () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      expect(localRequestError({ port: PORT, method: 'GET', headers: headers({ host: `${host}:${PORT}` }) })).toBeNull()
    }
  })

  it('rejects LAN and rebinding Host headers', () => {
    expect(localRequestError({ port: PORT, method: 'GET', headers: headers({ host: `192.168.1.50:${PORT}` }) })).toMatch(/host/i)
    expect(localRequestError({ port: PORT, method: 'GET', headers: headers({ host: `evil.com:${PORT}` }) })).toMatch(/host/i)
    expect(localRequestError({ port: PORT, method: 'GET', headers: headers({ host: 'localhost:9999' }) })).toMatch(/host/i)
    expect(localRequestError({ port: PORT, method: 'GET', headers: {} })).toMatch(/host/i)
  })

  it('rejects hostile Origin headers', () => {
    expect(localRequestError({ port: PORT, method: 'GET', headers: headers({ origin: 'http://evil.com:7420' }) })).toMatch(/origin/i)
    expect(localRequestError({ port: PORT, method: 'GET', headers: headers({ origin: 'null' }) })).toMatch(/origin/i)
  })

  it('requires x-deck and application/json on mutations', () => {
    const base = headers({
      [CSRF_HEADER]: CSRF_VALUE,
      'content-type': 'application/json; charset=utf-8',
    })

    expect(localRequestError({ port: PORT, method: 'PUT', headers: base })).toBeNull()
    expect(localRequestError({ port: PORT, method: 'POST', headers: base })).toBeNull()
    expect(localRequestError({ port: PORT, method: 'DELETE', headers: base })).toBeNull()

    expect(localRequestError({ port: PORT, method: 'PUT', headers: headers() })).toMatch(/csrf/i)
    expect(localRequestError({ port: PORT, method: 'PUT', headers: headers({ [CSRF_HEADER]: '2' }) })).toMatch(/csrf/i)
    expect(
      localRequestError({
        port: PORT,
        method: 'PUT',
        headers: headers({ [CSRF_HEADER]: CSRF_VALUE }),
      }),
    ).toMatch(/content-type/i)
    expect(
      localRequestError({
        port: PORT,
        method: 'PUT',
        headers: headers({ [CSRF_HEADER]: CSRF_VALUE, 'content-type': 'text/plain' }),
      }),
    ).toMatch(/content-type/i)
  })

  it('lets upload routes bypass the content-type requirement but not the CSRF header', () => {
    expect(
      localRequestError({
        port: PORT,
        method: 'POST',
        upload: true,
        headers: headers({ [CSRF_HEADER]: CSRF_VALUE, 'content-type': 'application/octet-stream' }),
      }),
    ).toBeNull()
    expect(
      localRequestError({ port: PORT, method: 'POST', upload: true, headers: headers() }),
    ).toMatch(/csrf/i)
  })
})

describe('wsOriginAllowed', () => {
  const allowedPhoneNames = ['localhost', '127.0.0.1', '[::1]', '192.168.1.10']

  it('requires a matching Origin and Host on the agent port', () => {
    expect(
      wsOriginAllowed({
        origin: 'http://192.168.1.10:7420',
        host: '192.168.1.10:7420',
        port: PORT,
        allowedPhoneNames,
      }),
    ).toBe(true)
    expect(
      wsOriginAllowed({
        origin: 'http://localhost:7420',
        host: 'localhost:7420',
        port: PORT,
        allowedPhoneNames,
      }),
    ).toBe(true)
  })

  it('rejects missing, foreign, and mismatched origins', () => {
    const base = { host: '192.168.1.10:7420', port: PORT, allowedPhoneNames }

    expect(wsOriginAllowed({ ...base, origin: undefined })).toBe(false)
    expect(wsOriginAllowed({ ...base, origin: 'http://evil.com:7420' })).toBe(false)
    expect(wsOriginAllowed({ ...base, origin: 'null' })).toBe(false)
    expect(wsOriginAllowed({ ...base, origin: 'http://192.168.1.10:9999' })).toBe(false)
    expect(
      wsOriginAllowed({
        origin: 'http://192.168.1.10:7420',
        host: '192.168.1.11:7420',
        port: PORT,
        allowedPhoneNames,
      }),
    ).toBe(false)
  })
})
