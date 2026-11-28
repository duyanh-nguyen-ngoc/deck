# Rust Task 04: Built-in System Tray, `doctor` CLI & Release Binary

- **Task ID**: `rust-04`
- **Branch**: `rust-v2`
- **Dependencies**: `rust-03`
- **TDD Required**: No (Windows GUI tray + registry integration; verify with `cargo build --release` + live launch/quit smoke test)

---

## Goal

Make `deck.exe` a true **windowless Windows System Tray app** (`#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]`) with single-instance protection, tray menu, `HKCU\...\Run` autostart toggle, `deck doctor` CLI subcommand, and Start Menu shortcut installer.

---

## Files to Create / Modify

- `d:\Deck\crates\deck-agent\Cargo.toml` (add `tray-icon`, `winreg`)
- `d:\Deck\crates\deck-agent\src\tray.rs`
- `d:\Deck\crates\deck-agent\src\doctor.rs`
- `d:\Deck\crates\deck-agent\src\main.rs`
- `d:\Deck\scripts\install-rust-app.ps1`

---

## Detailed Specification

1. **Windowless Tray Mode (Default when invoked with no CLI subcommand)**:
   - Uses `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]`.
   - Acquires Win32 named mutex (`Local\DeckAgentSingleInstance`). If already running, opens `http://localhost:7420/manage/` via `ShellExecuteW` and exits cleanly.
   - Spawns the Tokio runtime + Axum server on a background thread and runs a standard Win32 message loop (`GetMessageW` / `TranslateMessage` / `DispatchMessageW`) for `tray-icon` on the main thread.
   - **Tray Menu**:
     - `Deck — Running (:7420)` (disabled status item)
     - `Open Management UI` (`http://localhost:7420/manage/`)
     - `Pair a Phone…` (shows native MessageBox / opens `/manage/` with LAN URL + 6-digit PIN)
     - `Start with Windows` (checked item toggling `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\Deck` → `"<exePath>"`)
     - `Open Logs Folder` (`~/.deck/logs`)
     - `Quit` (triggers graceful Tokio shutdown + `PostQuitMessage(0)`)
   - Logs to `~/.deck/logs/deck.log` (rotated > 2 MB).
2. **CLI Mode (`deck doctor`, `deck --headless`, `deck --port <N>`)**:
   - When invoked with CLI args from a terminal, calls `AttachConsole(ATTACH_PARENT_PROCESS)` so stdout/stderr print normally in PowerShell.
   - `deck doctor`: checks interactive session (`SessionId > 0`), Windows Firewall inbound rule for port, Private vs Public network profile, and embedded frontend status.
3. **Release Build & Shortcut (`scripts/install-rust-app.ps1`)**:
   - Builds `apps/deck` + `apps/manage`, runs `cargo build --release -p deck-agent`, copies `target/release/deck.exe` to `%LOCALAPPDATA%\Deck\deck.exe`, and creates `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Deck.lnk`.

---

## Verification Commands

```powershell
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo build --release -p deck-agent
# Live Smoke Test:
# Launch target\release\deck.exe -> verify tray icon appears, zero console window, http://localhost:7420/api/hello returns 200, second launch opens /manage/ without duplicate process, Quit exits cleanly.
```

---

## Acceptance Criteria

- [ ] `target/release/deck.exe` is a single standalone binary with embedded `deck` + `manage` UIs and zero runtime dependency on Node.js or PowerShell.
- [ ] Launching `deck.exe` shows no console window, responds on `:7420`, and exits cleanly from tray Quit.
- [ ] `cargo fmt --check`, `cargo clippy -- -D warnings`, and `cargo test` pass cleanly.
- [ ] Committed atomically to `rust-v2` and pushed to `origin/rust-v2`.
