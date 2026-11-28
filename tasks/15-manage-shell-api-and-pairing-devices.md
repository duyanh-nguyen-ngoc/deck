# Task 15: Manage Shell, API Client, Pairing & Webhooks UI

- **Task ID**: `15`
- **Phase**: `Phase 5 — Desktop Management UI (React 19 + Tailwind v4)`
- **Branch**: `phase-5` (create from `main` after Phase 4 merge: `git checkout -b phase-5`)
- **Dependencies**: `07`, `14`
- **TDD Required**: No

---

## Goal

Scaffold `apps/manage` with **React 19 + Tailwind CSS v4 + Vite**, implement the CSRF-authenticated `api.ts` client (`x-deck: 1`), main sidebar shell (`App.tsx`), QR/PIN Pairing & Devices view, and Webhook secrets manager.

---

## Files to Create / Modify

- `d:\Deck\package.json` (add `apps/manage` to `typecheck` and `build` scripts)
- `d:\Deck\apps\manage\package.json`
- `d:\Deck\apps\manage\tsconfig.json`
- `d:\Deck\apps\manage\vite.config.ts` (base: `"/manage/"`, proxy `/api` to `http://127.0.0.1:7420`)
- `d:\Deck\apps\manage\index.html`
- `d:\Deck\apps\manage\src\main.tsx`
- `d:\Deck\apps\manage\src\index.css`
- `d:\Deck\apps\manage\src\api.ts`
- `d:\Deck\apps\manage\src\App.tsx`
- `d:\Deck\apps\manage\src\components\PairingModal.tsx`
- `d:\Deck\apps\manage\src\components\WebhooksPanel.tsx`

---

## Detailed Specification

1. **`apps/manage/src/api.ts`**:
   - Automatically attaches `"x-deck": "1"` and `"Content-Type": "application/json"` on `POST`/`PUT`/`DELETE` requests.
   - Typed methods: `getHello()`, `getLayout()`, `saveLayout(layout)`, `undoLayout()`, `getDevices()`, `revokeDevice(id)`, `rotatePin()`, `getApps()`, `getAppIcon(id)`, `getWebhooks()`, `createWebhook(key, label)`, `deleteWebhook(key)`.
2. **`apps/manage/src/App.tsx`**:
   - Clean desktop sidebar navigation: **Layout Editor**, **Theme**, **Devices & Pairing**, **Webhooks**.
   - Loads initial `layout` and `hello` metadata on mount, tracks unsaved-changes state, provides **Save** + **Undo** actions in the top bar.
3. **`PairingModal.tsx` / Devices View**:
   - Displays LAN URL (`http://<ip>:<port>`), large 6-digit PIN, QR code (`qrcode-generator`) encoding `http://<ip>:<port>/?pin=<PIN>`, and a **New PIN** button.
   - Lists paired devices (`name`, `createdAt`, `expiresAt`) with **Revoke** action.
4. **`WebhooksPanel.tsx`**:
   - Create/delete webhook keys (`POST /api/webhooks`, `DELETE /api/webhooks/:key`).
   - Shows the generated `Authorization: Bearer <secret>` once on creation with a copyable `curl` / PowerShell example for `/api/push/:key` and `/api/notify`.

---

## Verification Commands

```powershell
npm install
npm run typecheck
npm test
npm run build -w @deck/manage
```

---

## Acceptance Criteria

- [ ] `apps/manage` builds cleanly into `apps/manage/dist` with base `/manage/`.
- [ ] All mutating API calls include `x-deck: 1` and `Content-Type: application/json`.
- [ ] QR code, PIN rotation, device revocation, and webhook creation work against the running agent.
- [ ] `STATUS.md` updated and committed atomically to `phase-5`.

---

## Pitfalls to Avoid

- Set `base: "/manage/"` in `apps/manage/vite.config.ts` so built asset URLs resolve under `http://localhost:7420/manage/`.
- Remember the agent blocks `/manage/` on non-localhost `Host` headers — always open `http://localhost:7420/manage/`.
