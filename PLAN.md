# Deck — Architecture & Implementation Plan

> Deck is an independent project: a personal Stream Deck-style control panel and dashboard for Windows 10/11, built with **Node.js v26+ (TypeScript)** + a persistent **PowerShell 5.1 P/Invoke worker** (no Bun or native C++ build toolchain required).

---

## 1. Architecture Overview

### High-Level Architecture
Deck is a **local-first LAN agent** (default port `7420`) that serves two separate web SPAs and bridges them to OS-level controls over HTTP + WebSocket:

```text
┌─────────────────────────────┐         LAN (Wi-Fi)         ┌──────────────────────────────┐
│   Old Phone / Tablet        │ ◄──── HTTP + WebSocket ───► │  Local Agent (:7420)         │
│   Browser / PWA (No App)    │       Cookie Auth (PIN)     │  - HTTP static + REST API    │
│   apps/deck (Preact, ES5+)  │                             │  - WS state broadcaster      │
└─────────────────────────────┘                             │  - Config & undo store       │
                                                            │  - Action & macro executor   │
┌─────────────────────────────┐      localhost only         │  - OS Platform Adapter       │
│   PC Browser (:7420/manage) │ ◄──── REST + CSRF Guard ──► │    (Win32 / macOS / Linux)   │
│   apps/manage (React 19)    │                             └──────────────────────────────┘
└─────────────────────────────┘
```

### Key Subsystems & Design Decisions
1. **Two Distinct Frontends + Shared Core**:
   - **Phone Deck (`apps/deck`)**: Built with **Preact + Vite + `@vitejs/plugin-legacy`** so even old iPhones (iOS 12 Safari) and old Android browsers render smoothly. Includes a PWA manifest (`Add to Home Screen`) and a silent looping video / Wake Lock (`nosleep-video`) to prevent screen sleep.
   - **Management UI (`apps/manage`)**: Built with **React + Tailwind CSS v4 + Vite**, served at `http://localhost:7420/manage/`. Provides a drag-and-drop grid editor, live phone-size preview, icon/app pickers, theme customizer, and QR pairing screen.
   - **Shared logic (`packages/shared`)**: Icon catalog/aliases, grid reflow math, tile styles, lock/screenshot constants.
2. **Security & Pairing Model (`src/pairing.ts`, `src/guard.ts`)**:
   - **Phone Auth**: 6-digit rotating PIN + QR code (`http://<LAN-IP>:7420/?pin=XXXXXX`). Pairing returns a random token stored in an `HttpOnly; SameSite=Lax` cookie; the server stores only its `SHA-256` hash + expiry in `~/.deck/devices.json` and verifies with constant-time comparison.
   - **Management Isolation**: All `/api/*` management endpoints only accept `Host` in `localhost | 127.0.0.1 | [::1]` (blocks DNS rebinding), validate `Origin`, and require a custom CSRF header (`x-deck: 1`) + `application/json` on mutations.
3. **WebSocket Protocol (`src/ws-frames.ts`, `src/server.ts`)**:
   - **Chunked Asset Framing**: Old iOS Safari (`NSURLSession`) drops WebSocket frames over ~1 MB. Deck splits icon/image asset maps into `≤ 256 KB` `{ type: "assets", assets }` frames before sending `{ type: "layout", layout, assetParts: n }`.
   - **Server → Phone Messages**: `assets`, `layout`, `stats` (every 2s), `media`, `weather`, `onair`, `pushed`, `notify`, `goto`, `reload`.
   - **Phone → Server Messages**: `action` (button tap / macro / media / volume / lock / screenshot), `processes` (live top processes on CPU tap), `ping`.
4. **Data Model (`src/config.ts`)**:
   - **Layout**: `{ version, theme, pages: Page[] }`. Each `Page` has `{ id, name, cols, rows, items: Item[] }`.
   - **Item**: Placed at `{ x, y, w, h }` with `kind: "button"` (label, icon, color, `style: "tint" | "solid" | "outline" | "ios"`, `action`) or `kind: "widget"` (`clock`, `cpu`, `memory`, `gpu`, `network`, `uptime`, `nowplaying`, `weather`, `value`, `notifications`, `onair`).
   - **Actions**: `open`, `hotkey`, `type`, `shell`, `media`, `volume`, `page`, `lock`, `screenshot`, `macro`, `sound`, `sound-stop`, `onair`, `mic`, `camera`.
5. **Windows Platform Strategy (`src/platform/win32/*`)**:
   - **Node.js + TypeScript** with `node:http` + `ws`, plus **persistent PowerShell 5.1 helpers using C# `Add-Type` P/Invoke**, provide `SendInput`, `LockWorkStation`, `GetLastInputInfo`, Core Audio volume, GSMTC Now Playing, and app icons with **zero native C++ compilation** and **zero extra runtimes**.

---

## 2. Implementation Plan (`d:\Deck`)

### Scope & Strategy
Build **Deck** optimized for Windows 10/11 first (with a clean `Platform` interface so macOS/Linux can be added later). Skip unnecessary bloat for v1 (5-language i18n, native Swift/Go tray wrappers, Android APK, public plugin store) while keeping the architecture modular so any of them can be added cleanly.

### Target Directory Structure
```text
d:\Deck\
├── package.json                  # npm workspaces root (agent, deck, manage, shared)
├── tsconfig.base.json
├── packages/
│   └── shared/                   # Shared TS types, grid/reflow math, validation, constants
│       ├── package.json
│       └── src/
│           ├── schema.ts         # Layout, Page, Item, Action, Widget, Theme, WS frame types
│           ├── grid.ts           # Auto-placement, bounds/overlap validation, reflow
│           ├── ws-frames.ts      # 256 KB asset chunker for old mobile browsers
│           └── index.ts
├── apps/
│   ├── agent/                    # Node.js + TS local server (:7420)
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.ts          # CLI entrypoint (start, doctor, pair, service)
│   │       ├── server.ts         # node:http + ws server, static serving, REST + WS router
│   │       ├── guard.ts          # Localhost/DNS-rebinding/Origin/CSRF protection
│   │       ├── pairing.ts        # 6-digit PIN, QR payload, cookie auth, devices.json
│   │       ├── config.ts         # Atomic layout.json load/save + undo history stack
│   │       ├── actions.ts        # Action dispatcher + sequential macro runner
│   │       ├── ratelimit.ts      # Per-IP attempt limiter for PIN pairing
│   │       ├── stats.ts          # 2s CPU/RAM/Net/GPU/Uptime sampler + ring buffer
│   │       ├── weather.ts        # Open-Meteo fetcher + cache (no API key)
│   │       ├── webhooks.ts       # /api/push/:key and /api/notify handlers
│   │       ├── net.ts            # LAN IPv4 + hostname discovery
│   │       └── platform/
│   │           ├── types.ts      # OS-agnostic Platform interface
│   │           ├── index.ts      # Platform selector
│   │           └── win32/
│   │               ├── index.ts  # Windows Platform implementation
│   │               ├── helper.ps1# Persistent PowerShell JSON-RPC worker (P/Invoke + GSMTC + Audio + Apps + Net counters)
│   │               ├── native.cs # C# P/Invoke + CoreAudio interop, compiled once to a cached DLL
│   │               └── keys.ts   # Hotkey string ("ctrl+shift+s") -> Win32 VK codes
│   ├── deck/                     # Phone Touch Panel (Preact + Vite + legacy plugin)
│   │   ├── package.json
│   │   ├── index.html
│   │   ├── public/manifest.webmanifest
│   │   └── src/
│   │       ├── main.tsx
│   │       ├── client.ts         # Auto-reconnecting WS client + chunked asset assembler
│   │       ├── nosleep.ts        # Wake Lock API + silent video fallback for old phones
│   │       ├── Deck.tsx          # Swipeable page grid, header, PIN pairing screen, toast/notify
│   │       ├── Tile.tsx          # Button & widget tile shell (tint/solid/outline/ios styles)
│   │       ├── widgets/
│   │       │   ├── ClockWidget.tsx      # Digital, Analog, Flip, Minimal, World
│   │       │   ├── MetricWidget.tsx     # CPU/RAM/GPU/Net/Uptime + SVG sparkline/gauge/ring
│   │       │   ├── NowPlayingWidget.tsx # Artwork, track info, play/pause/next/prev, volume
│   │       │   ├── WeatherWidget.tsx    # Current + forecast from Open-Meteo
│   │       │   └── ValueWidget.tsx      # Webhook-pushed live value & notifications
│   │       └── deck.css          # CSS variables for themes, responsive grid, touch feedback
│   └── manage/                   # Desktop Management UI (React 19 + Tailwind v4 + Vite)
│       ├── package.json
│       ├── index.html
│       └── src/
│           ├── main.tsx
│           ├── api.ts            # Typed fetch wrapper with x-deck: 1 CSRF header
│           ├── App.tsx           # Sidebar layout (Grid Editor, Theme, Devices, Settings)
│           └── components/
│               ├── GridEditor.tsx    # Drag-and-drop & resize grid with phone-size frame preview
│               ├── TileInspector.tsx # Edit button action, hotkey recorder, app/icon/color/style
│               ├── ThemeEditor.tsx   # Mode, accent, tile style, radius, gap, presets
│               ├── PairingModal.tsx  # QR code + 6-digit PIN + paired device list/revoke
│               └── DeviceFrame.tsx   # Screen size presets (iPhone SE, Pro Max, Android, iPad)
└── test/                         # Vitest (shares Vite config/transforms with the frontends)
```

---

### Phased Execution Steps

#### Phase 1 — Monorepo Scaffold & Shared Core (`packages/shared`)
1. Initialize `d:\Deck` with `npm` workspaces (`packages/shared`, `apps/agent`, `apps/deck`, `apps/manage`) and `tsconfig.base.json`.
2. Implement `packages/shared/src/schema.ts`:
   - `Layout`, `Page`, `Item` (`button` | `widget`), `Action`, `Theme`, `WidgetKind`, `TileStyle`, and discriminated union types for all WS messages (`ServerMessage`, `ClientMessage`).
   - `ClientMessage` `action` frames carry **only references** — `{ type: "action", pageId, itemId }` (plus `{ control: "play" | "next" | "volume", value? }` for built-in widget controls). The phone never sends an `Action` definition; the server resolves it from its own saved layout.
3. Implement `packages/shared/src/grid.ts`:
   - `validateLayout()` (bounds checking, overlap resolution, auto-placement for missing `x`/`y`, default starter layout with a Clock, CPU, RAM, Now Playing (with built-in volume bar), Volume Up/Down buttons, Media, and Lock tiles).
4. Implement `packages/shared/src/ws-frames.ts`:
   - `splitAssets()` and `layoutFrames()` enforcing the `256 KB` per-frame cap.
5. **Verify**: Unit tests for grid placement, overlap handling, layout validation, and asset chunking pass.

#### Phase 2 — Local Agent Server, Security Guards & Pairing (`apps/agent`)
1. Implement `src/config.ts`:
   - Store config in `~/.deck/` (`layout.json`, `devices.json`, `history/`). Atomic writes via temp-file + rename. Keep last 20 layout snapshots for `POST /api/layout/undo`.
2. Implement `src/guard.ts`:
   - `localRequestError()` checking `Host`, `Origin`, `x-deck: 1` CSRF header, and `Content-Type: application/json` on state-changing routes.
3. Implement `src/pairing.ts` & `src/net.ts`:
   - Generate 6-digit PIN on startup (and on-demand rotation), compute LAN IPv4 addresses, render terminal QR code, issue `HttpOnly; SameSite=Lax` cookie on `POST /api/pair`, verify cookies with `crypto.timingSafeEqual` against SHA-256 hashes.
   - **Brute-force protection** (`src/ratelimit.ts`): max 5 failed `POST /api/pair` attempts per IP per minute (429 after), and auto-rotate the PIN after 20 total failures; log failures to the console.
4. Implement `src/server.ts`:
   - Single `node:http` server + `ws` WebSocket server on `0.0.0.0:7420`.
   - Serve built `apps/deck/dist` at `/`, built `apps/manage/dist` at `/manage/`.
   - REST endpoints:
     - Phone-accessible: `POST /api/pair` (rate-limited), `GET /ws` (cookie-authenticated **and** `Origin` must match the request `Host` — a LAN IP or localhost on port 7420 — to block cross-site WebSocket hijacking).
     - LAN-accessible webhooks: `POST /api/push/:key`, `POST /api/notify` — authenticated with a per-webhook secret (`Authorization: Bearer <secret>`, stored hashed, managed in `/manage/`) so Home Assistant / scripts on other machines can push values.
     - Localhost-only: `GET/PUT /api/layout`, `POST /api/layout/undo`, `GET /api/devices`, `DELETE /api/devices/:id`, `POST /api/pair/pin`, `GET /api/apps`, `GET /api/apps/icon`, `GET/POST/DELETE /api/webhooks`, `GET /api/hello`.
   - WS `action` handler resolves `pageId`/`itemId` against the saved layout and rejects unknown IDs; client-supplied action payloads are never executed.
5. **Verify**: Integration tests confirming unauthenticated `/ws` is rejected (401), `/ws` with a foreign `Origin` is rejected (403), valid PIN pairs and sets cookie, 6th bad PIN within a minute returns 429, non-localhost `Host` or missing `x-deck` header is rejected (403) on `/api/layout`, webhook without a valid secret is rejected (401), and an `action` frame with an unknown `itemId` or an inline action body executes nothing.

#### Phase 3 — Windows Platform Adapter, Actions & Telemetry (`apps/agent/src/platform/win32`)
1. Build `helper.ps1` — a persistent, line-delimited JSON-RPC PowerShell 5.1 worker spawned by `win32/index.ts` (auto-restarted if it exits):
   - **Encoding**: first lines set `[Console]::InputEncoding` and `[Console]::OutputEncoding` to UTF-8 (no BOM); Node spawns it with `-NoProfile -NonInteractive -ExecutionPolicy Bypass` and reads/writes UTF-8, so non-ASCII track titles and `type` text round-trip correctly.
   - **Protocol**: every request carries an `id`; responses echo it and may arrive out of order. Fast calls (input, lock, volume) run inline; slow calls (GSMTC reads + artwork, app/icon enumeration, process lists) run in a `RunspacePool` so they never stall a hotkey. Two processes are used: an **input helper** (SendInput/lock/volume only) and a **media helper** (GSMTC, apps, processes, net counters), so a hung WinRT call cannot block keypresses.
   - **Startup cost**: `native.cs` is compiled once with `Add-Type -OutputAssembly` to `~/.deck/cache/native-<hash>.dll` and later loaded with `Add-Type -Path`, avoiding ~1–2 s of `csc` compilation per helper start.
   - **Input (`user32.dll`)**: `SendInput` for hotkey combos & Unicode text typing (`KEYEVENTF_UNICODE`), `LockWorkStation()`, `GetLastInputInfo()`.
   - **Audio (`CoreAudio` COM interop in `native.cs`)**: Get/set master volume (0–100) and mute toggle.
   - **Media (Windows GSMTC WinRT APIs)**: Load types via `[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]` and await `IAsyncOperation` with the `WindowsRuntimeSystemExtensions.AsTask` reflection pattern (with timeouts). Read title, artist, album, playback state, base64 thumbnail artwork (cached by track); send play/pause, next, previous. *Budget extra time — this is the fiddliest part of Phase 3.*
   - **Apps & Processes**: Enumerate Start Menu `.lnk` shortcuts + extract PNG icons (`System.Drawing.Icon.ExtractAssociatedIcon`); return top CPU/RAM processes.
   - **Network**: Per-adapter byte counters (`Get-NetAdapterStatistics` or `\Network Interface(*)\Bytes Received/sec` performance counters) returned on demand for the stats loop.
2. Implement `src/platform/win32/keys.ts` & `src/actions.ts`:
   - Map normalized key strings (`ctrl+c`, `win+shift+s`, `alt+tab`, `f13`) to Win32 virtual key codes.
   - Handle `open` (`start ""`), `shell` (`cmd /c` / `powershell`), `hotkey`, `type`, `media`, `volume`, `lock`, `screenshot` (Snipping Tool `ms-screenclip:` or `win+shift+s`), `macro` (sequential steps with `delayMs` and recursion depth guard).
3. Implement `src/stats.ts` & `src/weather.ts`:
   - 2-second telemetry loop: CPU % (via `os.cpus()` delta), RAM used/total (`os.totalmem/freemem`), network rx/tx rates (delta of media-helper byte counters — Node has no built-in API), uptime; maintain a 15-minute ring buffer for sparklines.
   - GPU (optional): one long-lived `nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits -l 2` child process parsed line by line (never spawned per sample); fallback to `\GPU Engine(*)\Utilization Percentage` counters via the media helper for AMD/Intel; hide the widget if neither is available.
   - Open-Meteo weather polling (cached 15 min, geocoding helper).
4. **Verify**: Unit tests for key mapping, macro execution, stats ring buffer; live Windows smoke test verifying volume read, media read, and `open` action.

#### Phase 4 — Phone Touch Panel (`apps/deck` — Preact + Vite Legacy)
1. Configure Vite with `@preact/preset-vite` and `@vitejs/plugin-legacy` targeting `safari >= 12, chrome >= 60`.
2. Build `client.ts`:
   - Auto-reconnecting WebSocket with exponential backoff, chunked `assets` frame assembly before applying `layout`, and optimistic tap feedback.
3. Build `Deck.tsx` & `Tile.tsx`:
   - PIN pairing screen (auto-submits if `?pin=` query param from QR code).
   - Fixed CSS Grid (`grid-template-columns: repeat(cols, 1fr)`) with `w × h` tile spans, horizontal swipe / page switcher bar, and 4 visual styles (`tint`, `solid`, `outline`, `ios`).
   - Keep-awake (`nosleep.ts`) so old phones stay awake on a desk stand. **Note:** the Wake Lock API, service workers and full PWA install require a secure context (HTTPS or `localhost`). Over plain `http://<LAN-IP>:7420` `navigator.wakeLock` is undefined, so the **silent looping video is the primary path** (started on first tap), with Wake Lock used only when `window.isSecureContext` is true. The manifest still enables basic "Add to Home Screen" on iOS. Optional self-signed HTTPS is deferred to Phase 6.
4. Build Widgets:
   - `ClockWidget` (digital, analog, flip, minimal, world), `MetricWidget` (CPU/RAM/GPU/Net/Uptime with SVG sparkline/gauge/ring + tap CPU to open live process sheet), `NowPlayingWidget` (blurred artwork backdrop, transport buttons, volume bar), `WeatherWidget`, `ValueWidget` (webhook values + toast notifications).
5. **Verify**: `npm run build` produces legacy + modern bundles; open on desktop & mobile viewport (including `320×568` iPhone SE size) to confirm zero overflow and smooth WS updates.

#### Phase 5 — Desktop Management UI (`apps/manage` — React 19 + Tailwind v4)
1. Build `App.tsx` with a clean sidebar: **Layout Editor**, **Theme**, **Devices & Pairing**, **Webhooks / Status**.
2. Build `GridEditor.tsx` + `DeviceFrame.tsx`:
   - Render the interactive grid inside a selectable phone frame (`iPhone SE`, `iPhone 15`, `Android`, `iPad`, custom).
   - Support adding buttons/widgets from a palette, dragging tiles to move, resizing (`1×1` up to `4×3`), switching/adding/deleting pages, Undo, and **Save** (immediately pushes updated layout to all connected phones via WS).
3. Build `TileInspector.tsx`:
   - Action type selector, visual hotkey recorder, installed Windows app picker (with real extracted icons from `/api/apps`), icon/emoji picker, color swatches, tile style (`tint`/`solid`/`outline`/`ios`), widget-specific options.
4. Build `ThemeEditor.tsx` & `PairingModal.tsx`:
   - Built-in theme presets (Dark, Light, Tokyo Night, Catppuccin, Cyberpunk) + custom accent/background/radius/gap sliders.
   - QR code generator (`qrcode-generator`), live PIN display + regenerate button, connected device list with Revoke.
5. **Verify**: Full end-to-end flow — edit a tile in `/manage/`, click Save, verify the phone tab at `/` updates immediately and tapping the tile triggers the Windows action.

#### Phase 6 — Windows Ergonomics & Optional Power-User Extensions
1. Add `deck doctor` CLI command:
   - Checks Windows Firewall inbound rule for port `7420` (including the case where the first-run `node.exe` firewall prompt was dismissed or only "Public" was blocked/allowed), network profile (Private vs Public), PowerShell helper health and cached DLL, and prints exact fix commands.
2. Add optional `install-autostart.ps1` (registers a Windows Task Scheduler logon task in the interactive desktop session — *never* a Windows Service, because Session 0 cannot use `SendInput` or GSMTC).
3. *(Optional)* Add self-signed **HTTPS on the LAN port** (generate a local CA, show install instructions/QR for the phone) to unlock Wake Lock, service workers and full PWA install.
4. *(Optional)* Add an **MCP server mode** (`deck mcp`) exposing `get_layout`, `add_item`, `move_item`, `remove_item`, `set_theme`, `undo` over stdio so AI assistants can arrange your deck.

#### Phase 7 — Plugin System (Compatible with Nookdeck Manifests)
1. **Shared Schema & Manifest Validator (`tasks/21`)**: Extend `@deck/shared` with `widget: "plugin"`, `action: { type: "plugin" }`, `{ type: "plugin", items }` WS push, `{ type: "plugin-card-action" }` reference-only client frames, and 8 safe renderers (`stat`, `gauge`, `text`, `list`, `chart`, `image`, `status`, `card`). Parse `deck.json` and `nookdeck.json` manifests strictly.
2. **Plugin Store & No-Code Runtime (`tasks/22`)**: Install from local path or GitHub URL into `~/.deck/plugins/<id>/`, require explicit permission grants (`granted: null` on install), run `http` (host-allowlisted) and `command` (`shell`-gated) pollers/actions, and expose localhost-only `/api/plugins*`.
3. **Isolated Code-Plugin Host (`tasks/23`)**: Run `main` code plugins in isolated Node child processes over NDJSON stdio RPC with permission-checked `ctx.net.fetch`, scoped `ctx.storage` (`~/.deck/plugin-data/<id>.json`), `ctx.notify`, and bounded log buffers.
4. **Phone Renderers & Manage Plugins Tab (`tasks/24`)**: Render all 8 safe plugin renderers in `apps/deck` (no raw HTML/JS), and manage/install/grant/configure/place plugins in `apps/manage`.

#### Phase 8 — Native Windows System Tray App (`Deck.exe`)
1. **Tray App & Start Menu Shortcut (`tasks/25`)**: Compile `apps/tray/DeckTray.cs` via built-in .NET Framework `csc.exe /target:winexe` into a windowless `dist/Deck.exe` with single-instance mutex, Windows Job Object child-process cleanup, tray menu (Open Management UI, Pair a Phone, Restart/Stop, Start with Windows, Open Logs, Quit), and `scripts/install-app.ps1` Start Menu shortcut.

---

### Key Pitfalls
- **Windows Session 0 trap**: `SendInput`, Core Audio, and GSMTC only work in the signed-in interactive desktop session (`WinSta0`), never inside a Windows Service or headless SSH session.
- **Old iPhone WebSocket frame limit**: Always chunk icon/image assets at `≤ 256 KB` before sending `layout`, or iOS 15/16 Safari disconnects in a loop.
- **PowerShell startup latency**: Spawning `powershell.exe` per keypress takes ~300–500 ms. Keep **one** persistent child process communicating over stdin/stdout NDJSON so actions execute in `< 15 ms`.
- **Keyboard typing on Windows**: Use `SendInput` with `KEYEVENTF_UNICODE` for `type` actions rather than `VkKeyScanW` alone so symbols and non-US keyboard layouts don't produce wrong characters.
- **Security**: Never expose `/manage/` or `/api/layout` on LAN interfaces — enforce `Host` + `Origin` + `x-deck: 1` strictly on `localhost` / `127.0.0.1` / `[::1]`.
- **Never execute client-supplied actions**: phones send `itemId` references only; a paired phone (or stolen cookie) must not be able to run arbitrary `shell` commands.
- **PIN brute force**: a 6-digit PIN is only 10⁶ combinations — rate-limit pairing per IP and rotate the PIN after repeated failures.
- **Cross-site WebSocket hijacking**: check `Origin` on the `/ws` upgrade, not just the cookie.
- **Secure-context APIs over HTTP**: Wake Lock, service workers and some PWA features don't exist on `http://<LAN-IP>`; design the phone UI to work fully without them.
- **PowerShell 5.1 encoding**: default stdout uses the OEM codepage — force UTF-8 on both ends or non-ASCII text is corrupted.
- **Node 26 type stripping**: the agent can run `.ts` directly in dev, but avoid `enum`, `namespace` and constructor parameter properties (or keep a `tsc` build) so this works.
