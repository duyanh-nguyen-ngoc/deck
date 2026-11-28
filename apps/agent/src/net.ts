/**
 * LAN address discovery for phone pairing URLs and WebSocket Origin checks.
 */

import * as os from 'node:os'

export type LanInfo = {
  primaryIp: string
  allIps: string[]
  hostname: string
}

function lanPriority(ip: string): number {
  if (ip.startsWith('192.168.')) return 0
  if (ip.startsWith('10.')) return 1
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2
  return 3
}

/** Collects non-internal IPv4 addresses, preferring private LAN ranges. */
export function getLanAddresses(): LanInfo {
  const ips: string[] = []

  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && !address.internal) {
        ips.push(address.address)
      }
    }
  }

  ips.sort((left, right) => lanPriority(left) - lanPriority(right) || left.localeCompare(right))

  return {
    primaryIp: ips[0] ?? '127.0.0.1',
    allIps: ips,
    hostname: os.hostname(),
  }
}

export type PhoneUrls = {
  base: string
  pairingUrl: string
}

export function phoneUrls(port: number, pin: string, info: LanInfo = getLanAddresses()): PhoneUrls {
  const base = `http://${info.primaryIp}:${port}`
  return { base, pairingUrl: `${base}/?pin=${pin}` }
}

/** Hosts accepted as a WebSocket `Origin` by a phone or a local browser. */
export function phoneAllowedNames(
  extraExact: string[] = [],
  info: LanInfo = getLanAddresses(),
): string[] {
  const names = ['localhost', '127.0.0.1', '[::1]', ...info.allIps, info.hostname, `${info.hostname}.local`, ...extraExact]
  return [...new Set(names)]
}
