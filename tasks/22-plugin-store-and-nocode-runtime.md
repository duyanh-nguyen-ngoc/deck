# Task 22: Plugin Store, No-Code Runtime & Management APIs

- **Task ID**: `22`
- **Phase**: `Phase 7 — Plugin System`
- **Branch**: `phase-7`
- **Dependencies**: `21`
- **TDD Required**: **Yes** (store, permission enforcement, host allowlist)

---

## Goal

Implement plugin installation/storage (`store.ts`), the declarative no-code widget/action runtime (`runtime.ts`) with strict permission enforcement, and wire localhost-only `/api/plugins*` management endpoints + `{ type: "plugin", items }` WS broadcasts into `server.ts`.

---

## Files to Create / Modify

- `d:\Deck\apps\agent\src\plugins\permissions.ts` (host allowlist matching `exact` + `*.domain.com` + `ws://host:port`, `assertPermission`)
- `d:\Deck\apps\agent\src\plugins\store.ts` (install from local folder or GitHub repo/folder URL, persist `~/.deck/plugins.json`, grant permissions, enable/disable, save settings)
- `d:\Deck\apps\agent\src\plugins\runtime.ts` (no-code `http` & `command` pollers, field mapping, template interpolation `{{settings.key}}`, `http`/`macro` action execution)
- `d:\Deck\apps\agent\src\server.ts` (add localhost-only `/api/plugins*` routes and broadcast `{ type: "plugin", items }`)
- `d:\Deck\test\plugin-store.test.ts`
- `d:\Deck\test\plugin-runtime.test.ts`

---

## Detailed Specification

1. **`permissions.ts`**:
   - `hostAllowed(urlStr: string, grantedNetwork: readonly string[]): boolean`: parses URL, rejects non-HTTP(S)/WS(S) schemes, checks exact hostname or `*.suffix` match (and exact `ws://host:port` / `wss://host:port` for WebSockets).
   - Never grants any permission automatically on install (`granted: null` until user explicitly calls `POST /api/plugins/:id/grant`).
2. **`store.ts`**:
   - Stores plugin files under `~/.deck/plugins/<id>/` and state in `~/.deck/plugins.json` (`version`, `sha256`, `source`, `installedAt`, `enabled`, `granted`, `settings`).
   - `installFromLocal(dirPath)`: reads `deck.json` or `nookdeck.json`, validates with `parseManifest()`, copies files into `~/.deck/plugins/<id>/`, computes manifest+files SHA-256.
   - `installFromGitHub(urlOrSlug, fetchFn)`: supports `owner/repo` or `https://github.com/owner/repo(/tree/branch/subpath)` via GitHub API/raw fetch, validates manifest, writes files atomically.
   - `grantPermissions(id, permissions)`, `setEnabled(id, enabled)`, `setSettings(id, settings)`, `remove(id)`.
3. **`runtime.ts`**:
   - Inspects active `layout` for `widget === "plugin"` tiles.
   - Refuses to run any plugin where `enabled === false` or `granted === null`.
   - For `http` sources: checks `hostAllowed(url, granted.network)` before every `fetch`, applies `map` (dot-path extraction like `data.price`), emits `{ render, data }` (or `{ error }`).
   - For `command` sources: checks `granted.shell === true`, executes via `platform.runShell` or child process, parses `json` or `text`.
   - For `action.type === "plugin"`: resolves plugin + action def, merges plugin settings with tile override settings, runs `http` (permission-checked) or `macro` (via `ActionRunner`).
4. **Server Routes (`server.ts`, all localhost-only via `localRequestError`)**:
   - `GET /api/plugins` (list installed plugins + manifest summaries + state)
   - `POST /api/plugins` (`{ source }` — local path or GitHub URL)
   - `DELETE /api/plugins/:id`
   - `POST /api/plugins/:id/grant` (`{ permissions }`)
   - `POST /api/plugins/:id/enabled` (`{ enabled }`)
   - `PUT /api/plugins/:id/settings` (object of settings)

---

## Required Tests (Write First)

- `test/plugin-store.test.ts` (temp `dataDir`):
  - Installs a fixture plugin from a local directory; initial `granted` is `null` and `enabled` is `false`/`true` per default without running until granted.
  - Granting, toggling enabled, updating settings, and deleting persist cleanly.
- `test/plugin-runtime.test.ts`:
  - `http` widget refuses to fetch if host is not in `granted.network` and emits `{ error }`.
  - `http` widget fetches mocked URL when host is granted (including `*.example.com` wildcard) and maps fields to `{ render: "stat", data }`.
  - `command` widget refuses to run if `granted.shell !== true`.

---

## Verification Commands

```powershell
npm run typecheck
npm test
```

---

## Acceptance Criteria

- [ ] No plugin widget or action executes without an explicit user permission grant.
- [ ] `hostAllowed` enforces exact/wildcard hostnames and rejects ungranted URLs.
- [ ] All `/api/plugins*` routes reject non-localhost `Host` or missing `x-deck: 1` CSRF header.
- [ ] `npm run typecheck` and `npm test` pass cleanly.
- [ ] `STATUS.md` updated and committed atomically to `phase-7`.

---

## Pitfalls to Avoid

- Never interpolate secrets into error messages or logs when `http` fetches fail.
- Never allow `command` sources to run in unit tests against the real OS — inject a mocked runner.
