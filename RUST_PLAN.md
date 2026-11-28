# RUST_PLAN.md — Native Rust Rewrite (`deck.exe`)

> Goal: Replace the Node.js agent (`apps/agent`) and PowerShell 5.1 helpers with a **single native Windows binary (`deck.exe`, ~8 MB)** compiled with `rustc 1.100.1` / `cargo 1.100.1` (`x86_64-pc-windows-msvc`), while keeping `apps/deck` (Preact + Legacy Vite) and `apps/manage` (React 19 + Tailwind v4) **100% untouched** and embedded into `deck.exe` via `rust-embed`.

---

## 1. Architecture (`rust-v2` branch)

```text
deck.exe  (#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")])
├── System Tray & Lifecycle (tray-icon + Win32 CreateMutexW + HKCU Run)
│   └── Status, Open /manage/, Pair a Phone, Start with Windows, Open Logs, Quit
├── HTTP + WebSocket Server (tokio + axum + rust-embed)
│   ├── /            -> embedded apps/deck/dist
│   ├── /manage/     -> embedded apps/manage/dist (localhost-only)
│   ├── /ws          -> cookie + Origin-verified WS + 256 KB asset chunker
│   └── /api/*       -> exact JSON/status parity with apps/agent/src/server.ts
├── Core Security & State (crates/deck-core)
│   ├── schema + grid math + reflow + 256 KB WS asset chunker
│   ├── guard (loopback Host/Origin/x-deck: 1/JSON + WS Origin === Host)
│   ├── ratelimit (5/min/IP 429 + 20-fail global PIN rotation)
│   ├── pairing (SHA-256 + subtle::ConstantTimeEq + HttpOnly; SameSite=Lax)
│   └── config (~/.deck/layout.json atomic temp+rename + 20-snapshot undo)
└── Native Windows Layer (`windows` crate + `sysinfo` + `nvml-wrapper`)
    ├── Input: SendInput + KEYEVENTF_UNICODE + LockWorkStation + GetLastInputInfo
    ├── Audio: CoreAudio IMMDeviceEnumerator + IAudioEndpointVolume (native COM)
    ├── Media: WinRT GSMTC Now Playing + thumbnail artwork cache
    ├── Apps:  Start Menu .lnk + icon -> PNG extraction
    └── Stats: 2s CPU/RAM/Net/Uptime/Procs via sysinfo + optional NVML GPU
```

---

## 2. Target Workspace Layout

```text
d:\Deck\
├── Cargo.toml                         # Workspace: crates/deck-core, crates/deck-agent
├── crates/
│   ├── deck-core/
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── schema.rs              # Layout, Page, Item, Action, ClientMessage, ServerMessage
│   │       ├── grid.rs                # Bounds, overlap, find_first_fit, reflow_page, default_layout
│   │       ├── ws_frames.rs           # 256 KB UTF-8 WS asset chunker
│   │       ├── guard.rs               # Localhost Host/Origin/CSRF/JSON + WS Origin check
│   │       ├── ratelimit.rs           # Sliding-window PIN rate limiter
│   │       ├── pairing.rs             # 6-digit PIN, SHA-256 cookies, devices.json
│   │       ├── config.rs              # Atomic layout.json + 20-snapshot undo history
│   │       ├── webhooks.rs            # Bearer-hashed LAN webhooks + notification history
│   │       └── plugins/               # Manifest parser + permission matcher (Task 05)
│   └── deck-agent/
│       ├── Cargo.toml
│       └── src/
│           ├── main.rs                # Tray GUI default + CLI subcommands (headless, doctor)
│           ├── server.rs              # Axum HTTP + WS router + rust-embed static serving
│           ├── net.rs                 # LAN IPv4 + hostname discovery + terminal QR
│           ├── actions.rs             # Bounded macro + action runner
│           ├── stats.rs               # 2s sysinfo + 450-sample ring buffer + optional NVML
│           ├── weather.rs             # Open-Meteo reqwest client + 15-min cache
│           ├── doctor.rs              # Read-only Windows diagnostics
│           ├── tray.rs                # Single-instance mutex, tray-icon menu, HKCU Run
│           └── platform/
│               ├── mod.rs             # Platform trait + NullPlatform for unit tests
│               └── win32/             # SendInput, CoreAudio, GSMTC, .lnk PNG icons
└── tasks/rust/
    ├── 01-cargo-workspace-core-and-security.md
    ├── 02-axum-server-webhooks-and-embedded-ui.md
    ├── 03-native-windows-platform-and-telemetry.md
    ├── 04-system-tray-doctor-and-release-binary.md
    └── 05-rust-plugin-runtime.md
```

---

## 3. Rules & Verification Gates (Every Rust Task)

1. **Branch**: Work on `rust-v2` created from `main` (`git checkout main && git pull && git checkout -b rust-v2`).
2. **Per-Task Checks**:
   - `cargo fmt --check`
   - `cargo clippy --workspace --all-targets -- -D warnings`
   - `cargo test --workspace` (all passing, 0 ignored)
3. **Safety**: Unit tests **must** use `NullPlatform` / mocked `Platform` trait — never invoke real `SendInput`, `LockWorkStation`, `shell`, or volume mutations in `cargo test`.
4. **Atomic Commits & Push**: 1 commit per completed task (`feat(rust): ...`) + push immediately (`git push -u origin rust-v2`). Pause for user review before merging `rust-v2` into `main`.
