# STATUS.md — Project Progress & Handoff Ledger

- **Current Phase**: Phase 2 — Local Agent Server, Security Guards & Pairing (Complete — awaiting review checkpoint)
- **Active Branch**: `phase-2`
- **Next Task**: Task 09 blocked — pause for user. Tasks 10–11 not started.

---

## Core Backlog (Phases 1–6)

| ID | Phase | Task | Branch | Status | Commit | Notes |
|---|---|---|---|---|---|---|
| 01 | Phase 1 | [Monorepo Scaffold & Tooling](tasks/01-monorepo-scaffold.md) | `phase-1` | `done` | `chore(repo): scaffold npm workspaces with TypeScript 7 and Vitest` | npm workspaces, tsconfig, Vitest, MIT notices |
| 02 | Phase 1 | [Shared Schema & WS Chunked Framing](tasks/02-shared-schema-and-frames.md) | `phase-1` | `done` | `feat(shared): add schema types, client guards, and 256 KB ws framing` | TDD: types, `itemId`-only action refs, 256 KB chunker |
| 03 | Phase 1 | [Shared Grid Math & Default Layout](tasks/03-shared-grid-and-default-layout.md) | `phase-1` | `done` | `feat(shared): add grid math, layout validation, and default deck` | TDD: bounds, overlap, auto-place, reflow, Phase 1 review |
| 04 | Phase 2 | [Config Store & Undo History](tasks/04-config-store-and-undo.md) | `phase-2` | `done` | `feat(agent): add atomic config store with undo history` | TDD: `~/.deck/` atomic JSON, 20-snapshot undo |
| 05 | Phase 2 | [Security Guards & PIN Rate Limiter](tasks/05-security-guards-and-ratelimit.md) | `phase-2` | `done` | `feat(agent): add localhost CSRF guards and PIN rate limiter` | TDD: localhost CSRF/Host/Origin, WS Origin, 5/min 429 |
| 06 | Phase 2 | [Pairing Auth & LAN Discovery](tasks/06-pairing-and-lan-discovery.md) | `phase-2` | `done` | `feat(agent): add PIN pairing, hashed cookies, and LAN discovery` | TDD: 6-digit PIN, SHA-256 cookies, LAN IPv4 + QR |
| 07 | Phase 2 | [HTTP/WS Server, Webhooks & CLI](tasks/07-http-ws-server-and-webhooks.md) | `phase-2` | `done` | `feat(agent): add HTTP/WS server, webhooks, and CLI` | TDD + Phase 2 live smoke test |
| 08 | Phase 3 | [Platform Interface, Keys & Action Runner](tasks/08-platform-interface-and-action-runner.md) | `phase-3` | `done` | `feat(agent): add platform interface, Win32 keys, and action runner` | TDD: `Platform`, Win32 VK map, macro runner |
| 09 | Phase 3 | [Win32 `native.cs` & Input/Audio Helper](tasks/09-win32-native-cs-and-input-helper.md) | `phase-3` | `blocked` | — | Cached DLL + NDJSON worker done; CoreAudio COM activation blocked on this host |
| 10 | Phase 3 | [Win32 Media Helper (GSMTC, Apps, Net)](tasks/10-win32-media-helper-gsmtc-apps-net.md) | `phase-3` | `pending` | — | `RunspacePool`, GSMTC `AsTask`, `.lnk` icons, procs, net |
| 11 | Phase 3 | [Stats, GPU & Weather Services](tasks/11-stats-gpu-and-weather-services.md) | `phase-3` | `pending` | — | TDD + Phase 3 live Windows smoke test |
| 12 | Phase 4 | [Deck App Shell, Legacy Vite & WS Client](tasks/12-deck-vite-legacy-and-ws-client.md) | `phase-4` | `pending` | — | TDD for client chunk assembly, Safari 12+ build |
| 13 | Phase 4 | [Deck Pairing, Grid, Tiles & NoSleep](tasks/13-deck-pairing-grid-tiles-and-nosleep.md) | `phase-4` | `pending` | — | PIN screen, `?pin=`, 4 tile styles, silent video keep-awake |
| 14 | Phase 4 | [Deck Widgets & Process Sheet](tasks/14-deck-widgets-and-process-sheet.md) | `phase-4` | `pending` | — | Clock, Metric, NowPlaying, Weather, Value + 320×568 smoke test |
| 15 | Phase 5 | [Manage Shell, API Client & Pairing/Webhooks](tasks/15-manage-shell-api-and-pairing-devices.md) | `phase-5` | `pending` | — | React 19 + Tailwind v4, `x-deck: 1`, QR/PIN, devices, webhooks |
| 16 | Phase 5 | [Manage Grid Editor & Device Frame](tasks/16-manage-grid-editor-and-device-frame.md) | `phase-5` | `pending` | — | Drag/resize, phone frames, page CRUD, Undo, Save → WS |
| 17 | Phase 5 | [Manage Tile Inspector & Theme Editor](tasks/17-manage-tile-inspector-and-theme-editor.md) | `phase-5` | `pending` | — | Hotkey recorder, app picker, presets + Phase 5 E2E smoke test |
| 18 | Phase 6 | [CLI Doctor & Task Scheduler Autostart](tasks/18-cli-doctor-and-autostart.md) | `phase-6` | `pending` | — | Firewall/network/helper checks + interactive logon task |

---

## Optional / Deferred Tasks

| ID | Task | Status | Notes |
|---|---|---|---|
| 19 | [LAN Self-Signed HTTPS](tasks/optional/19-lan-https-self-signed.md) | `deferred` | Unlocks Wake Lock & full PWA on LAN |
| 20 | [MCP Layout Server (`deck mcp`)](tasks/optional/20-mcp-layout-server.md) | `deferred` | Stdio MCP tools for AI layout editing |

---

## Blockers

- **Task 09 (CoreAudio volume)**: `native.cs` compiles and caches `native-<hash>.dll`, but obtaining `IAudioEndpointVolume` fails on this host. `GetDefaultAudioEndpoint(eRender, eMultimedia)` returns S_OK with a device, while `Marshal.QueryInterface(device, IID_IAudioEndpointVolume)` returns `E_NOINTERFACE` (0x80004002). Attempts through `IMMDevice.Activate` (CLSCTX 1 and 0, both `ComImport` and raw-vtable delegate) returned `hr=0` with a null interface pointer and mutated the IID's first DWORD to `1`; raw vtable probing crashed the helper process. The machine appears to have no usable render endpoint for CoreAudio. Current `volume.get` returns a clean error instead of crashing the worker.
  - Exact error: `Exception calling "GetVolume" with "0" argument(s): "IAudioEndpointVolume unavailable (HRESULT -2147467262)"`
  - Reproduce: `node -e "import('./apps/agent/src/platform/win32/worker.ts').then(async m => { const w = m.createInputWorker(); console.log(await w.call('volume.get')); await w.dispose(); })"`
  - Verification still passing: `npm run typecheck`, `npm test` (133 passed), DLL cached in `%USERPROFILE%\.deck\cache\`.

---

## Session Handoff Notes

- **2026-11-28**: Initialized repo with `PLAN.md`, `AGENTS.md`, `STATUS.md`, and 18 core + 2 optional task specs. Ready to create branch `phase-1` and execute `tasks/01-monorepo-scaffold.md`.
- **2026-11-28**: Phase 1 complete on `phase-1` (tasks 01–03, 3 atomic commits, 48 tests passing, typecheck + build clean). Toolchain resolved to TypeScript 7.0.2 / Vitest 5.1.2 / Node 26.13.1. Notable decisions: relative imports use `.ts` specifiers with `allowImportingTsExtensions` + `rewriteRelativeImportExtensions`; `@deck/shared` is aliased in `vitest.config.ts`; the agent ships as TypeScript source and its `build` script is a typecheck (a `tsc` emit pulled shared sources outside `rootDir`). Awaiting explicit user approval to merge into `main` and begin Phase 2. No live Windows smoke test is required for Phase 1.
- **2026-11-28 (Phase 1 approved)**: merged `phase-1` into `main` with `--no-ff`, pushed `main`, created/pushed `phase-2`.
- **2026-11-28**: Phase 2 complete on `phase-2` (tasks 04–07, 4 atomic commits each pushed to `origin/phase-2`, 111 tests passing, typecheck + build clean). Live smoke test on `:7429` passed: `/api/hello` 200 with PIN + LAN URL, `/api/layout` 200, `/manage/` 200 placeholder, `PUT /api/layout` without `x-deck` 403, startup banner + ASCII QR printed. Notes: `ws` and `qrcode-terminal` added to `@deck/agent`; all client action frames are resolved server-side from the saved layout; guards use the *bound* port so ephemeral-port tests work. Awaiting approval to merge `phase-2` into `main`, push `main`, and start Phase 3.
- **2026-11-28 (Phase 2 approved)**: merged `phase-2` into `main` with `--no-ff`, pushed `main`, created/pushed `phase-3`.
- **2026-11-28 (Phase 3 paused)**: task 08 committed and pushed (platform interface, Win32 key parser, bounded action runner; 125 tests passed at that point). Task 09 partially implemented: `native.cs` P/Invoke (SendInput Unicode, chord, LockWorkStation, idle) compiles and caches; UTF-8 no-BOM NDJSON worker with id correlation, timeouts, and respawn is unit-tested. CoreAudio volume interop is **blocked** — see `## Blockers`. Paused for user decision before tasks 10–11.
