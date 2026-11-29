<h1 align="center">Deck</h1>

<p align="center"><b>Turn an old phone or tablet into a Stream Deck-style control panel and live system dashboard for your Windows PC.</b></p>

<p align="center">
  <a href="https://github.com/duyanh-nguyen-ngoc/deck/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/duyanh-nguyen-ngoc/deck/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/duyanh-nguyen-ngoc/deck/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/duyanh-nguyen-ngoc/deck?color=22d3ee"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-22d3ee"></a>
  <img alt="Rust" src="https://img.shields.io/badge/rust-1.100%2B-orange">
  <img alt="Windows 10/11" src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4">
</p>

Deck runs in your phone's browser over your local Wi-Fi — **no phone app, no account, no cloud**. Even older phones (iOS 12+ Safari, Chrome 60+) are supported out of the box via a legacy ES5 build, chunked WebSocket asset framing, and a silent-video keep-awake fallback.

As of **v0.2.0**, Deck ships as a **single standalone native Windows binary (`deck-windows-x64.exe`)** written in Rust with the phone & management web UIs embedded directly inside the executable — **zero Node.js or PowerShell required at runtime**.

---

## Features

| Area | What it does |
|---|---|
| **Shortcuts & Macros** | Launch Start Menu apps and URLs, send native Win32 `SendInput` hotkeys, type Unicode text, run shell commands, take screenshots, lock PC, or chain multi-step macros with delays. |
| **System Telemetry** | Live 2-second sampling for **CPU**, **Memory**, **GPU** (NVML), **Network RX/TX**, and **Uptime** with 15-minute sparklines/gauges/rings. Tap CPU/Memory to inspect top processes. |
| **Media & Volume** | Native Windows **Now Playing** (GSMTC) with play/pause/next/previous transport, and **CoreAudio** master volume & mute controls. |
| **Everyday Widgets** | 5 clock styles (`digital`, `analog`, `flip`, `minimal`, `world`), **Open-Meteo** weather (no API key), and **LAN Webhooks** (`POST /api/push/:key`, `POST /api/notify`) for custom values & toast alerts. |
| **Plugin System** | Nookdeck-compatible `deck.json` / `nookdeck.json` manifests with **8 safe renderers** (`stat`, `gauge`, `text`, `list`, `chart`, `image`, `status`, `card` — zero raw HTML/JS on phone), explicit permission grants, no-code `http`/`command` pollers, and isolated subprocess RPC hosts. |
| **Visual Editor (`/manage/`)** | Localhost-only React 19 + Tailwind v4 studio with drag-and-drop grid editing, phone screen previews (`iPhone SE`, `iPhone 15`, `Android`, `iPad`), hotkey recorder, Windows app picker, 4 tile styles (`tint`, `solid`, `outline`, `ios`), theme presets, and 20-step Undo. |
| **System Tray App** | Windowless Windows System Tray icon with single-instance protection, **Start with Windows** (`HKCU\...\Run`) toggle, **Open `/manage/`**, **Pair a Phone…**, **Open Logs**, and **Quit**. |
| **Old-Phone Support** | Preact + `@vitejs/plugin-legacy` (`safari >= 12, chrome >= 60`), `<= 256 KB` WebSocket asset chunking, and silent looping `<video>` keep-awake over plain HTTP LAN. |

---

## Architecture

```text
deck-windows-x64.exe  (Single native Rust binary, windowless System Tray app)
├── System Tray (tray-icon + Win32 CreateMutexW + HKCU Run autostart)
├── HTTP + WebSocket Server (tokio + axum + rust-embed on 0.0.0.0:7420)
│   ├── /            -> embedded apps/deck/dist (Preact + Legacy ES5)
│   ├── /manage/     -> embedded apps/manage/dist (React 19, localhost-only)
│   ├── /ws          -> cookie + Origin-verified WS + 256 KB asset chunker
│   └── /api/*       -> pairing, layout + 20-step undo, webhooks, apps, plugins
└── Native Windows Layer (`windows` crate + `sysinfo` + `nvml-wrapper`)
    ├── Input: SendInput + KEYEVENTF_UNICODE + LockWorkStation + GetLastInputInfo
    ├── Audio: CoreAudio IMMDeviceEnumerator + IAudioEndpointVolume (native COM)
    ├── Media: WinRT GSMTC Now Playing
    ├── Apps:  Start Menu .lnk discovery
    └── Stats: 2s CPU/RAM/Net/Uptime/Procs + 450-sample ring buffer
```

---

## Quick Start

### Option 1 — Download Standalone Binary (Recommended)
1. Download **`deck-windows-x64.exe`** from the **[Latest Release](https://github.com/duyanh-nguyen-ngoc/deck/releases/latest)**.
2. Run `deck-windows-x64.exe` — it starts silently in your Windows System Tray (no console window, no Node.js needed).
3. Right-click the tray icon → **Open Management UI** (`http://localhost:7420/manage/`) to scan the QR code on your phone and customize your tiles.

### Option 2 — Build from Source (Rust + Node.js 26+)

```powershell
git clone https://github.com/duyanh-nguyen-ngoc/deck.git
cd deck
npm install
npm run build
powershell -ExecutionPolicy Bypass -File scripts/install-rust-app.ps1
```

Or build the release binary directly with Cargo:

```powershell
cargo build --release -p deck-agent
```

---

## Windows Diagnostics

Check interactive session status, Windows Firewall rules, network profile (`Private` vs `Public`), and embedded frontends:

```powershell
.\target\x86_64-pc-windows-gnu\release\deck-agent.exe doctor
```

---

## Security Model

- **Reference-only phone actions**: Phones send `{ type: "action", pageId, itemId }` only. The server resolves actions from its saved `layout.json` and never executes client-supplied action payloads.
- **PIN pairing & rate limiting**: 6-digit pairing PIN (`POST /api/pair`) is rate-limited to 5 failed attempts/IP/min (`429`) and auto-rotates after 20 total failures. Paired tokens are stored as SHA-256 hashes and verified with `subtle::ConstantTimeEq`.
- **Cross-site WebSocket hijacking (CSWSH) protection**: `/ws` upgrades validate both the `HttpOnly; SameSite=Lax` device cookie and `Origin` matching the request `Host`.
- **Localhost-only management API**: `/manage/` and `/api/*` management routes reject non-loopback `Host` headers, cross-site `Origin`s, and mutations missing `x-deck: 1` + `application/json`.
- **Permission-gated plugins**: Installed plugins start with `granted: null` and never run until explicitly approved in `/manage/`.
- **Authenticated LAN webhooks**: `/api/push/:key` and `/api/notify` require `Authorization: Bearer <secret>` (hashed at rest).

---

## Project Structure & Development

```text
crates/deck-core   # Pure Rust core: schema, grid math, 256 KB chunker, guards, pairing, config, plugins
crates/deck-agent  # Axum HTTP/WS server, rust-embed UIs, Win32 native layer, tray app, doctor CLI
packages/shared    # TypeScript shared schema/grid/framing (used by web UIs & reference tests)
apps/deck          # Phone touch panel (Preact + Vite Legacy for Safari 12+ / Chrome 60+)
apps/manage        # Desktop management studio (React 19 + Tailwind CSS v4 + Vite)
apps/agent         # Reference Node.js 26+ TypeScript agent
scripts/           # Build & Start Menu shortcut installers
```

```powershell
# Rust checks & tests
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# Frontend & TypeScript checks
npm run typecheck
npm test
npm run build
```

---

## License

[MIT](LICENSE) · See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for dependencies and attributions.
