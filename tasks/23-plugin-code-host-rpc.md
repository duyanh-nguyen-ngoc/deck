# Task 23: Isolated Code-Plugin Host (Child Process RPC)

- **Task ID**: `23`
- **Phase**: `Phase 7 — Plugin System`
- **Branch**: `phase-7`
- **Dependencies**: `22`
- **TDD Required**: **Yes** (RPC protocol, permission enforcement, storage isolation, crash/log handling)

---

## Goal

Implement `host.ts` and `host-runner.ts` so code plugins (`main !== null`) run in an **isolated Node.js child process per plugin** communicating over NDJSON stdio RPC, with agent-enforced permissions, scoped storage, log capture, and `plugin-card-action` routing.

---

## Files to Create / Modify

- `d:\Deck\apps\agent\src\plugins\host-runner.ts` (child process bootstrap injected into spawned Node process, exposes `ctx` SDK to plugin `main`)
- `d:\Deck\apps\agent\src\plugins\host.ts` (manages child process lifecycle, NDJSON RPC, permission checks, `~/.deck/plugin-data/<id>.json` storage, bounded log ring buffer)
- `d:\Deck\apps\agent\src\plugins\runtime.ts` (integrate `PluginHost` for `{ agent: { every } }` widgets, `{ agent: true }` actions, and `plugin-card-action`)
- `d:\Deck\apps\agent\src\server.ts` (add `GET /api/plugins/:id/logs`, `POST /api/plugins/:id/restart`, `POST /api/plugins/:id/stop`, handle WS `plugin-card-action`, and dispose all plugin hosts on shutdown)
- `d:\Deck\test\plugin-host.test.ts`

---

## Detailed Specification

1. **Isolation & Lifecycle (`host.ts` + `host-runner.ts`)**:
   - Spawned via `node --experimental-strip-types` (Node 26 native TS) or standard `node` on `<pluginDir>/<main>`.
   - One child process per enabled, permission-granted code plugin (`main !== null`).
   - Only pass safe environment variables (`PATH`, `DECK_PLUGIN_ID`); never pass parent secrets.
   - Capture `stdout`/`stderr` non-RPC lines into a bounded ring buffer (last 200 log lines) exposed via `GET /api/plugins/:id/logs`.
   - Clean `stop()` / `restart()` and automatic cleanup on agent `close()` / `SIGINT` / `SIGTERM`.
2. **Permission-Checked SDK (`ctx`)**:
   - `ctx.net.fetch(url, init?)`: RPC to parent agent → checks `hostAllowed(url, granted.network)` → performs `fetch` in agent (or rejects with `PermissionError`).
   - `ctx.storage.get(key)` / `set(key, val)`: requires `granted.storage === true`; reads/writes scoped strictly to `~/.deck/plugin-data/<pluginId>.json`.
   - `ctx.notify(title, body?, level?)`: requires `granted.notify === true`; broadcasts `{ type: "notify", notification }` to connected phones.
   - `ctx.widgets.provide(widgetId, fn)` / `ctx.actions.handle(actionId, fn)` / `ctx.cards.onAction(fn)`: registered by plugin; parent invokes `provide` on widget refresh interval (or `action` / `cardAction` on phone tap).
3. **`plugin-card-action` Routing (`server.ts`)**:
   - Phone sends `{ type: "plugin-card-action", pageId, itemId, action, args? }`.
   - Server resolves `pageId`/`itemId` against saved `layout.json`, verifies `item.kind === "widget" && item.widget === "plugin" && item.plugin?.id`, and dispatches to that plugin's host.

---

## Required Tests (Write First)

- `test/plugin-host.test.ts` (using a small fixture TS/JS plugin in a temp directory):
  - Starts fixture plugin process, invokes `provide` widget data and `actions.handle`, receives structured response.
  - Plugin calling `ctx.net.fetch` for an ungranted domain is rejected with `PermissionError`.
  - Plugin calling `ctx.storage.set` without `storage` permission is rejected; with permission, writes only to `<dataDir>/plugin-data/<id>.json`.
  - `stop()` terminates child process cleanly with no lingering process.

---

## Verification Commands

```powershell
npm run typecheck
npm test
```

---

## Acceptance Criteria

- [ ] Code plugins run in isolated child processes with zero direct access to `~/.deck/devices.json` or `layout.json`.
- [ ] Every `ctx.net.fetch`, `ctx.storage`, and `ctx.notify` call is permission-checked by the parent agent.
- [ ] All plugin child processes terminate cleanly on agent shutdown.
- [ ] `npm run typecheck` and `npm test` pass cleanly.
- [ ] `STATUS.md` updated and committed atomically to `phase-7`.

---

## Pitfalls to Avoid

- Do not let a crashing plugin take down the main agent — catch child `exit`/`error` events, mark its widget `{ error: "Plugin stopped" }`, and log to its ring buffer.
- Always bound RPC call timeouts (e.g., 10s) so a hung plugin cannot leak pending Promises.
