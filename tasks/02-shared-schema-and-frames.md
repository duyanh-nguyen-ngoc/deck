# Task 02: Shared Schema & WS Chunked Framing

- **Task ID**: `02`
- **Phase**: `Phase 1 — Monorepo Scaffold & Shared Core`
- **Branch**: `phase-1`
- **Dependencies**: `01`
- **TDD Required**: **Yes** (write tests first, confirm fail, then implement)

---

## Goal

Define the canonical TypeScript schemas for layouts, pages, tiles, actions, widgets, themes, and WebSocket messages in `packages/shared`, plus the 256 KB WebSocket asset chunker (`ws-frames.ts`) required for old iOS Safari compatibility.

---

## Files to Create / Modify

- `d:\Deck\packages\shared\src\schema.ts`
- `d:\Deck\packages\shared\src\ws-frames.ts`
- `d:\Deck\packages\shared\src\index.ts`
- `d:\Deck\test\ws-frames.test.ts`
- `d:\Deck\test\schema.test.ts`

---

## Detailed Specification

1. **`packages/shared/src/schema.ts`**:
   - **Actions** (`Action` discriminated union):
     - `{ type: "open"; target: string }`
     - `{ type: "hotkey"; keys: string }`
     - `{ type: "type"; text: string }`
     - `{ type: "shell"; command: string }`
     - `{ type: "media"; command: "playpause" | "next" | "previous" }`
     - `{ type: "volume"; command: "up" | "down" | "mute" }`
     - `{ type: "page"; page: string }`
     - `{ type: "lock" }`
     - `{ type: "screenshot"; mode?: "region" | "window" | "screen" }`
     - `{ type: "macro"; steps: MacroStep[] }` (where `MacroStep` is `{ action: Action; delayMs?: number }`, excluding nested `macro` or bounded by runtime depth)
   - **Tile & Widget Types**:
     - `TileStyle`: `"tint" | "solid" | "outline" | "ios"`
     - `WidgetKind`: `"clock" | "cpu" | "memory" | "gpu" | "network" | "uptime" | "nowplaying" | "weather" | "value" | "notifications"`
     - `ClockOptions`: `{ style?: "digital" | "analog" | "flip" | "minimal" | "world"; hour12?: boolean; seconds?: boolean; showDate?: boolean; timeZone?: string; zones?: string[]; label?: string }`
     - `MetricOptions`: `{ chart?: "sparkline" | "area" | "bars" | "gauge" | "ring" | "bar" | "number"; window?: 60 | 300 | 900; showDelta?: boolean; showSub?: boolean }`
     - `WeatherOptions`: `{ latitude?: number; longitude?: number; locationName?: string; unit?: "c" | "f" }`
     - `Item`:
       - `ButtonItem`: `{ id: string; kind: "button"; label: string; icon?: string; color?: string; style?: TileStyle; hideLabel?: boolean; x: number; y: number; w: number; h: number; action?: Action }`
       - `WidgetItem`: `{ id: string; kind: "widget"; widget: WidgetKind; color?: string; style?: TileStyle; hideLabel?: boolean; x: number; y: number; w: number; h: number; clock?: ClockOptions; metric?: MetricOptions; weather?: WeatherOptions; pushKey?: string; label?: string }`
   - **Page & Layout**:
     - `Page`: `{ id: string; name: string; cols: number; rows: number; items: Item[] }`
     - `Theme`: `{ mode: "dark" | "light" | "auto"; accent: string; background: string; tile: string; text: string; muted: string; radius: number; gap: number; tileStyle: TileStyle; preset?: string }`
     - `Layout`: `{ version: 1; theme: Theme; pages: Page[] }`
   - **WebSocket Message Unions**:
     - `ServerMessage`:
       - `{ type: "assets"; assets: Record<string, string> }`
       - `{ type: "layout"; layout: Layout; assets?: Record<string, string>; assetParts?: number }`
       - `{ type: "stats"; stats: SystemStats }`
       - `{ type: "media"; media: MediaState | null }`
       - `{ type: "weather"; weather: Record<string, WeatherData> }`
       - `{ type: "pushed"; values: Record<string, { value: string; sub?: string; at: number } | null> }`
       - `{ type: "notify"; notification: { id: string; title: string; body?: string; level?: "info" | "warn" | "error"; at: number } }`
       - `{ type: "processes"; processes: ProcessInfo[] }`
       - `{ type: "reload" }`
       - `{ type: "pong" }`
     - `ClientMessage` (SECURITY: **no** inline `Action` payloads!):
       - `{ type: "action"; pageId: string; itemId: string }`
       - `{ type: "control"; pageId: string; itemId: string; control: "playpause" | "next" | "previous" | "volume"; value?: number }`
       - `{ type: "processes"; sort?: "cpu" | "memory" }`
       - `{ type: "ping" }`
2. **`packages/shared/src/ws-frames.ts`**:
   - `ASSETS_PART_MAX = 256 * 1024`.
   - `splitAssets(assets: Record<string, string>, max = ASSETS_PART_MAX): Record<string, string>[]` — packs entries into chunks whose serialized JSON size does not exceed `max` (unless a single entry itself exceeds `max`, in which case it goes in its own chunk).
   - `layoutFrames(layout: Layout, assets: Record<string, string>, max = ASSETS_PART_MAX): string[]` — if `JSON.stringify(assets).length <= max`, returns `[JSON.stringify({ type: "layout", layout, assets })]`; otherwise returns `parts.map(p => JSON.stringify({ type: "assets", assets: p }))` followed by `JSON.stringify({ type: "layout", layout, assetParts: parts.length })`.

---

## Required Tests (Write First)

- `test/ws-frames.test.ts`:
  - Empty or small `assets` produces a single inline `layout` frame with no `assets` frames.
  - Assets exceeding `max` split into multiple `{ type: "assets" }` frames followed by `{ type: "layout", assetParts: N }`.
  - Every `assets` frame's serialized byte length is `<= max` (when individual entries fit) and all keys/values round-trip identically.
  - A single oversized entry (`> max`) is placed alone in its own part without infinite looping.
- `test/schema.test.ts`:
  - Type-level and runtime guard helper tests (e.g., `isClientMessage` rejects `{ type: "action", action: { type: "shell", command: "calc" } }` when `pageId`/`itemId` are missing or extra inline action is checked).

---

## Verification Commands

```powershell
npm run typecheck
npm test
```

---

## Acceptance Criteria

- [ ] `ClientMessage` only permits `pageId`/`itemId` references (and `control` for built-in media/volume widgets), never arbitrary `Action` objects.
- [ ] `splitAssets` and `layoutFrames` handle empty, small, multi-part, and single-oversized entries cleanly.
- [ ] All tests written before implementation and passing with `npm test` + `npm run typecheck`.
- [ ] `STATUS.md` updated and committed atomically to `phase-1`.

---

## Pitfalls to Avoid

- Do not use TypeScript `enum` for `WidgetKind`, `TileStyle`, or message types; use string literal unions + `as const` arrays.
- Ensure `splitAssets` accounts for JSON key + value + punctuation overhead so serialized frames stay strictly `<= max`.
