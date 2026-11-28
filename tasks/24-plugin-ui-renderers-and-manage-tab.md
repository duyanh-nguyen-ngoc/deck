# Task 24: Phone Plugin Renderers & Manage Plugins Tab

- **Task ID**: `24`
- **Phase**: `Phase 7 — Plugin System`
- **Branch**: `phase-7`
- **Dependencies**: `21`, `22`, `23`
- **TDD Required**: No + **Phase 7 End-to-End Smoke Test**

---

## Goal

Add `PluginWidget.tsx` in `apps/deck` to render all 8 safe plugin renderers (including interactive `card` trees), and add a **Plugins** tab + plugin widget/action pickers in `apps/manage`. **Marks the Phase 7 Review Checkpoint.**

---

## Files to Create / Modify

- `d:\Deck\apps\deck\src\client.ts` (store `pluginItems: Record<string, ...>` from `{ type: "plugin", items }`, add `sendPluginCardAction(pageId, itemId, action, args?)`)
- `d:\Deck\apps\deck\src\widgets\PluginWidget.tsx` (render `stat`, `gauge`, `text`, `list`, `chart`, `image`, `status`, `card`)
- `d:\Deck\apps\deck\src\widgets\index.tsx` (dispatch `widget === "plugin"` to `PluginWidget`)
- `d:\Deck\apps\manage\src\api.ts` (add plugin API methods: `getPlugins`, `installPlugin`, `removePlugin`, `grantPlugin`, `setPluginEnabled`, `setPluginSettings`, `getPluginLogs`, `restartPlugin`)
- `d:\Deck\apps\manage\src\components\PluginsPanel.tsx` (install from local folder or GitHub URL, permission grant review, enable toggle, settings form, logs/restart)
- `d:\Deck\apps\manage\src\components\GridEditor.tsx` & `TileInspector.tsx` (allow adding installed plugin widgets & plugin actions to tiles)
- `d:\Deck\apps\manage\src\App.tsx` (add **Plugins** sidebar tab)

---

## Detailed Specification

1. **`apps/deck/src/widgets/PluginWidget.tsx`**:
   - Never renders raw HTML (`dangerouslySetInnerHTML` is forbidden) or executes plugin JS.
   - Renders each of the 8 safe renderers:
     - `stat`: `{ value, label?, sub?, tone? }`
     - `gauge`: `{ value (0..1), label?, text?, tone? }` (SVG arc)
     - `text`: `{ title?, text, mono? }`
     - `list`: `{ items: Array<{ label, value?, tone? }> }`
     - `chart`: `{ values: number[], label?, min?, max? }` (SVG sparkline)
     - `image`: `{ src (data: or https:), alt?, fit? }`
     - `status`: `{ ok: boolean, label, detail? }`
     - `card`: recursive layout tree of `{ type: "row" | "col" | "text" | "ring" | "button", ... }`; clicking a `button` calls `client.sendPluginCardAction(pageId, item.id, node.action, node.args)`.
   - Shows loading skeleton before first `{ type: "plugin" }` push and clean error state if `{ error }` is present.
2. **`apps/manage/src/components/PluginsPanel.tsx`**:
   - Input box to install from local folder path or GitHub URL (`POST /api/plugins`).
   - Plugin cards showing name, version, author, source, enabled switch, **Permissions** checklist with explicit **Grant Permissions** button (`POST /api/plugins/:id/grant`), dynamic **Settings** form (`string`, `number`, `boolean`, `select`, `secret`), and **Logs / Restart / Remove** controls.
3. **Grid & Inspector Integration**:
   - `GridEditor.tsx` palette lists widgets from enabled+granted plugins (`kind: "widget", widget: "plugin", plugin: { id, widget }`).
   - `TileInspector.tsx` supports `action.type === "plugin"` to pick an installed plugin action and configure its settings.

---

## Verification Commands

```powershell
npm run typecheck
npm test
npm run build
# Phase 7 End-to-End Smoke Test:
# 1. Start agent (`node apps/agent/src/index.ts --port 7429`)
# 2. Open http://localhost:7429/manage/ -> Plugins tab -> install a local test plugin
# 3. Grant its permissions, add its widget to the layout, click Save
# 4. Verify the phone tab at http://127.0.0.1:7429/?pin=<PIN> renders the live plugin tile and (for card buttons) dispatches plugin-card-action
```

---

## Acceptance Criteria

- [ ] All 8 safe renderers work in `apps/deck` (Safari 12+ legacy build passes with zero `dangerouslySetInnerHTML`).
- [ ] `apps/manage` can install, grant permissions, configure, restart, and place plugin tiles onto the grid.
- [ ] Phase 7 End-to-End Smoke Test passes cleanly.
- [ ] `npm run typecheck`, `npm test`, and `npm run build` pass with 0 errors and 0 skipped tests.
- [ ] `STATUS.md` updated (`Phase 7` complete) and committed atomically to `phase-7`.
- [ ] **Phase 7 Checkpoint**: Present Phase 7 summary & smoke test results to the user and wait for approval before merging `phase-7` → `main`.

---

## Pitfalls to Avoid

- Sanitize image `src` in the `image` renderer (allow only `data:image/` or `http://`/`https://`, never `javascript:`).
- Keep `PluginWidget.tsx` ES5-transpilable for `@vitejs/plugin-legacy` (`safari >= 12`).
