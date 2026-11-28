# Task 12: Deck App Shell, Legacy Vite & WS Client

- **Task ID**: `12`
- **Phase**: `Phase 4 — Phone Touch Panel (Preact + Legacy Vite)`
- **Branch**: `phase-4` (create from `main` after Phase 3 merge: `git checkout -b phase-4`)
- **Dependencies**: `03`, `07`
- **TDD Required**: **Yes** (for `client.ts` chunked asset assembly & reconnect state machine)

---

## Goal

Scaffold `apps/deck` using **Preact + Vite + `@vitejs/plugin-legacy`** targeting old mobile browsers (`safari >= 12, chrome >= 60`), add the PWA manifest, and implement the auto-reconnecting WebSocket client with chunked `assets` reassembly.

---

## Files to Create / Modify

- `d:\Deck\package.json` (add `apps/deck` to `typecheck` and `build` scripts)
- `d:\Deck\apps\deck\package.json`
- `d:\Deck\apps\deck\tsconfig.json`
- `d:\Deck\apps\deck\vite.config.ts`
- `d:\Deck\apps\deck\index.html`
- `d:\Deck\apps\deck\public\manifest.webmanifest`
- `d:\Deck\apps\deck\src\main.tsx`
- `d:\Deck\apps\deck\src\client.ts`
- `d:\Deck\test\deck-client.test.ts`

---

## Detailed Specification

1. **Vite & Legacy Target (`apps/deck/vite.config.ts`)**:
   - Uses `@preact/preset-vite` and `@vitejs/plugin-legacy({ targets: ["safari >= 12", "chrome >= 60"] })`.
   - Dev server proxies `/api` and `/ws` (ws: true) to `http://127.0.0.1:7420`.
2. **PWA Manifest (`public/manifest.webmanifest` & `index.html`)**:
   - `display: "standalone"`, `name: "Deck"`, `short_name: "Deck"`, `apple-mobile-web-app-capable` meta tag, `viewport-fit=cover`, `user-scalable=no`.
3. **WS Client (`apps/deck/src/client.ts`)**:
   - Pure frame reducer (`reduceServerMessage(state, msg)`) separated from WebSocket transport so it can be unit-tested cleanly:
     - Accumulates `{ type: "assets", assets }` chunks into a staging map.
     - When `{ type: "layout", layout, assets?, assetParts? }` arrives: merges inline `assets` or commits the staged chunks once `receivedParts >= assetParts`, then clears staging buffer.
     - Updates `stats`, `media`, `weather`, `pushed`, `notifications`, `processes` slices.
     - Handles `{ type: "reload" }` by calling `window.location.reload()`.
   - Reconnect loop with exponential backoff (`500ms` → `1s` → `2s` → max `10s`) and heartbeat `ping` every `25s`.
   - `sendAction(pageId, itemId)` sends **only** `{ type: "action", pageId, itemId }`.
   - `sendControl(pageId, itemId, control, value?)` sends `{ type: "control", pageId, itemId, control, value }`.
   - `pair(pin, name)` calls `POST /api/pair` with `credentials: "same-origin"`; on `401` on `/ws`, transitions client state to `"unpaired"`.

---

## Required Tests (Write First)

- `test/deck-client.test.ts`:
  - `reduceServerMessage` correctly assembles 3 `{ type: "assets" }` chunks followed by `{ type: "layout", assetParts: 3 }` without dropping keys.
  - Inline `{ type: "layout", layout, assets }` replaces previous assets cleanly.
  - Updates `stats`, `media`, `pushed`, and appends `notify` toast queue (bounded).

---

## Verification Commands

```powershell
npm install
npm run typecheck
npm test
npm run build -w @deck/deck
```

---

## Acceptance Criteria

- [ ] `apps/deck` builds both modern and legacy ES5-compatible bundles (`dist/assets/*-legacy-*.js`).
- [ ] `deck-client.test.ts` written first and passing.
- [ ] `npm run typecheck` and `npm test` pass.
- [ ] `STATUS.md` updated and committed atomically to `phase-4`.

---

## Pitfalls to Avoid

- Avoid modern JS syntax in `apps/deck` dependencies that Vite legacy fails to transpile; test `npm run build -w @deck/deck` right away.
- Do not use CSS features unsupported in Safari 12 without fallbacks (e.g., avoid CSS `gap` on flex without grid fallback, or test flex spacing carefully; CSS Grid `grid-gap` works in Safari 12).
