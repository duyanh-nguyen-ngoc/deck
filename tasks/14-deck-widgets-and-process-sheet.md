# Task 14: Deck Widgets & Process Sheet

- **Task ID**: `14`
- **Phase**: `Phase 4 — Phone Touch Panel (Preact + Legacy Vite)`
- **Branch**: `phase-4`
- **Dependencies**: `13`
- **TDD Required**: No + **Phase 4 Live Viewport & Browser Smoke Test**

---

## Goal

Implement all built-in phone widgets (`ClockWidget`, `MetricWidget`, `NowPlayingWidget`, `WeatherWidget`, `ValueWidget`), the CPU tap-to-open live Process Sheet, and toast notifications. **Marks the Phase 4 Review Checkpoint.**

---

## Files to Create / Modify

- `d:\Deck\apps\deck\src\widgets\ClockWidget.tsx`
- `d:\Deck\apps\deck\src\widgets\MetricWidget.tsx`
- `d:\Deck\apps\deck\src\widgets\NowPlayingWidget.tsx`
- `d:\Deck\apps\deck\src\widgets\WeatherWidget.tsx`
- `d:\Deck\apps\deck\src\widgets\ValueWidget.tsx`
- `d:\Deck\apps\deck\src\widgets\ProcessSheet.tsx`
- `d:\Deck\apps\deck\src\Tile.tsx` (dispatch `kind === "widget"` to the corresponding widget component)
- `d:\Deck\apps\deck\src\Deck.tsx` (render toast notifications overlay + `ProcessSheet` modal)

---

## Detailed Specification

1. **`ClockWidget.tsx`**:
   - Supports `digital` (large tabular digits + optional seconds/date), `analog` (clean SVG clock face with hands), `flip` (split-flap styled cards), `minimal` (time only), and `world` (main zone + up to 3 extra IANA zones).
   - Uses `Intl.DateTimeFormat` with `hour12` and `timeZone` options, ticking every 1s.
2. **`MetricWidget.tsx`**:
   - Supports `cpu`, `memory`, `gpu`, `network`, `uptime`.
   - Lightweight pure-SVG chart renderers (`sparkline`, `area`, `bars`, `gauge`, `ring`, `bar`, `number`) using the 15-minute `stats.history` ring buffer.
   - Tapping a `cpu` or `memory` widget opens `ProcessSheet.tsx` and sends `{ type: "processes", sort }` over WS to display top 15 Windows processes.
3. **`NowPlayingWidget.tsx`**:
   - Displays blurred `artwork` background (when available), track title, artist, play/pause + prev + next transport buttons (`sendControl(..., "playpause"|"next"|"previous")`), and an interactive volume slider/buttons (`sendControl(..., "volume", level)`).
   - Gracefully shows `"Nothing playing"` idle state when `media === null`.
4. **`WeatherWidget.tsx`**:
   - Renders current temperature (`°C`/`°F`), condition icon, location name, and compact high/low or next-hours strip on wider tiles (`w >= 2`).
5. **`ValueWidget.tsx` & Toast Overlay**:
   - `value` widget displays latest webhook-pushed `{ value, sub }` for `item.pushKey` (or `"—"` if unset).
   - `notifications` widget shows latest notification + count; incoming `{ type: "notify" }` also shows a dismissible top toast banner for 5 seconds.

---

## Verification Commands

```powershell
npm run typecheck
npm test
npm run build -w @deck/deck
# Phase 4 Live Smoke Test:
node apps/agent/src/index.ts --port 7429
# Open http://localhost:7429/?pin=<PIN> in browser DevTools mobile emulation at 320x568 (iPhone SE) and 390x844:
# - Verify auto-pairing, zero horizontal/vertical overflow, live 2s CPU/RAM/NowPlaying updates, and tapping a button executes on Windows.
```

---

## Acceptance Criteria

- [ ] All 5 widget components + `ProcessSheet` render cleanly inside `1×1` up to `4×3` tile spans.
- [ ] `npm run build -w @deck/deck` succeeds and `apps/agent` serves `apps/deck/dist` at `/`.
- [ ] Phase 4 Live Smoke Test passes at `320×568` (iPhone SE) with zero overflow and live WS updates.
- [ ] `STATUS.md` updated (`Phase 4` complete) and committed atomically to `phase-4`.
- [ ] **Phase 4 Checkpoint**: Present Phase 4 summary & verification results to the user and wait for approval before merging `phase-4` → `main`.

---

## Pitfalls to Avoid

- Keep all SVG charts free of heavy charting libraries so `apps/deck` stays fast and tiny on old iPhones.
- Always guard `Intl.DateTimeFormat` with `try/catch` in case an invalid `timeZone` string is configured.
