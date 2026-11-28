import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import {
  COOKIE_NAME,
  PairingService,
  hashToken,
  parseCookie,
} from '../apps/agent/src/pairing.ts'
import { getLanAddresses, phoneAllowedNames, phoneUrls } from '../apps/agent/src/net.ts'

let dataDir: string
let pairing: PairingService

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-pair-'))
  pairing = new PairingService(dataDir)
})

afterEach(async () => {
  await fs.rm(dataDir, { recursive: true, force: true })
})

async function readDevices(): Promise<Array<Record<string, unknown>>> {
  return JSON.parse(await fs.readFile(path.join(dataDir, 'devices.json'), 'utf8')) as Array<Record<string, unknown>>
}

async function expireAllDevices(): Promise<void> {
  const devices = await readDevices()
  for (const device of devices) device.expiresAt = new Date(Date.now() - 1000).toISOString()
  await fs.writeFile(path.join(dataDir, 'devices.json'), JSON.stringify(devices), 'utf8')
}

describe('PairingService PIN', () => {
  it('generates a six digit PIN and rotates it', () => {
    const pin = pairing.getPin()
    expect(pin).toMatch(/^\d{6}$/)
    expect(pairing.rotatePin()).toMatch(/^\d{6}$/)
    expect(pairing.getPin()).not.toBe(pin)
  })

  it('rejects a wrong PIN and accepts the correct one', async () => {
    const pin = pairing.getPin()
    const wrong = pin === '000000' ? '999999' : '000000'

    expect(await pairing.pair(wrong)).toBeNull()
    const result = await pairing.pair(pin, 'Old iPhone')
    expect(result).not.toBeNull()
    expect(result?.token).toMatch(/^[0-9a-f]{64}$/)
    expect(result?.device.name).toBe('Old iPhone')
  })

  it('invalidates the previous PIN immediately after rotation', async () => {
    const oldPin = pairing.getPin()
    const newPin = pairing.rotatePin()

    expect(await pairing.pair(oldPin)).toBeNull()
    expect(await pairing.pair(newPin)).not.toBeNull()
  })
})

describe('PairingService token storage', () => {
  it('persists only SHA-256 hashes, never the raw token', async () => {
    const result = await pairing.pair(pairing.getPin())
    const token = result?.token as string
    const devices = await readDevices()

    expect(devices).toHaveLength(1)
    expect(devices[0]?.tokenHash).toBe(hashToken(token))
    expect(JSON.stringify(devices)).not.toContain(token)
    expect(Object.keys(devices[0] ?? {})).not.toContain('token')
  })

  it('sets a non-Secure HttpOnly SameSite=Lax cookie with a 90 day lifetime', async () => {
    const result = await pairing.pair(pairing.getPin())
    const cookie = result?.cookieHeader ?? ''

    expect(cookie).toContain(`${COOKIE_NAME}=${result?.token}`)
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).toContain('Path=/')
    expect(cookie).toContain('Max-Age=7776000')
    expect(cookie.toLowerCase()).not.toContain('secure')
  })
})

describe('PairingService.authenticateCookie', () => {
  it('accepts a valid cookie, including among other cookies', async () => {
    const result = await pairing.pair(pairing.getPin())
    const token = result?.token as string

    expect(await pairing.authenticateCookie(`${COOKIE_NAME}=${token}`)).not.toBeNull()
    expect(await pairing.authenticateCookie(`theme=dark; ${COOKIE_NAME}=${token}; other=1`)).not.toBeNull()
  })

  it('rejects missing, tampered, and unknown tokens', async () => {
    const result = await pairing.pair(pairing.getPin())
    const token = result?.token as string
    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`

    expect(await pairing.authenticateCookie(undefined)).toBeNull()
    expect(await pairing.authenticateCookie('')).toBeNull()
    expect(await pairing.authenticateCookie(`${COOKIE_NAME}=${tampered}`)).toBeNull()
    expect(await pairing.authenticateCookie(`${COOKIE_NAME}=${'0'.repeat(64)}`)).toBeNull()
  })

  it('rejects expired tokens', async () => {
    await pairing.pair(pairing.getPin())
    expect(await pairing.authenticateCookie(null as unknown as string)).toBeNull()

    const result = await pairing.pair(pairing.getPin())
    await expireAllDevices()

    expect(await pairing.authenticateCookie(`${COOKIE_NAME}=${result?.token}`)).toBeNull()
  })

  it('parses only the deck_token cookie name', () => {
    expect(parseCookie(undefined)).toBeNull()
    expect(parseCookie('other=abc')).toBeNull()
    expect(parseCookie(`other=abc; ${COOKIE_NAME}=xyz`)).toBe('xyz')
  })
})

describe('PairingService device management', () => {
  it('lists devices without token hashes', async () => {
    await pairing.pair(pairing.getPin(), 'Phone A')
    await pairing.pair(pairing.getPin(), 'Phone B')

    const devices = await pairing.listDevices()
    expect(devices).toHaveLength(2)
    expect(devices.map((device) => device.name)).toEqual(['Phone A', 'Phone B'])
    for (const device of devices) {
      expect(Object.keys(device)).not.toContain('tokenHash')
    }
  })

  it('revokes a device and immediately invalidates its cookie', async () => {
    const result = await pairing.pair(pairing.getPin(), 'Lost Phone')
    const token = result?.token as string
    const id = result?.device.id as string

    expect(await pairing.authenticateCookie(`${COOKIE_NAME}=${token}`)).not.toBeNull()
    expect(await pairing.revokeDevice(id)).toBe(true)
    expect(await pairing.authenticateCookie(`${COOKIE_NAME}=${token}`)).toBeNull()
    expect(await pairing.revokeDevice(id)).toBe(false)
    expect(await pairing.listDevices()).toHaveLength(0)
  })
})

describe('LAN discovery', () => {
  it('reports a hostname and a set of IPs', () => {
    const info = getLanAddresses()
    expect(info.hostname.length).toBeGreaterThan(0)
    expect(Array.isArray(info.allIps)).toBe(true)
    expect(typeof info.primaryIp).toBe('string')
  })

  it('builds base and pairing URLs', () => {
    const urls = phoneUrls(7420, '123456', {
      primaryIp: '192.168.1.10',
      allIps: ['192.168.1.10'],
      hostname: 'deckpc',
    })

    expect(urls.base).toBe('http://192.168.1.10:7420')
    expect(urls.pairingUrl).toBe('http://192.168.1.10:7420/?pin=123456')
  })

  it('allows loopback, LAN IPs, and hostname variants for WebSocket Origin checks', () => {
    const names = phoneAllowedNames([], {
      primaryIp: '192.168.1.10',
      allIps: ['192.168.1.10', '10.0.0.4'],
      hostname: 'deckpc',
    })

    expect(names).toEqual(
      expect.arrayContaining([
        'localhost',
        '127.0.0.1',
        '[::1]',
        '192.168.1.10',
        '10.0.0.4',
        'deckpc',
        'deckpc.local',
      ]),
    )
  })
})
