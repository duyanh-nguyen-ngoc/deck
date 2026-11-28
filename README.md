<h1 align="center">Deck</h1>

<p align="center"><b>Turn an old phone or tablet into a Stream Deck-style control panel and live system dashboard for your Windows PC.</b></p>

<p align="center">
  <a href="https://github.com/duyanh-nguyen-ngoc/deck/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/duyanh-nguyen-ngoc/deck/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-22d3ee"></a>
  <img alt="Node.js 26+" src="https://img.shields.io/badge/node-%3E%3D26-339933">
  <img alt="Windows 10/11" src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4">
</p>

Deck runs in your phone's browser over your local Wi-Fi — **no app, no account, no cloud**. Even older phones (iOS 12+ Safari, Chrome 60+) are supported out of the box via a legacy ES5 build, chunked WebSocket asset framing, and a silent-video keep-awake fallback.

---

## Features

| Area | What it does |
|---|---|
| **Shortcuts & Macros** | Launch Start Menu apps (with real extracted icons) and URLs, send Win32 `SendInput` hotkeys, type Unicode text, run shell commands, take screenshots, lock PC, or chain multi-step macros with delays. |
| **System Telemetry** | Live 2-second sampling for **CPU**, **Memory**, **GPU** (`nvidia-smi`), **Network RX/TX**, and **Uptime** with 15-minute sparklines/gauges/rings. Tap CPU/Memory to inspect top processes. |
| **Media & Volume** | Windows **Now Playing** (GSMTC) with track artwork, play/pause/next/previous transport, and **CoreAudio** master volume & mute controls. |
| **Everyday Widgets** | 5 clock styles (`digital`, `analog`, `flip`, `minimal`, `world`), **Open-Meteo** weather (no API key), and **LAN Webhooks** (`POST /api/push/:key`, `POST /api/notify`) for custom values & toast alerts. |
| **Visual Editor (`/manage/`)** | Localhost-only React 19 + Tailwind v4 studio with drag-and-drop grid editing, phone screen previews (`iPhone SE`, `iPhone 15`, `Android`, `iPad`), hotkey recorder, Windows app picker, 4 tile styles (`tint`, `solid`, `outline`, `ios`), theme presets, and 20-step Undo. |
| **Old-Phone Support** | Preact + `@vitejs/plugin-legacy` (`safari >= 12, chrome >= 60`), `<= 256 KB` WebSocket asset chunking, and silent looping `<video>` keep-awake over plain HTTP LAN. |

---

## Architecture

```text
┌─────────────────────────────┐         LAN (Wi-Fi)         ┌───────────────────────────────────┐
│   Phone / Tablet Browser    │ ◄──── HTTP + WebSocket ───► │  Local Agent (:7420)              │
│   apps/deck (Preact, ES5+)  │       Cookie Auth (PIN)     │  - node:http + ws                 │
└─────────────────────────────┘                             │  - Config + 20-step Undo (~/.deck)│
                                                            │  - Action & Macro Runner          │
┌─────────────────────────────┐      localhost only         │  - Dual PowerShell 5.1 Helpers    │
│   PC Browser (:7420/manage) │ ◄──── REST + CSRF Guard ──► │    • Input / Lock / CoreAudio DLL │
│   apps/manage (React 19)    │                             │    • GSMTC / Apps / Procs / Net   │
└─────────────────────────────┘                             └───────────────────────────────────┘
```

---

## Quick Start

### Requirements
- **Windows 10 / 11** (run inside your signed-in interactive desktop session)
- **Node.js 26+** (`npm` included)

### Install & Run

```powershell
git clone https://github.com/duyanh-nguyen-ngoc/deck.git
cd deck
npm install
npm run build
npm run dev
```

1. **Pair your phone**: Scan the QR code printed in the terminal (or open the printed `http://<LAN-IP>:7420` URL and enter the 6-digit PIN). Add it to your Home Screen for a full-screen panel.
2. **Customize your deck**: Open **`http://localhost:7420/manage/`** on your PC to drag tiles, bind Windows apps or hotkeys, pick a theme, and click **Save** (updates connected phones immediately).

---

## Windows Diagnostics & Autostart

Check firewall rules, network profile (`Private` vs `Public`), interactive session status, PowerShell helpers, and built web assets:

```powershell
node apps/agent/src/index.ts doctor
```

Register Deck to start automatically at sign-in in your **interactive desktop session** (Task Scheduler `InteractiveToken` — never a Session 0 Windows Service, which cannot access `SendInput`, CoreAudio, or GSMTC):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install-autostart.ps1
```

To remove the scheduled task:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/uninstall-autostart.ps1
```

---

## Security Model

- **Reference-only phone actions**: Phones send `{ type: "action", pageId, itemId }` only. The server resolves actions from its saved `layout.json` and never executes client-supplied action payloads.
- **PIN pairing & rate limiting**: 6-digit pairing PIN (`POST /api/pair`) is rate-limited to 5 failed attempts/IP/min (`429`) and auto-rotates after 20 total failures. Paired tokens are stored as SHA-256 hashes and verified with `crypto.timingSafeEqual`.
- **Cross-site WebSocket hijacking (CSWSH) protection**: `/ws` upgrades validate both the `HttpOnly; SameSite=Lax` device cookie and `Origin` matching the request `Host`.
- **Localhost-only management API**: `/manage/` and `/api/*` management routes reject non-loopback `Host` headers, cross-site `Origin`s, and mutations missing `x-deck: 1` + `application/json`.
- **Authenticated LAN webhooks**: `/api/push/:key` and `/api/notify` require `Authorization: Bearer <secret>` (hashed at rest).

---

## Project Structure & Development

```text
packages/shared   # Canonical schemas, grid math, reflow, 256 KB WS asset chunker
apps/agent        # Node.js 26+ TypeScript HTTP/WS agent, telemetry, Win32 helpers
apps/deck         # Phone touch panel (Preact + Vite Legacy for Safari 12+ / Chrome 60+)
apps/manage       # Desktop management studio (React 19 + Tailwind CSS v4 + Vite)
scripts/          # Interactive Task Scheduler autostart install/uninstall scripts
test/             # Vitest unit & integration test suite
```

```powershell
npm run typecheck   # Type-check all workspaces
npm test            # Run Vitest suite
npm run build       # Build shared, agent, deck, and manage
npm run dev         # Start local agent on :7420
```

---

## License

[MIT](LICENSE) · See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for dependencies and attributions.
