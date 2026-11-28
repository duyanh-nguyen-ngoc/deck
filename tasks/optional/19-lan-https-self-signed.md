# Optional Task 19: Self-Signed LAN HTTPS (Deferred)

- **Task ID**: `19`
- **Phase**: `Optional / v2`
- **Status**: `deferred` (do not execute unless explicitly requested by user)
- **Dependencies**: `18`

---

## Goal

Optionally serve the agent over HTTPS on the LAN using a locally generated CA and leaf certificate (`~/.deck/certs/`) with SANs for the machine's LAN IPs and `<hostname>.local`, unlocking `navigator.wakeLock`, service workers, and full PWA install on mobile browsers.

---

## Scope Outline

1. Generate a local Root CA (`rootCA.pem`) and leaf cert (`server.pem` + `server-key.pem`) using Node `crypto` or `openssl` if present.
2. Expose `GET /ca.crt` (localhost or paired) + QR code in `/manage/` so the user can install & trust the Root CA on iOS/Android.
3. Support `--https` flag on `apps/agent` to start `https.createServer` + `wss://` (and update `guard.ts` `wsOriginAllowed` to accept `https://` origins).
