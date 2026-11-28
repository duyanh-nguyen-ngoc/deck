# Deck — Reverse-Engineered Nookdeck Blueprint & Implementation Plan

> Based on [`howznguyen/nookdeck`](https://github.com/howznguyen/nookdeck) (MIT). Tailored for Windows 10/11 using **Node.js v26+ (TypeScript)** + a persistent **PowerShell 5.1 P/Invoke worker** (no Bun or native C++ build toolchain required).

---

## 1. Reverse-Engineering `howznguyen/nookdeck`

### High-Level Architecture
Nookdeck is a **local-first LAN agent** (default port `7420`) that serves two separate web SPAs and bridges them to OS-level controls over HTTP + WebSocket:

```text
┌─────────────────────────────┐         LAN (Wi-Fi)         ┌──────────────────────────────┐
│   Old Phone / Tablet        │ ◄──── HTTP + WebSocket ───► │  Local Agent (:7420)         │
│   Browser / PWA (No App)    │       Cookie Auth (PIN)     │  - HTTP static + REST API    │
│   web/deck (Preact, ES5+)   │                             │  - WS state broadcaster      │
└─────────────────────────────┘                             │  - Config & undo store       │
                                                            │  - Action & macro executor   │
┌─────────────────────────────┐      localhost only         │  - OS Platform Adapter       │
│   PC Browser (:7420/manage) │ ◄──── REST + CSRF Guard ──► │    (Win32 / macOS / Linux)   │
│   web/manage (React 19)     │                             └──────────────────────────────┘
└─────────────────────────────┘
```

### Key Subsystems & Design Decisions
1. **Two Distinct Frontends + Shared Core**:
   - **Phone Deck (`web/deck`)**: Built with **Preact + Vite + `@vitejs/plugin-legacy`** so even old iPhones (iOS 12 Safari) and old Android browsers render smoothly. Includes a PWA manifest (`Add to Home Screen`) and a silent looping video / Wake Lock (`nosleep-video`) to prevent screen sleep.
   - **Management UI (`web/manage`)**: Built with **React + Tailwind CSS v4 + Vite**, served at `http://localhost:7420/manage/`. Provides a drag-and-drop grid editor, live phone-size preview, icon/app pickers, theme customizer, and QR pairing screen.
   - **Shared logic (`web/shared`)**: Icon catalog/aliases, grid reflow math, tile styles, lock/screenshot constants.
2. **Security & Pairing Model (`src/pairing.ts`, `src/guard.ts`)**:
   - **Phone Auth**: 6-digit rotating PIN + QR code (`http://<LAN-IP>:7420/?pin=XXXXXX`). Pairing returns a random token stored in an `HttpOnly; SameSite=Lax` cookie; the server stores only its `SHA-256` hash + expiry in `~/.deck/devices.json` and verifies with constant-time comparison.
   - **Management Isolation**: All `/api/*` management endpoints only accept `Host` in `localhost | 127.0.0.1 | [::1]` (blocks DNS rebinding), validate `Origin`, and require a custom CSRF header (`x-deck: 1`) + `application/json` on mutations.
3. **WebSocket Protocol (`src/ws-frames.ts`, `src/server.ts`)**:
   - **Chunked Asset Framing**: Old iOS Safari (`NSURLSession`) drops WebSocket frames over ~1 MB. Nookdeck splits icon/image asset maps into `≤ 256 KB` `{ type: "assets", assets }` frames before sending `{ type: "layout", layout, assetParts: n }`.
   - **Server → Phone Messages**: `assets`, `layout`, `stats` (every 2s), `media`, `weather`, `onair`, `pushed`, `notify`, `goto`, `reload`.
   - **Phone → Server Messages**: `action` (button tap / macro / media / volume / lock / screenshot), `processes` (live top processes on CPU tap), `ping`.
4. **Data Model (`src/config.ts`)**:
   - **Layout**: `{ version, theme, pages: Page[] }`. Each `Page` has `{ id, name, cols, rows, items: Item[] }`.
   - **Item**: Placed at `{ x, y, w, h }` with `kind: "button"` (label, icon, color, `style: "tint" | "solid" | "outline" | "ios"`, `action`) or `kind: "widget"` (`clock`, `cpu`, `memory`, `gpu`, `network`, `uptime`, `nowplaying`, `weather`, `value`, `notifications`, `onair`).
   - **Actions**: `open`, `hotkey`, `type`, `shell`, `media`, `volume`, `page`, `lock`, `screenshot`, `macro`, `sound`, `sound-stop`, `onair`, `mic`, `camera`.
5. **Windows Platform Strategy (`src/platform/win32/*`)**:
   - Nookdeck uses Bun's `bun:ffi` (`user32.dll` `SendInput` / `GetLastInputInfo`) plus a persistent PowerShell 5.1 helper (`helper.ps1`) for Windows GSMTC (Now Playing + artwork), Core Audio volume, installed app discovery/icon extraction, and top processes.
   - **Adaptation for this PC**: Using **Node.js + TypeScript** with `node:http` + `ws` and a **single persistent PowerShell 5.1 helper using C# `Add-Type` P/Invoke** provides `SendInput`, `LockWorkStation`, `GetLastInputInfo`, Core Audio volume, GSMTC Now Playing, and app icons with **zero native C++ compilation** and **zero extra runtimes**.

---

## 2. Implementation Plan (`d:\Deck`)

### Scope & Strategy
Build a clean-room, personal version (**Deck**) optimized for Windows 10/11 first (with a clean `Platform` interface so macOS/Linux can be added later). Skip unnecessary bloat for v1 (5-language i18n, native Swift/Go tray wrappers, Android APK, public plugin store) while keeping the architecture modular so any of them can be added cleanly.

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
│   │       ├── stats.ts          # 2s CPU/RAM/Net/GPU/Uptime sampler + ring buffer
│   │       ├── weather.ts        # Open-Meteo fetcher + cache (no API key)
│   │       ├── webhooks.ts       # /api/push/:key and /api/notify handlers
│   │       ├── net.ts            # LAN IPv4 + hostname discovery
│   │       └── platform/
│   │           ├── types.ts      # OS-agnostic Platform interface
│   │           ├── index.ts      # Platform selector
│   │           └── win32/
│   │               ├── index.ts  # Windows Platform implementation
│   │               ├── helper.ps1# Persistent PowerShell JSON-RPC worker (P/Invoke + GSMTC + Audio + Apps)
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
└── test/                         # Node built-in test runner (`node --test`) or Vitest
```

---

### Phased Execution Steps

#### Phase 1 — Monorepo Scaffold & Shared Core (`packages/shared`)
1. Initialize `d:\Deck` with `npm` workspaces (`packages/shared`, `apps/agent`, `apps/deck`, `apps/manage`) and `tsconfig.base.json`.
2. Implement `packages/shared/src/schema.ts`:
   - `Layout`, `Page`, `Item` (`button` | `widget`), `Action`, `Theme`, `WidgetKind`, `TileStyle`, and discriminated union types for all WS messages (`ServerMessage`, `ClientMessage`).
3. Implement `packages/shared/src/grid.ts`:
   - `validateLayout()` (bounds checking, overlap resolution, auto-placement for missing `x`/`y`, default starter layout with a Clock, CPU, RAM, Now Playing, Volume, Media, and Lock tiles).
4. Implement `packages/shared/src/ws-frames.ts`:
   - `splitAssets()` and `layoutFrames()` enforcing the `256 KB` per-frame cap.
5. **Verify**: Unit tests for grid placement, overlap handling, layout validation, and asset chunking pass.

#### Phase 2 — Local Agent Server, Security Guards & Pairing (`apps/agent`)
1. Implement `src/config.ts`:
   - Store config in `~/.mydeck/` (`layout.json`, `devices.json`, `history/`). Atomic writes via temp-file + rename. Keep last 20 layout snapshots for `POST /api/layout/undo`.
2. Implement `src/guard.ts`:
   - `localRequestError()` checking `Host`, `Origin`, `x-deck: 1` CSRF header, and `Content-Type: application/json` on state-changing routes.
3. Implement `src/pairing.ts` & `src/net.ts`:
   - Generate 6-digit PIN on startup (and on-demand rotation), compute LAN IPv4 addresses, render terminal QR code, issue `HttpOnly; SameSite=Lax` cookie on `POST /api/pair`, verify cookies with `crypto.timingSafeEqual` against SHA-256 hashes.
4. Implement `src/server.ts`:
   - Single `node:http` server + `ws` WebSocket server on `0.0.0.0:7420`.
   - Serve built `apps/deck/dist` at `/`, built `apps/manage/dist` at `/manage/`.
   - REST endpoints:
     - Phone-accessible: `POST /api/pair`, `GET /ws` (cookie-authenticated).
     - Localhost-only: `GET/PUT /api/layout`, `POST /api/layout/undo`, `GET /api/devices`, `DELETE /api/devices/:id`, `POST /api/pair/pin`, `GET /api/apps`, `GET /api/apps/icon`, `POST /api/push/:key`, `POST /api/notify`, `GET /api/hello`.
5. **Verify**: Integration tests confirming unauthenticated `/ws` is rejected (401), valid PIN pairs and sets cookie, non-localhost `Host` or missing `x-deck` header is rejected (403) on `/api/layout`.

#### Phase 3 — Windows Platform Adapter, Actions & Telemetry (`apps/agent/src/platform/win32`)
1. Build `helper.ps1` — a persistent, line-delimited JSON-RPC PowerShell 5.1 worker spawned once by `win32/index.ts` (auto-restarted if it exits):
   - **Input (`user32.dll` via `Add-Type`)**: `SendInput` for hotkey combos & Unicode text typing (`KEYEVENTF_UNICODE`), `LockWorkStation()`, `GetLastInputInfo()`.
   - **Audio (`CoreAudio` COM via `Add-Type`)**: Get/set master volume (0–100) and mute toggle.
   - **Media (Windows GSMTC WinRT APIs)**: Read current track title, artist, album, playback state, base64 thumbnail artwork; send play/pause, next, previous.
   - **Apps & Processes**: Enumerate Start Menu `.lnk` shortcuts + extract PNG icons (`System.Drawing.Icon.ExtractAssociatedIcon`); return top CPU/RAM processes.
2. Implement `src/platform/win32/keys.ts` & `src/actions.ts`:
   - Map normalized key strings (`ctrl+c`, `win+shift+s`, `alt+tab`, `f13`) to Win32 virtual key codes.
   - Handle `open` (`start ""`), `shell` (`cmd /c` / `powershell`), `hotkey`, `type`, `media`, `volume`, `lock`, `screenshot` (Snipping Tool `ms-screenclip:` or `win+shift+s`), `macro` (sequential steps with `delayMs` and recursion depth guard).
3. Implement `src/stats.ts` & `src/weather.ts`:
   - 2-second telemetry loop: CPU % (via `os.cpus()` delta), RAM used/total, network rx/tx rates, uptime, optional GPU via `nvidia-smi` / performance counter fallback; maintain a 15-minute ring buffer for sparklines.
   - Open-Meteo weather polling (cached 15 min, geocoding helper).
4. **Verify**: Unit tests for key mapping, macro execution, stats ring buffer; live Windows smoke test verifying volume read, media read, and `open` action.

#### Phase 4 — Phone Touch Panel (`apps/deck` — Preact + Vite Legacy)
1. Configure Vite with `@preact/preset-vite` and `@vitejs/plugin-legacy` targeting `safari >= 12, chrome >= 60`.
2. Build `client.ts`:
   - Auto-reconnecting WebSocket with exponential backoff, chunked `assets` frame assembly before applying `layout`, and optimistic tap feedback.
3. Build `Deck.tsx` & `Tile.tsx`:
   - PIN pairing screen (auto-submits if `?pin=` query param from QR code).
   - Fixed CSS Grid (`grid-template-columns: repeat(cols, 1fr)`) with `w × h` tile spans, horizontal swipe / page switcher bar, and 4 visual styles (`tint`, `solid`, `outline`, `ios`).
   - Wake Lock API + silent video fallback (`nosleep.ts`) so old phones stay awake on a desk stand.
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
   - Checks Windows Firewall inbound rule for port `7420`, network profile (Private vs Public), PowerShell helper health, and prints exact fix commands.
2. Add optional `install-autostart.ps1` (registers a Windows Task Scheduler logon task in the interactive desktop session — *never* a Windows Service, because Session 0 cannot use `SendInput` or GSMTC).
3. *(Optional)* Add an **MCP server mode** (`deck mcp`) exposing `get_layout`, `add_item`, `move_item`, `remove_item`, `set_theme`, `undo` over stdio so AI assistants can arrange your deck.

---

### Key Pitfalls
- **Windows Session 0 trap**: `SendInput`, Core Audio, and GSMTC only work in the signed-in interactive desktop session (`WinSta0`), never inside a Windows Service or headless SSH session.
- **Old iPhone WebSocket frame limit**: Always chunk icon/image assets at `≤ 256 KB` before sending `layout`, or iOS 15/16 Safari disconnects in a loop.
- **PowerShell startup latency**: Spawning `powershell.exe` per keypress takes ~300–500 ms. Keep **one** persistent child process communicating over stdin/stdout NDJSON so actions execute in `< 15 ms`.
- **Keyboard typing on Windows**: Use `SendInput` with `KEYEVENTF_UNICODE` for `type` actions rather than `VkKeyScanW` alone so symbols and non-US keyboard layouts don't produce wrong characters.
- **Security**: Never expose `/manage/` or `/api/layout` on LAN interfaces — enforce `Host` + `Origin` + `x-deck: 1` strictly on `localhost` / `127.0.0.1` / `[::1]`.
