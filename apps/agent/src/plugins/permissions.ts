/**
 * Permission primitives shared by the no-code runtime and the code-plugin
 * host. The agent is the only place that decides whether a call is allowed.
 */

import type { PluginPermissions } from './manifest.ts'

export class PermissionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PermissionError'
  }
}

const ALLOWED_SCHEMES = new Set(['http:', 'https:', 'ws:', 'wss:'])

/**
 * True when a URL's hostname (or exact ws origin) appears in the granted list.
 * Network grants are never inferred from a manifest — only from an explicit
 * user grant through `/api/plugins/:id/grant`.
 */
export function hostAllowed(urlString: string, grantedNetwork: readonly string[]): boolean {
  if (!Array.isArray(grantedNetwork) || grantedNetwork.length === 0) return false

  let url: URL
  try {
    url = new URL(urlString)
  } catch {
    return false
  }

  if (!ALLOWED_SCHEMES.has(url.protocol)) return false
  if (url.username.length > 0 || url.password.length > 0) return false

  const hostname = url.hostname.toLowerCase().replace(/^\[/, '').replace(/\]$/, '')

  for (const rawEntry of grantedNetwork) {
    if (typeof rawEntry !== 'string') continue
    const entry = rawEntry.trim().toLowerCase()
    if (entry.length === 0) continue

    if (entry.startsWith('ws://') || entry.startsWith('wss://')) {
      const expectedProtocol = entry.startsWith('wss://') ? 'wss:' : 'ws:'
      let expectedHost = entry.slice(entry.indexOf('://') + 3)
      try {
        expectedHost = new URL(entry).host
      } catch {
        continue
      }
      if (url.protocol === expectedProtocol && url.host.toLowerCase() === expectedHost.toLowerCase()) return true
      continue
    }

    if (entry.startsWith('*.')) {
      const suffix = entry.slice(2)
      if (suffix.length > 0 && hostname.endsWith(`.${suffix}`)) return true
    } else if (hostname === entry) {
      return true
    }
  }

  return false
}

export function assertPermission(
  granted: PluginPermissions | null,
  key: 'shell' | 'keyboard' | 'storage' | 'notify',
): void {
  if (granted === null || granted[key] !== true) {
    throw new PermissionError(`Missing ${key} permission`)
  }
}
