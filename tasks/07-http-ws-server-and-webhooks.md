# Task 07: HTTP/WS Server, Webhooks & CLI Entrypoint

- **Task ID**: `07`
- **Phase**: `Phase 2 — Local Agent Server, Security Guards & Pairing`
- **Branch**: `phase-2`
- **Dependencies**: `04`, `05`, `06`
- **TDD Required**: **Yes** (integration tests for HTTP/WS/Webhooks) + **Phase 2 Live Smoke Test**

---

## Goal

Assemble the core `node:http` + `ws` server (`server.ts`), authenticated LAN webhook store (`webhooks.ts`), and CLI entrypoint (`index.ts`) supporting `start`, `pair`, and `help`. **Marks the Phase 2 Review Checkpoint.**

---

## Files to Create / Modify

- `d:\Deck\apps\agent\package.json` (add `ws`, `qrcode-terminal` / `qrcode`, `@types/ws`)
- `d:\Deck\apps\agent\src\webhooks.ts`
- `d:\Deck\apps\agent\src\server.ts`
- `d:\Deck\apps\agent\src\index.ts`
- `d:\Deck\test\server.test.ts`

---

## Detailed Specification

1. **`apps/agent/src/webhooks.ts`**:
   - Stores webhook keys in `~/.deck/webhooks.json` as `{ key, label, secretHash, createdAt }` (SHA-256 of bearer secret).
   - `createWebhook(key, label)` → generates random bearer secret, saves hash, returns `{ key, label, secret }` (secret shown once).
   - `verifyWebhook(key, authHeader)` → validates `Authorization: Bearer <secret>` via `timingSafeEqual`.
   - Stores latest pushed values in memory (`Map<string, { value: string; sub?: string; at: number }>`), capped notification history (last 50).
2. **`apps/agent/src/server.ts`**:
   - Binds `0.0.0.0:7420` (configurable via `DECK_PORT` / `--port`).
   - **Static File Serving**:
     - `/` and `/assets/*` → `apps/deck/dist` (fallback placeholder HTML if not built yet).
     - `/manage` and `/manage/*` → `apps/manage/dist` (localhost-only via `hostAllowed` check!).
   - **Phone Routes**:
     - `POST /api/pair`: reads `{ pin, name }`, checks `PinRateLimiter` (returns `429` with `Retry-After` if limited), calls `PairingService.pair()`, logs failures & rotates PIN if `rotatePin: true`. Sets `Set-Cookie` on `200`.
     - `GET /ws` upgrade: checks `wsOriginAllowed` (`403` if bad/missing `Origin`) and `PairingService.authenticateCookie` (`401` if unauthenticated). On connect, sends `layoutFrames(layout, assets)`, cached `stats`, `media`, `weather`, `pushed`.
   - **LAN Webhook Routes** (accessible from LAN with Bearer secret):
     - `POST /api/push/:key` → verifies `verifyWebhook`, updates pushed value, broadcasts `{ type: "pushed", values }`.
     - `POST /api/notify` → verifies `verifyWebhook` (or `"notify"` key), broadcasts `{ type: "notify", notification }`.
   - **Localhost-Only Management Routes** (must pass `localRequestError()`):
     - `GET /api/hello` → `{ version, port, lanUrls, pin }`
     - `GET /api/layout`, `PUT /api/layout` (saves + broadcasts new `layoutFrames` to all connected phones), `POST /api/layout/undo`
     - `GET /api/devices`, `DELETE /api/devices/:id`
     - `POST /api/pair/pin` (rotates PIN)
     - `GET/POST/DELETE /api/webhooks`
     - `GET /api/apps`, `GET /api/apps/icon` (stubbed empty until Phase 3 `Platform` wired in)
   - **WS Message Handler**:
     - `{ type: "ping" }` → `{ type: "pong" }`
     - `{ type: "action", pageId, itemId }` → looks up `pageId` and `itemId` in current `layout`; if missing or not a button/action, ignores/returns error; never executes client-supplied action payloads. (Dispatches to `onAction` callback, wired in Phase 3).
3. **`apps/agent/src/index.ts`**:
   - Parses `--port <N>` and subcommands (`start` default, `--help`). Prints startup banner with localhost `/manage/` URL, LAN phone URL, 6-digit PIN, and ASCII QR code.

---

## Required Tests (Write First)

- `test/server.test.ts` (ephemeral port `0`, temp `dataDir`):
  - `GET /ws` without cookie → `401`.
  - `GET /ws` with valid cookie but foreign `Origin: http://evil.com` → `403`.
  - `POST /api/pair` with valid PIN → `200` + `Set-Cookie` → subsequent `GET /ws` with cookie & matching `Origin` succeeds and receives `{ type: "layout" }`.
  - 6th bad `POST /api/pair` within 1 minute → `429`.
  - `GET /api/layout` with `Host: 192.168.1.50:PORT` → `403`.
  - `PUT /api/layout` on `localhost` without `x-deck: 1` → `403`; with `x-deck: 1` → `200` and connected WS client receives updated layout.
  - `POST /api/push/temp` without Bearer secret → `401`; with valid Bearer secret → `200` and WS client receives `{ type: "pushed" }`.
  - WS `{ type: "action", pageId: "bad", itemId: "bad" }` or inline `{ type: "action", action: { type: "shell", command: "whoami" } }` does not invoke `onAction`.

---

## Verification Commands

```powershell
npm install
npm run typecheck
npm test
# Phase 2 Live Smoke Test:
node apps/agent/src/index.ts --port 7429
# In another terminal: verify localhost /api/hello returns 200, and 127.0.0.1 /manage/ or /api/layout rejects without x-deck header
```

---

## Acceptance Criteria

- [ ] All `test/server.test.ts` security & protocol tests pass.
- [ ] Phase 2 Live Smoke Test passes (agent starts, prints QR + PIN, responds on `:7429`).
- [ ] `STATUS.md` updated (`Phase 2` complete) and committed atomically to `phase-2`.
- [ ] **Phase 2 Checkpoint**: Present Phase 2 summary & test results to the user and wait for approval before merging `phase-2` → `main`.

---

## Pitfalls to Avoid

- Bind `http.Server` with `server.listen(port, "0.0.0.0")` in production, and use `port: 0` in tests so parallel test runs never collide.
- Close all WS clients and `http.Server` cleanly in `afterEach` so Vitest exits without hanging.
