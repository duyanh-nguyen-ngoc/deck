# Task 17: Manage Tile Inspector & Theme Editor

- **Task ID**: `17`
- **Phase**: `Phase 5 — Desktop Management UI (React 19 + Tailwind v4)`
- **Branch**: `phase-5`
- **Dependencies**: `16`
- **TDD Required**: No + **Phase 5 End-to-End Smoke Test**

---

## Goal

Build `TileInspector.tsx` (action configurator, hotkey recorder, installed Windows app picker with real icons, color/style/widget options) and `ThemeEditor.tsx` (built-in theme presets + custom tokens). **Marks the Phase 5 Review Checkpoint.**

---

## Files to Create / Modify

- `d:\Deck\apps\manage\src\components\TileInspector.tsx`
- `d:\Deck\apps\manage\src\components\ThemeEditor.tsx`
- `d:\Deck\apps\manage\src\App.tsx` (wire `TileInspector` and `ThemeEditor`)

---

## Detailed Specification

1. **`TileInspector.tsx`**:
   - **Button items**:
     - Label, hide-label toggle, icon/emoji picker (or uploaded/app icon), color swatches + custom hex, tile style (`tint` | `solid` | `outline` | `ios`).
     - Action type selector (`open`, `hotkey`, `type`, `shell`, `media`, `volume`, `page`, `lock`, `screenshot`, `macro`).
     - **Hotkey Recorder**: focusable capture box that records physical `keydown` modifiers (`ctrl`, `shift`, `alt`, `win`) + key into normalized `"ctrl+shift+s"` format.
     - **Windows App Picker**: searches `GET /api/apps`, displays extracted icon (`GET /api/apps/icon?id=...`), fills `{ type: "open", target }` + icon automatically on click.
     - **Macro Editor**: add/reorder/remove steps with per-step `delayMs`.
   - **Widget items**:
     - Clock options (`style`, `hour12`, `seconds`, `showDate`, `timeZone`).
     - Metric options (`chart`, `window`, `showDelta`, `showSub`).
     - Weather options (city search via `/api/weather/geocode`, `°C`/`°F`).
     - Value widget (`pushKey` selector).
2. **`ThemeEditor.tsx`**:
   - Built-in theme presets (e.g., `Nookdeck Dark`, `Nookdeck Light`, `Tokyo Night`, `Catppuccin Mocha`, `Cyberpunk`).
   - Mode (`dark` | `light` | `auto`), accent color, background/tile/text/muted colors, border radius, grid gap, default tile style.
   - Live preview updates immediately in `DeviceFrame` before saving.

---

## Verification Commands

```powershell
npm run typecheck
npm test
npm run build -w @deck/deck
npm run build -w @deck/manage
# Phase 5 End-to-End Smoke Test:
node apps/agent/src/index.ts --port 7429
# 1. Open http://localhost:7429/manage/ in desktop browser
# 2. Pair a phone (or second browser tab at http://127.0.0.1:7429/?pin=<PIN>)
# 3. Add/edit a tile (e.g. Open Notepad or Volume Mute) and change Theme preset -> click Save
# 4. Verify phone tab updates immediately via WS and tapping the tile executes the Windows action
```

---

## Acceptance Criteria

- [ ] Hotkey recorder, Windows App Picker (with real icons), Macro editor, and Theme presets all work cleanly.
- [ ] End-to-end flow (`Manage` → `Save` → `WS` → `Phone tap` → `Windows action`) verified live.
- [ ] `npm run typecheck`, `npm test`, and both frontend builds pass.
- [ ] `STATUS.md` updated (`Phase 5` complete) and committed atomically to `phase-5`.
- [ ] **Phase 5 Checkpoint**: Present Phase 5 summary & E2E smoke test results to the user and wait for approval before merging `phase-5` → `main`.

---

## Pitfalls to Avoid

- When capturing hotkeys in the browser (`keydown`), call `e.preventDefault()` and `e.stopPropagation()` so `Ctrl+S` or `Alt+Tab` doesn't trigger browser save dialogs while recording.
- Warn users clearly in the UI that `shell` tiles run commands on the PC.
