# Task 21: Plugin Schema & Manifest Validator

- **Task ID**: `21`
- **Phase**: `Phase 7 — Plugin System`
- **Branch**: `phase-7` (create from `main`: `git checkout -b phase-7`)
- **Dependencies**: `18`
- **TDD Required**: **Yes** (write tests first, confirm fail, then implement)

---

## Goal

Extend `@deck/shared` with plugin widget/action/WS types (supporting the 8 safe phone renderers and reference-only card actions), and implement `apps/agent/src/plugins/manifest.ts` to strictly parse and validate both `deck.json` and `nookdeck.json` plugin manifests.

---

## Files to Create / Modify

- `d:\Deck\packages\shared\src\schema.ts`
- `d:\Deck\packages\shared\src\grid.ts` (preserve `plugin` on `WidgetItem` during `validateLayout` / `reflowPage`)
- `d:\Deck\apps\agent\src\plugins\manifest.ts`
- `d:\Deck\test\plugin-manifest.test.ts`
- `d:\Deck\test\schema.test.ts`

---

## Detailed Specification

1. **Shared Schema Extensions (`packages/shared/src/schema.ts`)**:
   - `PLUGIN_RENDERERS = ["stat", "gauge", "text", "list", "chart", "image", "status", "card"] as const` (`PluginRenderer`).
   - `PLUGIN_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}(\.[a-z0-9][a-z0-9_-]{0,47}){1,4}$/` (reverse-DNS style, e.g. `dev.author.stocks`).
   - `PluginRef`: `{ id: string; widget: string; settings?: Record<string, string | number | boolean>; view?: { style?: string } }`.
   - Extend `WidgetKind` with `"plugin"` and `WidgetItem` with `plugin?: PluginRef`.
   - Extend `Action` and `ACTION_TYPES` with `{ type: "plugin"; plugin: string; action: string; settings?: Record<string, string | number | boolean> }`.
   - Extend `ServerMessage` with `{ type: "plugin"; items: Record<string, { render: PluginRenderer; data: unknown } | { error: string }> }`.
   - Extend `ClientMessage` + `isClientMessage()` with `{ type: "plugin-card-action"; pageId: string; itemId: string; action: string; args?: Record<string, string | number | boolean> }` (reference-only: server resolves `pageId`/`itemId` against saved `layout.json`).
2. **Manifest Validator (`apps/agent/src/plugins/manifest.ts`)**:
   - `parseManifest(raw: unknown): PluginManifest`:
     - Validates `id` (`PLUGIN_ID_RE`), `name`, `version` (semver-like), `main` (`string | null`, must be a relative path with no `..` traversal when non-null).
     - Validates `permissions`: `{ network: string[]; shell?: boolean; keyboard?: boolean; storage?: boolean; notify?: boolean }`. Every `network` entry must be a hostname, `*.domain.com` wildcard, or exact `ws://host:port` / `wss://host:port` origin.
     - Validates `settings` (`key`, `type: "string" | "number" | "boolean" | "select" | "secret"`, `label`, `default?`, `options?`).
     - Validates `widgets`: `{ id, name, render, sizes?, settings?, preview?, source }` where `render` must be in `PLUGIN_RENDERERS` (reject raw HTML/JS renderers) and `source` is `{ http: { url, every?, headers? }, map? }` | `{ command: { run, every?, parse? }, map? }` | `{ agent: { every? } }`.
     - Validates `actions`: `{ id, name, settings?, run }` where `run` is `{ http: ... }` | `{ macro: MacroStep[] }` | `{ agent: true }`.

---

## Required Tests (Write First)

- `test/schema.test.ts`:
  - `isAction` accepts `{ type: "plugin", plugin: "dev.me.obs", action: "toggle" }` and rejects missing `plugin`/`action`.
  - `isClientMessage` accepts `{ type: "plugin-card-action", pageId: "home", itemId: "card-1", action: "play" }` and rejects unknown extra keys.
- `test/plugin-manifest.test.ts`:
  - Parses valid no-code (`main: null`) and code (`main: "src/index.ts"`) `nookdeck.json` / `deck.json` manifests.
  - Rejects invalid reverse-DNS `id`, path traversal in `main` (`../evil.js`), unknown `render` (`html`), or malformed `network` permission entries.

---

## Verification Commands

```powershell
npm run typecheck
npm test
```

---

## Acceptance Criteria

- [ ] `@deck/shared` exports plugin types and `isClientMessage` / `validateLayout` support `plugin` widgets & actions.
- [ ] `parseManifest` rejects path traversal, unknown renderers, and invalid permissions.
- [ ] All tests written first and passing (`npm run typecheck` + `npm test`).
- [ ] `STATUS.md` updated and committed atomically to `phase-7`.

---

## Pitfalls to Avoid

- Do not use TypeScript `enum` or `namespace` (keep Node 26 `erasableSyntaxOnly` compatibility).
- Never allow `main` to escape the plugin directory (`path.isAbsolute` or `..` segments must throw).
