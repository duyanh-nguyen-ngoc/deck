/**
 * Request guards for the local agent.
 *
 * Management APIs are reachable only from the loopback interfaces on the
 * agent port. WebSocket upgrades require a paired cookie (checked elsewhere)
 * plus an `Origin` that matches the request `Host`, which blocks cross-site
 * WebSocket hijacking from a page on another origin.
 */

export const CSRF_HEADER = 'x-deck'
export const CSRF_VALUE = '1'
export const LOCAL_NAMES = ['localhost', '127.0.0.1', '[::1]'] as const

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export type Authority = {
  host: string
  port: number
}

export type HeaderBag = Record<string, string | string[] | undefined>

/** Parses `host[:port]`, including bracketed IPv6 hosts. */
export function parseAuthority(raw: string | undefined): Authority | null {
  if (raw === undefined) return null

  const value = raw.trim()
  if (value.length === 0) return null

  let host: string
  let portText: string | undefined

  if (value.startsWith('[')) {
    const end = value.indexOf(']')
    if (end === -1) return null
    host = value.slice(0, end + 1).toLowerCase()
    const remainder = value.slice(end + 1)
    if (remainder.startsWith(':')) portText = remainder.slice(1)
    else if (remainder.length > 0) return null
  } else {
    const colon = value.lastIndexOf(':')
    if (colon >= 0) {
      host = value.slice(0, colon).toLowerCase()
      portText = value.slice(colon + 1)
    } else {
      host = value.toLowerCase()
    }
    if (host.includes(':')) return null
  }

  if (host.length === 0) return null

  const port = portText === undefined ? 80 : Number(portText)
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null

  return { host, port }
}

/** Parses an HTTP origin into its authority, rejecting `null`/HTTPS/paths. */
export function parseHttpOrigin(origin: string | undefined): Authority | null {
  if (origin === undefined || origin !== origin.trim() || origin === 'null') return null
  if (!origin.startsWith('http://')) return null

  const remainder = origin.slice('http://'.length)
  if (remainder.length === 0 || remainder.includes('/') || remainder.includes('@')) return null

  return parseAuthority(remainder)
}

function authorityAllowed(
  authority: Authority | null,
  port: number,
  allowedNames: readonly string[],
): boolean {
  if (authority === null || authority.port !== port) return false
  return allowedNames.some((name) => name.toLowerCase() === authority.host)
}

/** Exact hostname + port check; blocks DNS rebinding and wrong-port requests. */
export function hostAllowed(
  host: string | undefined,
  port: number,
  allowedNames: readonly string[] = LOCAL_NAMES,
): boolean {
  return authorityAllowed(parseAuthority(host), port, allowedNames)
}

/**
 * A missing Origin is allowed for CLI clients; a present one must match an
 * allowed name and the exact agent port.
 */
export function originAllowed(
  origin: string | undefined,
  port: number,
  allowedNames: readonly string[] = LOCAL_NAMES,
): boolean {
  if (origin === undefined) return true
  return authorityAllowed(parseHttpOrigin(origin), port, allowedNames)
}

function headerValue(headers: HeaderBag, name: string): string | undefined {
  const wanted = name.toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== wanted) continue
    if (Array.isArray(value)) return value[0]
    return value
  }
  return undefined
}

export type LocalRequest = {
  port: number
  method: string
  headers: HeaderBag
  /** Upload routes do not require a JSON content type, but still need CSRF. */
  upload?: boolean
}

/** Returns a rejection reason for a management request, or `null` when safe. */
export function localRequestError({ port, method, headers, upload }: LocalRequest): string | null {
  const host = headerValue(headers, 'host')
  if (!hostAllowed(host, port)) {
    return `Forbidden: Host must be a local interface on port ${port}`
  }

  const origin = headerValue(headers, 'origin')
  if (!originAllowed(origin, port)) {
    return `Forbidden: Origin does not match http://<local-host>:${port}`
  }

  if (MUTATING_METHODS.has(method.toUpperCase())) {
    if (headerValue(headers, CSRF_HEADER) !== CSRF_VALUE) {
      return `Forbidden: missing ${CSRF_HEADER}: ${CSRF_VALUE} CSRF header`
    }

    if (upload !== true) {
      const contentType = headerValue(headers, 'content-type') ?? ''
      if (!contentType.toLowerCase().startsWith('application/json')) {
        return 'Forbidden: Content-Type must be application/json'
      }
    }
  }

  return null
}

export type WsOriginCheck = {
  origin: string | undefined
  host: string | undefined
  port: number
  allowedPhoneNames: readonly string[]
}

/**
 * WebSocket upgrade guard. Unlike HTTP requests, a browser always sends an
 * `Origin` here, so a missing or foreign Origin is always rejected.
 */
export function wsOriginAllowed({
  origin,
  host,
  port,
  allowedPhoneNames,
}: WsOriginCheck): boolean {
  const fromOrigin = parseHttpOrigin(origin)
  const fromHost = parseAuthority(host)

  if (fromOrigin === null || fromHost === null) return false
  if (fromOrigin.host !== fromHost.host) return false
  if (fromOrigin.port !== port || fromHost.port !== port) return false

  return authorityAllowed(fromOrigin, port, allowedPhoneNames)
}
