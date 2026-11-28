import { describe, expect, it } from 'vitest'

import { PinRateLimiter } from '../apps/agent/src/ratelimit.ts'

const START = 1_000_000

describe('PinRateLimiter', () => {
  it('allows five failures from one IP then blocks with a retry hint', () => {
    const limiter = PinRateLimiter()
    const ip = '192.168.1.20'

    for (let i = 0; i < 5; i += 1) {
      expect(limiter.check(ip, START)).toEqual({ allowed: true })
      expect(limiter.recordFailure(ip, START + i)).toEqual({ rotatePin: false })
    }

    const blocked = limiter.check(ip, START + 4)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSec).toBeGreaterThan(0)
  })

  it('forgets failures once the sliding window elapses', () => {
    const limiter = PinRateLimiter()
    const ip = '10.0.0.2'

    for (let i = 0; i < 5; i += 1) limiter.recordFailure(ip, START + i)
    expect(limiter.check(ip, START + 10).allowed).toBe(false)
    expect(limiter.check(ip, START + 60_000).allowed).toBe(true)
  })

  it('tracks IPs independently and clears an IP on success', () => {
    const limiter = PinRateLimiter()

    for (let i = 0; i < 5; i += 1) limiter.recordFailure('10.0.0.3', START + i)
    expect(limiter.check('10.0.0.3', START).allowed).toBe(false)
    expect(limiter.check('10.0.0.4', START).allowed).toBe(true)

    limiter.recordSuccess('10.0.0.3')
    expect(limiter.check('10.0.0.3', START).allowed).toBe(true)
  })

  it('rotates the PIN on the 20th global failure and resets the counter', () => {
    const limiter = PinRateLimiter()

    for (let ipIndex = 0; ipIndex < 4; ipIndex += 1) {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const result = limiter.recordFailure(`10.1.0.${ipIndex + 1}`, START + attempt)
        const isTwentieth = ipIndex === 3 && attempt === 4
        expect(result.rotatePin, `failure ${ipIndex * 5 + attempt + 1}`).toBe(isTwentieth)
      }
    }

    // The global counter reset, so the next failure does not rotate again.
    expect(limiter.recordFailure('10.1.0.9', START).rotatePin).toBe(false)
  })

  it('supports custom thresholds', () => {
    const limiter = PinRateLimiter({ maxPerIpPerMinute: 1, maxGlobalFailures: 2, windowMs: 1000 })

    expect(limiter.check('ip-a', 0).allowed).toBe(true)
    limiter.recordFailure('ip-a', 0)
    expect(limiter.check('ip-a', 0).allowed).toBe(false)
    expect(limiter.check('ip-a', 1000).allowed).toBe(true)
    expect(limiter.recordFailure('ip-b', 0).rotatePin).toBe(true)
    expect(limiter.recordFailure('ip-c', 0).rotatePin).toBe(false)
  })

  it('never mutates state when checking', () => {
    const limiter = PinRateLimiter()
    limiter.recordFailure('ip', START)

    for (let i = 0; i < 10; i += 1) expect(limiter.check('ip', START).allowed).toBe(true)
    expect(limiter.recordFailure('ip', START).rotatePin).toBe(false)
  })
})
