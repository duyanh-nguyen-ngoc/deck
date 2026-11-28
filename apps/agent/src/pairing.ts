/**
 * Phone pairing and token authentication.
 *
 * Only SHA-256 hashes of device tokens are persisted. Every comparison uses
 * `crypto.timingSafeEqual` on fixed-length digests so an attacker cannot learn
 * a secret through response timing.
 */

import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'

import { writeJsonAtomic } from './config.ts'

export const COOKIE_NAME = 'deck_token'
export const DEVICE_TTL_SECONDS = 90 * 24 * 60 * 60

export type Device = {
  id: string
  name: string
  tokenHash: string
  createdAt: string
  expiresAt: string
  lastSeenAt?: string
}

export type DeviceSummary = Omit<Device, 'tokenHash'>

export type PairResult = {
  token: string
  device: Device
  cookieHeader: string
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** Constant-time comparison of two SHA-256 hex digests. */
export function safeEqualHex(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false

  const left = Buffer.from(a, 'hex')
  const right = Buffer.from(b, 'hex')
  if (left.length !== 32 || right.length !== 32) return false

  return timingSafeEqual(left, right)
}

function pinEquals(candidate: string, expected: string): boolean {
  const left = Buffer.from(candidate)
  const right = Buffer.from(expected)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

/** Extracts `deck_token` from a Cookie header without exposing other values. */
export function parseCookie(cookieHeader: string | undefined): string | null {
  if (typeof cookieHeader !== 'string') return null

  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=')
    if (separator === -1) continue
    if (part.slice(0, separator).trim() !== COOKIE_NAME) continue
    return part.slice(separator + 1).trim()
  }

  return null
}

function generatePin(): string {
  return randomInt(100000, 1000000).toString()
}

export class PairingService {
  private readonly dataDir: string
  private readonly devicesPath: string
  private pin = generatePin()

  constructor(dataDir: string) {
    this.dataDir = dataDir
    this.devicesPath = path.join(dataDir, 'devices.json')
  }

  getPin(): string {
    return this.pin
  }

  rotatePin(): string {
    this.pin = generatePin()
    return this.pin
  }

  /** Exchanges a valid six digit PIN for a paired device token. */
  async pair(pin: string, deviceName = 'Phone'): Promise<PairResult | null> {
    if (!pinEquals(pin, this.pin)) return null

    const token = randomBytes(32).toString('hex')
    const now = new Date()
    const device: Device = {
      id: randomUUID(),
      name: deviceName,
      tokenHash: hashToken(token),
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + DEVICE_TTL_SECONDS * 1000).toISOString(),
    }

    const devices = await this.readDevices()
    devices.push(device)
    await writeJsonAtomic(this.devicesPath, devices)

    return {
      token,
      device,
      cookieHeader: `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${DEVICE_TTL_SECONDS}`,
    }
  }

  /** Resolves a paired, unexpired device from a browser Cookie header. */
  async authenticateCookie(cookieHeader: string | undefined): Promise<Device | null> {
    const token = parseCookie(cookieHeader)
    if (token === null) return null

    const tokenHash = hashToken(token)
    const now = Date.now()
    const device = (await this.readDevices()).find(
      (candidate) =>
        safeEqualHex(candidate.tokenHash, tokenHash) &&
        Number.isFinite(Date.parse(candidate.expiresAt)) &&
        Date.parse(candidate.expiresAt) > now,
    )

    return device ?? null
  }

  summary(device: Device): DeviceSummary {
    const summary: DeviceSummary = {
      id: device.id,
      name: device.name,
      createdAt: device.createdAt,
      expiresAt: device.expiresAt,
    }
    if (device.lastSeenAt !== undefined) summary.lastSeenAt = device.lastSeenAt
    return summary
  }

  async listDevices(): Promise<DeviceSummary[]> {
    return (await this.readDevices()).map((device) => this.summary(device))
  }

  async revokeDevice(id: string): Promise<boolean> {
    const devices = await this.readDevices()
    const remaining = devices.filter((device) => device.id !== id)
    if (remaining.length === devices.length) return false

    await writeJsonAtomic(this.devicesPath, remaining)
    return true
  }

  private async readDevices(): Promise<Device[]> {
    try {
      const raw = await fs.readFile(this.devicesPath, 'utf8')
      const parsed: unknown = JSON.parse(raw)
      if (!Array.isArray(parsed)) throw new Error('devices.json must contain an array')
      return parsed as Device[]
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
  }
}
