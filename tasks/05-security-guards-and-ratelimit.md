# Task 05: Security Guards & PIN Rate Limiter

- **Task ID**: `05`
- **Phase**: `Phase 2 — Local Agent Server, Security Guards & Pairing`
- **Branch**: `phase-2`
- **Dependencies**: `04`
- **TDD Required**: **Yes**

---

## Goal

Implement strict localhost/DNS-rebinding/CSRF protection (`guard.ts`), WebSocket `Origin` validation, and per-IP + global PIN brute-force rate limiting (`ratelimit.ts`).

---

## Files to Create / Modify

- `d:\Deck\apps\agent\src\guard.ts`
- `d:\Deck\apps\agent\src\ratelimit.ts`
- `d:\Deck\test\guard.test.ts`
- `d:\Deck\test\ratelimit.test.ts`

---

## Detailed Specification

1. **`apps/agent/src/guard.ts`**:
   - `CSRF_HEADER = "x-deck"`, `CSRF_VALUE = "1"`.
   - `LOCAL_NAMES = ["localhost", "127.0.0.1", "[::1]"]`.
   - `parseAuthority(raw)`: parses `host[:port]` (IPv4, hostname, or bracketed IPv6 `[::1]:7420`), defaulting port to `80`.
   - `hostAllowed(host, port, allowedNames)`: verifies exact lowercase hostname match and exact port match (blocks DNS rebinding like `evil.com:7420` or `localhost:9999`).
   - `originAllowed(origin, port, allowedNames)`: if `origin` is `undefined`, returns `true` (non-browser CLI/curl); if present, must be `http://<allowed-name>:<port>` (rejects `"null"`, `https://`, or foreign domains).
   - `localRequestError({ port, method, headers, upload })`: returns an error string or `null` for localhost-only routes. For mutating methods (`POST`, `PUT`, `PATCH`, `DELETE`), requires `x-deck: 1` and `application/json` content-type (unless `upload: true`).
   - `wsOriginAllowed({ origin, host, port, allowedPhoneNames })`: for `/ws` WebSocket upgrades, `Origin` **must be present** and match `http://<allowedPhoneName>:<port>` (and match the request `Host` authority) to prevent cross-site WebSocket hijacking (CSWSH).
2. **`apps/agent/src/ratelimit.ts`**:
   - `PinRateLimiter({ maxPerIpPerMinute = 5, maxGlobalFailures = 20, windowMs = 60_000 })`:
     - `check(ip, now)`: returns `{ allowed: boolean; retryAfterSec?: number }`.
     - `recordFailure(ip, now)`: increments per-IP sliding window and global failure counter; returns `{ rotatePin: boolean }`. When global failures reach `20`, resets global counter and returns `rotatePin: true`.
     - `recordSuccess(ip)`: clears per-IP failure timestamps for that IP.

---

## Required Tests (Write First)

- `test/guard.test.ts`:
  - `localRequestError` allows `GET` from `localhost:7420` and `127.0.0.1:7420` and `[::1]:7420`.
  - Rejects `Host: 192.168.1.50:7420` (LAN IP cannot call management APIs) and `Host: evil.com:7420` (DNS rebinding).
  - Rejects `Origin: http://evil.com:7420` and `Origin: null`.
  - Rejects `POST` without `x-deck: 1` or without `Content-Type: application/json`.
  - `wsOriginAllowed` rejects missing `Origin`, foreign `Origin`, or mismatched `Host`/`Origin`; allows matching `http://192.168.1.10:7420`.
- `test/ratelimit.test.ts`:
  - Allows 5 failures from same IP within 60s, blocks 6th with `allowed: false` and `retryAfterSec > 0`.
  - Resets after `windowMs` elapses.
  - Triggers `rotatePin: true` on the 20th global failure across multiple IPs.

---

## Verification Commands

```powershell
npm run typecheck
npm test
```

---

## Acceptance Criteria

- [ ] All guard and rate-limiter tests written first and passing.
- [ ] Zero bypasses for `Origin: null`, missing `Origin` on `/ws`, or missing `x-deck: 1` on mutations.
- [ ] `STATUS.md` updated and committed atomically to `phase-2`.

---

## Pitfalls to Avoid

- Do not use `Date.now()` directly without an optional `now` parameter in `PinRateLimiter` — injecting `now` keeps tests deterministic without `sleep`.
