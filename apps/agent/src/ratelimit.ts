/**
 * Sliding-window rate limiter for PIN pairing attempts.
 *
 * `now` is injectable so tests never need to sleep. Each IP gets its own
 * window; a separate global counter triggers PIN rotation after too many
 * failures from anywhere.
 */

export type RateLimitResult = {
  allowed: boolean
  retryAfterSec?: number
}

export type PinRateLimiterOptions = {
  maxPerIpPerMinute?: number
  maxGlobalFailures?: number
  windowMs?: number
}

export type PinRateLimiter = {
  check(ip: string, now?: number): RateLimitResult
  recordFailure(ip: string, now?: number): { rotatePin: boolean }
  recordSuccess(ip: string): void
}

export function PinRateLimiter(options: PinRateLimiterOptions = {}): PinRateLimiter {
  const maxPerIp = options.maxPerIpPerMinute ?? 5
  const maxGlobalFailures = options.maxGlobalFailures ?? 20
  const windowMs = options.windowMs ?? 60_000

  const failures = new Map<string, number[]>()
  let globalFailures = 0

  function recent(ip: string, now: number): number[] {
    const timestamps = (failures.get(ip) ?? []).filter((at) => now - at < windowMs)
    if (timestamps.length > 0) failures.set(ip, timestamps)
    else failures.delete(ip)
    return timestamps
  }

  return {
    check(ip, now = Date.now()) {
      const timestamps = recent(ip, now)
      if (timestamps.length < maxPerIp) return { allowed: true }

      const oldest = timestamps[0] as number
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
      }
    },

    recordFailure(ip, now = Date.now()) {
      const timestamps = recent(ip, now)
      timestamps.push(now)
      failures.set(ip, timestamps)
      globalFailures += 1

      if (globalFailures >= maxGlobalFailures) {
        globalFailures = 0
        return { rotatePin: true }
      }
      return { rotatePin: false }
    },

    recordSuccess(ip) {
      failures.delete(ip)
    },
  }
}
