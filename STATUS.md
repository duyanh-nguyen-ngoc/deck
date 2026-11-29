# STATUS.md — Project Progress & Handoff Ledger

- **Current Phase**: Rust Rewrite (`rust-v2`) — Complete — awaiting final review checkpoint
- **Active Branch**: `rust-v2`
- **Next Task**: Rust rewrite review checkpoint — wait for approval before merging `rust-v2` → `main`.

---

## Core Backlog (Phases 1–8)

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
| 09 | Phase 3 | [Win32 `native.cs` & Input/Audio Helper](tasks/09-win32-native-cs-and-input-helper.md) | `phase-3` | `done` | `feat(win32): add native input P-Invoke, CoreAudio, and NDJSON worker` | Cached DLL, UTF-8 NDJSON, `SendInput`, Lock, CoreAudio |
| 10 | Phase 3 | [Win32 Media Helper (GSMTC, Apps, Net)](tasks/10-win32-media-helper-gsmtc-apps-net.md) | `phase-3` | `done` | `feat(win32): add media helper and Windows platform adapter` | `RunspacePool`, GSMTC `AsTask`, `.lnk` icons, procs, net |
| 11 | Phase 3 | [Stats, GPU & Weather Services](tasks/11-stats-gpu-and-weather-services.md) | `phase-3` | `done` | `feat(agent): add stats/weather services and wire platform into server` | TDD + Phase 3 live Windows smoke test |
| 12 | Phase 4 | [Deck App Shell, Legacy Vite & WS Client](tasks/12-deck-vite-legacy-and-ws-client.md) | `phase-4` | `done` | `feat(deck): scaffold legacy Vite app and WS frame reducer` | TDD for client chunk assembly, Safari 12+ build |
| 13 | Phase 4 | [Deck Pairing, Grid, Tiles & NoSleep](tasks/13-deck-pairing-grid-tiles-and-nosleep.md) | `phase-4` | `done` | `feat(deck): add pairing screen, swipeable grid, tiles, and keep-awake` | PIN screen, `?pin=`, 4 tile styles, silent video keep-awake |
| 14 | Phase 4 | [Deck Widgets & Process Sheet](tasks/14-deck-widgets-and-process-sheet.md) | `phase-4` | `done` | `feat(deck): add widgets, process sheet, and serve built deck from agent` | Clock, Metric, NowPlaying, Weather, Value + 320×568 smoke test |
| 15 | Phase 5 | [Manage Shell, API Client & Pairing/Webhooks](tasks/15-manage-shell-api-and-pairing-devices.md) | `phase-5` | `done` | `feat(manage): scaffold React 19 shell, authenticated API, pairing and webhooks` | React 19 + Tailwind v4, `x-deck: 1`, QR/PIN, devices, webhooks |
| 16 | Phase 5 | [Manage Grid Editor & Device Frame](tasks/16-manage-grid-editor-and-device-frame.md) | `phase-5` | `done` | `feat(manage): add grid editor, device frames, and live layout preview` | Drag/resize, phone frames, page CRUD, Undo, Save → WS |
| 17 | Phase 5 | [Manage Tile Inspector & Theme Editor](tasks/17-manage-tile-inspector-and-theme-editor.md) | `phase-5` | `done` | `feat(manage): add tile inspector, hotkey recorder, app picker, and theme presets` | Hotkey recorder, app picker, presets + Phase 5 E2E smoke test |
| 18 | Phase 6 | [CLI Doctor & Task Scheduler Autostart](tasks/18-cli-doctor-and-autostart.md) | `phase-6` | `done` | `feat(agent): add read-only doctor command and interactive autostart scripts` | Firewall/network/helper checks + interactive logon task |
| 21 | Phase 7 | [Plugin Schema & Manifest Validator](tasks/21-plugin-schema-and-manifest.md) | `phase-7` | `done` | `feat(shared): add plugin schema, safe renderers, and manifest validator` | TDD: plugin schema, 8 safe renderers, `deck.json`/`nookdeck.json` parser |
| 22 | Phase 7 | [Plugin Store, No-Code Runtime & APIs](tasks/22-plugin-store-and-nocode-runtime.md) | `phase-7` | `done` | `feat(agent): add plugin store, permissions, no-code runtime, and APIs` | TDD: local/GitHub install, host allowlist, `/api/plugins*` |
| 23 | Phase 7 | [Isolated Code-Plugin Host (RPC)](tasks/23-plugin-code-host-rpc.md) | `phase-7` | `done` | `feat(agent): add isolated plugin host with permission-checked NDJSON RPC` | TDD: child process NDJSON RPC, scoped storage, logs, `plugin-card-action` |
| 24 | Phase 7 | [Phone Plugin Renderers & Manage Tab](tasks/24-plugin-ui-renderers-and-manage-tab.md) | `phase-7` | `done` | `feat(ui): add safe plugin renderers and management plugins tab` | 8 renderers in `apps/deck`, Plugins tab in `apps/manage` + E2E smoke test |
| 25 | Phase 8 | [Windows System Tray App (`Deck.exe`)](tasks/25-windows-tray-app-and-shortcut.md) | `phase-8` | `done` | `feat(tray): add windowless Deck.exe system tray app and build scripts` | Windowless `csc.exe` tray app, Job Object cleanup, Start Menu shortcut |

---

## Rust Rewrite (`rust-v2`)

| ID | Task | Branch | Status | Notes |
|---|---|---|---|---|
| rust-01 | [Cargo Workspace, Core, Security](tasks/rust/01-cargo-workspace-core-and-security.md) | `rust-v2` | `done` | `feat(rust): add cargo workspace and pure core security modules` | schema/grid/framing/guard/pairing/ratelimit/config/webhooks |
| rust-02 | [Axum Server & Embedded UI](tasks/rust/02-axum-server-webhooks-and-embedded-ui.md) | `rust-v2` | `done` | `feat(rust): add axum server with embedded UIs and WS parity` | HTTP/WS parity, rust-embed, weather |
| rust-03 | [Native Win32 Platform & Telemetry](tasks/rust/03-native-windows-platform-and-telemetry.md) | `rust-v2` | `done` | `feat(rust): add native win32 platform, action runner and telemetry` | SendInput/COM/WinRT, sysinfo, action runner |
| rust-04 | [Tray, Doctor & Release Binary](tasks/rust/04-system-tray-doctor-and-release-binary.md) | `rust-v2` | `done` | `feat(rust): add native system tray, doctor CLI and release binary` | windowless tray, CLI, install script |
| rust-05 | [Rust Plugin Runtime](tasks/rust/05-rust-plugin-runtime.md) | `rust-v2` | `done` | `feat(rust): port plugin store, runtime, permissions and RPC host` | manifest, permissions, store, RPC host |

---

## Optional / Deferred Tasks

| ID | Task | Status | Notes |
|---|---|---|---|
| 19 | [LAN Self-Signed HTTPS](tasks/optional/19-lan-https-self-signed.md) | `deferred` | Unlocks Wake Lock & full PWA on LAN |
| 20 | [MCP Layout Server (`deck mcp`)](tasks/optional/20-mcp-layout-server.md) | `deferred` | Stdio MCP tools for AI layout editing |

---

## Blockers

_None._ (The earlier CoreAudio blocker was resolved: `IMMDevice.Activate` must be the first declared method in the COM interface, with `CLSCTX_ALL = 23`.)

---

## Session Handoff Notes

- **2026-11-28**: Initialized repo with `PLAN.md`, `AGENTS.md`, `STATUS.md`, and 18 core + 2 optional task specs. Ready to create branch `phase-1` and execute `tasks/01-monorepo-scaffold.md`.
- **2026-11-28**: Phase 1 complete on `phase-1` (tasks 01–03, 3 atomic commits, 48 tests passing, typecheck + build clean). Toolchain resolved to TypeScript 7.0.2 / Vitest 5.1.2 / Node 26.13.1. Notable decisions: relative imports use `.ts` specifiers with `allowImportingTsExtensions` + `rewriteRelativeImportExtensions`; `@deck/shared` is aliased in `vitest.config.ts`; the agent ships as TypeScript source and its `build` script is a typecheck (a `tsc` emit pulled shared sources outside `rootDir`). Awaiting explicit user approval to merge into `main` and begin Phase 2. No live Windows smoke test is required for Phase 1.
- **2026-11-28 (Phase 1 approved)**: merged `phase-1` into `main` with `--no-ff`, pushed `main`, created/pushed `phase-2`.
- **2026-11-28**: Phase 2 complete on `phase-2` (tasks 04–07, 4 atomic commits each pushed to `origin/phase-2`, 111 tests passing, typecheck + build clean). Live smoke test on `:7429` passed: `/api/hello` 200 with PIN + LAN URL, `/api/layout` 200, `/manage/` 200 placeholder, `PUT /api/layout` without `x-deck` 403, startup banner + ASCII QR printed. Notes: `ws` and `qrcode-terminal` added to `@deck/agent`; all client action frames are resolved server-side from the saved layout; guards use the *bound* port so ephemeral-port tests work. Awaiting approval to merge `phase-2` into `main`, push `main`, and start Phase 3.
- **2026-11-28 (Phase 2 approved)**: merged `phase-2` into `main` with `--no-ff`, pushed `main`, created/pushed `phase-3`.
- **2026-11-28 (Phase 3 complete)**: tasks 08–11 committed and pushed to `origin/phase-3`. Final verification: `npm run typecheck` 0 errors, `npm test` 14 files / 146 tests passing / 0 skipped. Live smoke on `:7429`: `/api/apps` returned 121 Start Menu apps, `GET /api/hello` + `/api/layout` 200, stats loop log present, 2 helper PowerShell processes and 1 long-lived `nvidia-smi` running, no stderr errors, clean SIGINT shutdown with zero orphan `powershell.exe`/`nvidia-smi.exe`. `/api/apps/icon` returns a valid PNG data URL; `apps.icon` payload uses `appId` (the worker reserves `id` for correlation). Server tests keep OS calls inert via `createNullPlatform()`; the CLI injects the real Win32 platform and disposes it on shutdown.
- **2026-11-28 (Phase 3 review fix)**: CPU utilization now computed from `previousCpu` before the snapshot is replaced; regression test injects CPU snapshots into `StatsService`. 147 tests passing. Approved to merge `phase-3` into `main` and start Phase 4.
- **2026-11-28 (Phase 3 approved)**: fix `59e6272` pushed, `phase-3` merged into `main` with `--no-ff`, `main` pushed, `phase-4` created and pushed.
- **2026-11-28 (Phase 4 complete)**: tasks 12–14 committed and pushed to `origin/phase-4`. Verification: `npm run typecheck` 0 errors, `npm test` 15 files / 156 tests, `npm run build` clean with legacy bundles. Live browser smoke at `:7429`: `/` served the built Deck UI, `?pin=` auto-paired and stripped the query string, 9 tiles rendered with a live Now Playing track, memory changed 72%→68% across two 2s telemetry ticks, and a simulated 320×568 viewport had zero horizontal/vertical overflow (`deckScrollW == clientW == 320`, `deckScrollH == clientH == 568`, max tile bottom 556). `/api/pair` now returns only the device summary (cookie-only auth on the phone).
- **2026-11-28 (Phase 4 approved)**: merged `phase-4` into `main` with `--no-ff`, pushed `main`, created/pushed `phase-5`.
- **2026-11-28 (Phase 5 approved)**: merged `phase-5` into `main` with `--no-ff`, pushed `main`, created/pushed `phase-6`.
- **2026-11-28 (Phase 5 complete)**: tasks 15–17 committed and pushed to `origin/phase-5`. Verification: `npm run typecheck` 0 errors, `npm test` 15 files / 156 tests, `npm run build` clean for both frontends. End-to-end browser smoke on `:7429`: `/manage/` served the built React UI with `/manage/assets/*` resolving 200; a phone tab auto-paired via `?pin=821676`; selecting the `lock` tile and renaming it to `Lock PC v2`, applying the Cyberpunk theme, then clicking **Save** updated the phone tab immediately over WS (`Lock PC v2`, `--accent: #f3e600`, `--background: #0d0221`, 9 tiles). Agent shut down cleanly.
- **2026-11-28 (Phase 6 complete)**: task 18 implemented and pushed to `origin/phase-6`. `npm run typecheck` 0 errors, `npm test` 16 files / 164 tests, `npm run build` clean. Live `node apps/agent/src/index.ts doctor`: PASS session 1 (interactive), WARN no Private inbound Allow rule for TCP 7420 (exact `netsh ... remoteip=localsubnet profile=Private` fix printed), WARN Wi-Fi profile `BIMBOP_PRO_5G` is Public (exact `Set-NetConnectionProfile` fix printed), PASS helpers + cached DLL, PASS both built frontends; doctor issued no blocking problems and mutated nothing. `scripts/install-autostart.ps1` / `uninstall-autostart.ps1` parse cleanly and use `New-ScheduledTaskPrincipal -LogonType InteractiveToken` with no `New-Service`/`sc.exe`. Optional tasks 19–20 untouched.
- **2026-11-29 (rust-01..04 complete)**: `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, and `cargo build --release -p deck-agent` all pass. Release binary `target/x86_64-pc-windows-gnu/release/deck-agent.exe` is 18,742,931 bytes with embedded UIs. Live smoke: tray launch had `MainWindowHandle=0`, `/api/hello` 200, `/` and `/manage/` both 200, `/api/apps` returned Start Menu apps, native CoreAudio volume read `{level:100,muted:false}`; second launch exited immediately (single instance); after stop, zero node/powershell orphans. `deck doctor` printed PASS/WARN diagnostics with fix commands. `scripts/install-rust-app.ps1` parses cleanly (not run — it would install a shortcut). Paused at the rust-04 checkpoint before rust-05.
- **2026-11-29 (rust-05 complete / Rust rewrite checkpoint)**: plugin core (`manifest`, `permissions`, `store`) and agent runtime/host ported with `granted: null` on install and permission-checked `http`/`command` widget/action execution; `/api/plugins*` routes and periodic `{type:"plugin"}` WS broadcast wired. All gates pass: fmt 0 diffs, clippy 0 warnings, workspace tests green, release build 19,758,892 bytes. Live smoke: `--headless --port 7429` installed a local fixture (200), granted permissions (200), listed it with `granted != null` (200). Known gaps retained from rust-03/04: app-icon PNG extraction and GSMTC artwork bytes are still `None`, tray `Restart Agent` is a no-op, and code-plugin child SDK calls (`ctx.net.fetch`/`ctx.storage`/`ctx.notify`) are not yet implemented over RPC. Awaiting approval to merge `rust-v2` into `main`.
- **2026-11-28 (final)**: Phase 6 approved; `phase-6` merged into `main` with `--no-ff`. All 18 core tasks across 6 phases are merged on `main`. Optional tasks 19 (LAN HTTPS) and 20 (MCP layout server) remain deferred in `tasks/optional/`.
- **2026-11-28 (Phase 7 complete)**: tasks 21–24 committed and pushed to `origin/phase-7`. `npm run typecheck` 0 errors, `npm test` 20 files / 200 tests, `npm run build` clean. Zero `dangerouslySetInnerHTML` in `apps/deck`/`apps/manage`. End-to-end smoke on `:7429`: installed a local code-plugin fixture through the Plugins tab (installed with `granted: null`), checked notify permission and granted it, dragged its widget onto the Shortcuts grid, clicked Save; the phone tab immediately rendered `Plugin live` with a `Press me` card button, and clicking it dispatched `plugin-card-action` over WS, which produced the toast `Card pressed / ping:{"from":"card"}`. Agent + plugin child shut down cleanly with zero lingering processes. Note: pre-existing `RUST_PLAN.md` and `tasks/rust/*.md` planning docs were present in the working tree and got included in the task-23 commit; they were not authored or modified as part of Phase 7 work. Awaiting approval to merge `phase-7` into `main`.
- **2026-11-28 (Phase 7 planned)**: Added Nookdeck-compatible Plugin System specs (`tasks/21`–`24`) for `phase-7`. Ready to create `phase-7` from `main` and execute `tasks/21-plugin-schema-and-manifest.md`.
- **2026-11-28 (Phase 8 planned)**: Added native Windows System Tray app spec (`tasks/25-windows-tray-app-and-shortcut.md`) for `phase-8` (`Deck.exe` compiled via built-in `csc.exe` + Start Menu shortcut).
- **2026-11-28 (Phase 8 complete)**: task 25 implemented and pushed to `origin/phase-8`. `npm run typecheck` 0 errors, `npm test` 20 files / 200 tests, `npm run build:app` clean (`csc.exe /target:winexe` produced `dist\Deck.exe`, 17,920 bytes). Live smoke: first launch had `MainWindowHandle=0` (no console), `GET /api/hello` → 200 with PIN, `~/.deck/logs/agent.log` written; second launch exited immediately leaving exactly one `Deck.exe`; after stopping `Deck.exe`, zero orphan `node.exe` (agent/plugin host) and zero helper `powershell.exe` remained. Both install/build scripts parse cleanly; `install-app.ps1` was not executed (it would install a Start Menu shortcut). Awaiting approval to merge `phase-8` into `main`.
- **2026-11-29 (Phase 7/8 merged)**: `phase-7` and `phase-8` merged into `main` with `--no-ff`; `main` pushed. `install-app.ps1` executed: `dist\Deck.exe` rebuilt and Start Menu `Deck.lnk` created. Fresh `npm run build` populated both `dist/` folders. Created `rust-v2` from `main`. Toolchain note: MSVC linker was unavailable, so WinLibs MinGW + `stable-x86_64-pc-windows-gnu` was installed and pinned in `.cargo/config.toml`; cargo targets GNU while keeping the same Rust 1.100.1 compiler.
