# Task 06: Pairing Auth & LAN Discovery

- **Task ID**: `06`
- **Phase**: `Phase 2 — Local Agent Server, Security Guards & Pairing`
- **Branch**: `phase-2`
- **Dependencies**: `04`, `05`
- **TDD Required**: **Yes**

---

## Goal

Implement 6-digit PIN pairing, SHA-256 token hashing, `HttpOnly; SameSite=Lax` cookie management, `devices.json` persistence, and LAN IPv4/QR discovery.

---

## Files to Create / Modify

- `d:\Deck\apps\agent\src\pairing.ts`
- `d:\Deck\apps\agent\src\net.ts`
- `d:\Deck\test\pairing.test.ts`

---

## Detailed Specification

1. **`apps/agent/src/pairing.ts`**:
   - Cookie name: `deck_token`.
   - `Device`: `{ id: string; name: string; tokenHash: string; createdAt: string; expiresAt: string; lastSeenAt?: string }`.
   - `PairingService(dataDir: string)`:
     - Generates a cryptographic 6-digit PIN (`crypto.randomInt(100000, 1000000).toString()`) on startup.
     - `getPin()` / `rotatePin()`: returns or rotates the active PIN.
     - `pair(pin: string, deviceName?: string)`: constant-time comparison (`crypto.timingSafeEqual`) of `pin` against active PIN. On match, generates 32-byte hex token, stores only `sha256(token)` in `devices.json` (with 90-day expiry, atomic write), returns `{ token, device }` and cookie header `deck_token=<token>; HttpOnly; SameSite=Lax; Path=/; Max-Age=7776000`.
     - `authenticateCookie(cookieHeader: string | undefined)`: parses `deck_token`, hashes it, compares against `devices.json` using `crypto.timingSafeEqual` (checking expiry), returns `Device | null`.
     - `listDevices()`: returns sanitized device summaries (never `tokenHash`).
     - `revokeDevice(id: string)`: removes device from `devices.json`.
2. **`apps/agent/src/net.ts`**:
   - `getLanAddresses()`: inspects `os.networkInterfaces()` for non-internal IPv4 addresses, prioritizes private LAN ranges (`192.168.*`, `10.*`, `172.16-31.*`), and returns `{ primaryIp, allIps, hostname }`.
   - `phoneUrls(port, pin)`: returns base URL (`http://<primaryIp>:<port>`) and pairing URL (`http://<primaryIp>:<port>/?pin=<pin>`).
   - `phoneAllowedNames(extraExact?: string[])`: returns `localhost`, `127.0.0.1`, `[::1]`, all LAN IPv4s, `<hostname>`, `<hostname>.local`.

---

## Required Tests (Write First)

- `test/pairing.test.ts` (using temp `dataDir`):
  - Pairing with wrong PIN returns `null`; pairing with valid PIN returns token + persists hashed token (raw token never appears in `devices.json`).
  - `authenticateCookie` succeeds for valid cookie, rejects tampered/missing/expired tokens.
  - `rotatePin()` invalidates the previous PIN immediately.
  - `revokeDevice(id)` removes the device and immediately invalidates its cookie.

---

## Verification Commands

```powershell
npm run typecheck
npm test
```

---

## Acceptance Criteria

- [ ] Raw device tokens are never persisted to `devices.json` (only SHA-256 hashes).
- [ ] Cookie comparison and PIN comparison use `crypto.timingSafeEqual`.
- [ ] All pairing tests pass cleanly.
- [ ] `STATUS.md` updated and committed atomically to `phase-2`.

---

## Pitfalls to Avoid

- `crypto.timingSafeEqual` throws if buffer lengths differ — always compare fixed-length SHA-256 digests or check length equality first.
- Do not set `Secure` on the cookie when serving plain HTTP on LAN (`http://192.168.x.x:7420`), or mobile browsers will silently drop the cookie.
