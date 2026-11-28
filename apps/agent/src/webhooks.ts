/**
 * Token-authenticated LAN webhooks and pushed values.
 *
 * Secrets are generated server-side, shown once, and stored only as SHA-256
 * hashes. Pushed values and notifications are kept in memory and broadcast to
 * connected phones by the server.
 */

import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'

import type { Notification, PushValue } from '@deck/shared'
import { writeJsonAtomic } from './config.ts'
import { hashToken, safeEqualHex } from './pairing.ts'

export const NOTIFICATION_HISTORY_LIMIT = 50

export type WebhookRecord = {
  key: string
  label: string
  secretHash: string
  createdAt: string
}

export type WebhookSummary = {
  key: string
  label: string
  createdAt: string
}

export type CreatedWebhook = {
  key: string
  label: string
  secret: string
}

const KEY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

export class WebhookStore {
  private readonly filePath: string
  private readonly values = new Map<string, PushValue>()
  private readonly notifications: Notification[] = []

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'webhooks.json')
  }

  async createWebhook(key: string, label = key): Promise<CreatedWebhook> {
    if (!KEY_PATTERN.test(key)) {
      throw new Error('webhook key must be 1-64 letters, digits, underscores, or hyphens')
    }

    const secret = randomBytes(32).toString('hex')
    const records = (await this.read()).filter((record) => record.key !== key)
    records.push({
      key,
      label,
      secretHash: hashToken(secret),
      createdAt: new Date().toISOString(),
    })
    await writeJsonAtomic(this.filePath, records)

    return { key, label, secret }
  }

  async verifyWebhook(key: string, authorization: string | undefined): Promise<boolean> {
    if (typeof authorization !== 'string') return false
    if (!authorization.startsWith('Bearer ')) return false

    const secret = authorization.slice('Bearer '.length).trim()
    if (secret.length === 0) return false

    const record = (await this.read()).find((candidate) => candidate.key === key)
    return record !== undefined && safeEqualHex(record.secretHash, hashToken(secret))
  }

  async listWebhooks(): Promise<WebhookSummary[]> {
    return (await this.read()).map(({ key, label, createdAt }) => ({ key, label, createdAt }))
  }

  async deleteWebhook(key: string): Promise<boolean> {
    const records = await this.read()
    const remaining = records.filter((record) => record.key !== key)
    if (remaining.length === records.length) return false

    await writeJsonAtomic(this.filePath, remaining)
    this.values.delete(key)
    return true
  }

  setPush(key: string, value: string, sub?: string): PushValue {
    const entry: PushValue = { value, at: Date.now() }
    if (sub !== undefined) entry.sub = sub
    this.values.set(key, entry)
    return entry
  }

  getPushedValues(): Record<string, PushValue | null> {
    return Object.fromEntries(this.values.entries())
  }

  addNotification(input: {
    title: string
    body?: string
    level?: Notification['level']
  }): Notification {
    const notification: Notification = {
      id: randomBytes(8).toString('hex'),
      title: input.title,
      at: Date.now(),
    }
    if (input.body !== undefined) notification.body = input.body
    if (input.level !== undefined) notification.level = input.level

    this.notifications.push(notification)
    while (this.notifications.length > NOTIFICATION_HISTORY_LIMIT) {
      this.notifications.shift()
    }
    return notification
  }

  getNotifications(): Notification[] {
    return [...this.notifications]
  }

  private async read(): Promise<WebhookRecord[]> {
    try {
      const parsed: unknown = JSON.parse(await fs.readFile(this.filePath, 'utf8'))
      if (!Array.isArray(parsed)) throw new Error('webhooks.json must contain an array')
      return parsed as WebhookRecord[]
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
  }
}
