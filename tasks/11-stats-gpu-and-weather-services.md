# Task 11: Stats, GPU & Weather Services + Agent Wiring

- **Task ID**: `11`
- **Phase**: `Phase 3 — Windows Platform Adapter, Actions & Telemetry`
- **Branch**: `phase-3`
- **Dependencies**: `08`, `09`, `10`
- **TDD Required**: **Yes** (ring buffer, delta math, weather cache) + **Phase 3 Live Windows Smoke Test**

---

## Goal

Implement the 2-second system telemetry loop (`stats.ts`), Open-Meteo weather poller (`weather.ts`), and wire `Platform`, `ActionRunner`, `StatsService`, and `WeatherService` into `server.ts`. **Marks the Phase 3 Review Checkpoint.**

---

## Files to Create / Modify

- `d:\Deck\apps\agent\src\stats.ts`
- `d:\Deck\apps\agent\src\weather.ts`
- `d:\Deck\apps\agent\src\server.ts` (wire `Platform`, `ActionRunner`, `StatsService`, `WeatherService`, `/api/apps`, `/api/apps/icon`, WS `action`, `control`, `processes`)
- `d:\Deck\apps\agent\src\index.ts` (clean shutdown of workers & GPU child process on SIGINT/SIGTERM)
- `d:\Deck\test\stats.test.ts`
- `d:\Deck\test\weather.test.ts`

---

## Detailed Specification

1. **`apps/agent/src/stats.ts`**:
   - **2-second sampling loop**:
     - CPU %: compute delta from `os.cpus()` user/sys/idle ticks across intervals.
     - Memory: `os.totalmem()` and `os.totalmem() - os.freemem()`.
     - Uptime: `os.uptime()`.
     - Network rx/tx B/s: compute delta from `platform.netCounters()` divided by elapsed seconds (guard against counter reset/negative delta).
     - **GPU**:
       - Primary: spawn **one** long-lived `nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits -l 2` process and parse lines as they arrive (never spawn per sample).
       - Fallback: if `nvidia-smi` is absent/exits immediately, optionally query `\GPU Engine(*)\Utilization Percentage` or return `undefined` so the UI hides unavailable GPU tiles.
   - **Ring Buffer**: retain last **450 samples** (15 minutes at 2s intervals) for `cpu`, `memory`, `gpu`, `rxBps`, `txBps` so newly connected phones immediately receive history for sparklines.
2. **`apps/agent/src/weather.ts`**:
   - Polls Open-Meteo (`https://api.open-meteo.com/v1/forecast`) for each unique `{ latitude, longitude }` configured in `layout` weather widgets.
   - 15-minute in-memory cache + `/api/weather/geocode?q=...` proxy using Open-Meteo Geocoding API (no API key required).
3. **Server Integration (`server.ts`)**:
   - Broadcasts `{ type: "stats", stats }` every 2s to connected phones.
   - Polls `platform.readMedia()` + `platform.readVolume()` every 2s (or on media/volume action) and broadcasts `{ type: "media", media }` on change.
   - Handles WS `{ type: "action", pageId, itemId }` → resolves `item` from `configStore`, runs `actionRunner.run(item.action)`.
   - Handles WS `{ type: "control", pageId, itemId, control, value }` → validates `item` is a `nowplaying` widget, executes `mediaCommand` or `setVolume`, immediately refreshes & broadcasts `media`.
   - Handles WS `{ type: "processes", sort }` → calls `platform.topProcesses(sort)` and replies to requester.

---

## Required Tests (Write First)

- `test/stats.test.ts`:
  - `computeCpuPercent(prev, next)` accurately computes utilization from `os.CpuInfo[]` snapshots.
  - Ring buffer caps at 450 samples and slices `60s`/`300s`/`900s` windows correctly.
  - Network rate delta clamps negative counter wraps to `0`.
- `test/weather.test.ts`:
  - Mocked `fetch` verifies 15-minute cache hit (second call does not re-fetch) and unit conversion / error resilience.

---

## Verification Commands

```powershell
npm run typecheck
npm test
# Phase 3 Live Windows Smoke Test:
node apps/agent/src/index.ts --port 7429
# Verify in another terminal:
# 1. GET http://localhost:7429/api/apps returns Start Menu apps
# 2. Check console logs show stats loop running and zero PowerShell crashes
```

---

## Acceptance Criteria

- [ ] `stats.ts` and `weather.ts` tests written first and passing.
- [ ] `nvidia-smi` (if present) runs as a single long-lived process, never spawned every 2s.
- [ ] Phase 3 Live Windows Smoke Test passes cleanly with clean `Ctrl+C` shutdown.
- [ ] `STATUS.md` updated (`Phase 3` complete) and committed atomically to `phase-3`.
- [ ] **Phase 3 Checkpoint**: Present Phase 3 summary & smoke test results to the user and wait for approval before merging `phase-3` → `main`.

---

## Pitfalls to Avoid

- Always clean up `nvidia-smi` and both PowerShell worker processes on `SIGINT`/`SIGTERM` so no orphan `powershell.exe` or `nvidia-smi.exe` processes remain after exit.
