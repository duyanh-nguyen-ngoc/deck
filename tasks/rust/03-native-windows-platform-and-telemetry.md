# Rust Task 03: Native Windows Platform (`windows` crate) & Telemetry

- **Task ID**: `rust-03`
- **Branch**: `rust-v2`
- **Dependencies**: `rust-02`
- **TDD Required**: **Yes** (action runner, hotkey parser, stats ring buffer with `NullPlatform`) + **Live Read-Only Windows Smoke Test**

---

## Goal

Implement the `Platform` trait, `ActionRunner` (with bounded macro execution), `Win32Platform` using Microsoft's `windows` crate (replacing PowerShell helpers and `native.cs` completely), and the 2-second `sysinfo` + optional NVML telemetry loop.

---

## Files to Create / Modify

- `d:\Deck\crates\deck-agent\src\platform\mod.rs` (`Platform` async trait + `NullPlatform`)
- `d:\Deck\crates\deck-agent\src\platform\win32\mod.rs`
- `d:\Deck\crates\deck-agent\src\platform\win32\keys.rs` (hotkey string → `VIRTUAL_KEY`)
- `d:\Deck\crates\deck-agent\src\platform\win32\input.rs` (`SendInput` chords + `KEYEVENTF_UNICODE`, `LockWorkStation`, `GetLastInputInfo`)
- `d:\Deck\crates\deck-agent\src\platform\win32\audio.rs` (CoreAudio `IMMDeviceEnumerator` + `IAudioEndpointVolume`, returning `Ok(None)` gracefully if no render endpoint exists)
- `d:\Deck\crates\deck-agent\src\platform\win32\media.rs` (WinRT `GlobalSystemMediaTransportControlsSessionManager` + artwork thumbnail PNG cache)
- `d:\Deck\crates\deck-agent\src\platform\win32\apps.rs` (Start Menu `.lnk` resolver via `IShellLinkW` + icon extraction to cached PNG data URLs)
- `d:\Deck\crates\deck-agent\src\actions.rs`
- `d:\Deck\crates\deck-agent\src\stats.rs` (`sysinfo` 2s CPU/RAM/Net/Uptime/top-processes + 450-sample ring buffer + optional `nvml-wrapper` GPU)
- `d:\Deck\crates\deck-agent\src\server.rs` (wire `Win32Platform`, `ActionRunner`, `StatsService`)

---

## Detailed Specification

1. **Zero PowerShell Helpers**:
   - Every OS call runs natively in-process via the `windows` crate (and `spawn_blocking` for COM/WinRT calls on MTA/STA threads as needed).
   - `SendInput` hotkeys and `KEYEVENTF_UNICODE` typing execute in `< 1 ms`.
   - `GlobalSystemMediaTransportControlsSessionManager` runs with bounded timeout (`tokio::time::timeout(2s)`) and caches artwork bytes by `app|title|artist`.
2. **Telemetry (`stats.rs`)**:
   - Uses `sysinfo::System` + `sysinfo::Networks` on a 2s `tokio::time::interval` (note: call `refresh_cpu_usage()` twice with interval so CPU % is accurate from real deltas).
   - Optional `nvml_wrapper::Nvml::init()` for NVIDIA GPU % (gracefully `None` if unavailable).
   - `top_processes(sort)` returns top 15 processes from `sysinfo::System`.

---

## Verification Commands

```powershell
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
# Live Read-Only Smoke Test:
cargo run -p deck-agent -- --port 7429
# Verify GET http://localhost:7429/api/apps returns Start Menu apps, / serves Deck UI, /manage/ serves Manage UI, and Ctrl+C exits cleanly.
```

---

## Acceptance Criteria

- [ ] Unit tests cover `keys.rs`, `actions.rs` (macro depth/step bounds), and `stats.rs` ring buffer using `NullPlatform`.
- [ ] Live smoke test confirms CoreAudio volume read, GSMTC media read, Start Menu apps + PNG icons, and 2s stats updates with zero PowerShell processes spawned.
- [ ] `cargo fmt --check`, `cargo clippy -- -D warnings`, and `cargo test` pass cleanly.
- [ ] Committed atomically to `rust-v2` and pushed to `origin/rust-v2`.
