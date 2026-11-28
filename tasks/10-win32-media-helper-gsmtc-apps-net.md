# Task 10: Win32 Media Helper (GSMTC, Apps, Processes, Net)

- **Task ID**: `10`
- **Phase**: `Phase 3 — Windows Platform Adapter, Actions & Telemetry`
- **Branch**: `phase-3`
- **Dependencies**: `08`, `09`
- **TDD Required**: No (WinRT/COM integration; verify with live Windows smoke checks)

---

## Goal

Build the persistent **media helper** (`media-helper.ps1`) and complete `apps/agent/src/platform/win32/index.ts` so Windows Now Playing (GSMTC + artwork), Start Menu app discovery + PNG icons, top processes, and network byte counters run concurrently in a `RunspacePool` without ever blocking keypresses.

---

## Files to Create / Modify

- `d:\Deck\apps\agent\src\platform\win32\media-helper.ps1`
- `d:\Deck\apps\agent\src\platform\win32\index.ts`
- `d:\Deck\apps\agent\src\platform\index.ts`

---

## Detailed Specification

1. **`media-helper.ps1` Concurrency & Protocol**:
   - Uses `[Console]::InputEncoding` / `[Console]::OutputEncoding` = UTF-8 (no BOM).
   - Uses a `RunspacePool` (e.g., 1..4 runspaces) so slow WinRT/icon calls run off the reader loop, echoing request `id` on completion (`worker.ts` handles out-of-order responses).
2. **Operations in `media-helper.ps1`**:
   - **`media.read`**:
     - Loads `[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]`.
     - Uses `WindowsRuntimeSystemExtensions.AsTask` reflection pattern with a 2-second timeout to await `RequestAsync()`, `TryGetMediaPropertiesAsync()`, and thumbnail stream read.
     - Returns `{ title, artist, album, playing, app, artwork }` (`artwork` as base64 `data:image/png;base64,...`, cached in-memory by `app|title|artist` so artwork bytes are not re-encoded every 2s) or `null` if no active session.
   - **`media.control`** (`playpause` | `next` | `previous`): invokes `TryTogglePlayPauseAsync` / `TrySkipNextAsync` / `TrySkipPreviousAsync`.
   - **`apps.list` & `apps.icon`**:
     - Scans `%APPDATA%\Microsoft\Windows\Start Menu\Programs` and `%ProgramData%\Microsoft\Windows\Start Menu\Programs` for `.lnk` files (skipping uninstallers/help links).
     - Resolves target path via `WScript.Shell`, returns `{ id, name, target }`.
     - `apps.icon`: extracts 64×64 PNG using `System.Drawing.Icon.ExtractAssociatedIcon` and returns base64 data URL (cached in `~/.deck/cache/icons/`).
   - **`procs.top`** (`sort: "cpu" | "memory"`): returns top 15 processes `{ pid, name, cpuMs, memoryMb }`.
   - **`net.counters`**: sums `ReceivedBytes` and `SentBytes` across active `Get-NetAdapterStatistics` (ignoring loopback/disconnected) and returns `{ rxBytes, txBytes }`.
3. **`apps/agent/src/platform/win32/index.ts`**:
   - Implements `Platform` using `inputWorker` (Task 09) for `sendHotkey`, `typeText`, `lockScreen`, `readVolume`, `setVolume` and `mediaWorker` (Task 10) for `readMedia`, `mediaCommand`, `listApps`, `getAppIcon`, `topProcesses`, `netCounters`.
   - `openTarget(target)`: `spawn("cmd", ["/c", "start", "", target], { detached: true, stdio: "ignore" })`.
   - `runShell(command)`: `spawn("powershell.exe", ["-NoProfile", "-Command", command], { windowsHide: true })`.
   - `takeScreenshot(mode)`: triggers `win+shift+s` via `sendHotkey` (or `ms-screenclip:` URI).

---

## Verification Commands

```powershell
npm run typecheck
npm test
# Live read-only smoke test for media, apps, processes, and net counters:
node -e "import('./apps/agent/src/platform/win32/index.ts').then(async m => { const p = m.createWin32Platform(); console.log('apps:', (await p.listApps()).length); console.log('media:', await p.readMedia()); console.log('net:', await p.netCounters()); console.log('procs:', (await p.topProcesses()).slice(0,3)); p.dispose(); })"
```

---

## Acceptance Criteria

- [ ] `media.read` returns current track info (or `null` cleanly when nothing is playing) without hanging.
- [ ] `apps.list` discovers Start Menu shortcuts and `apps.icon` returns valid base64 PNG data URLs.
- [ ] `net.counters` and `procs.top` return valid numeric telemetry.
- [ ] `npm run typecheck` and `npm test` pass.
- [ ] `STATUS.md` updated and committed atomically to `phase-3`.

---

## Pitfalls to Avoid

- WinRT `IAsyncOperation` in PowerShell 5.1 requires `[System.WindowsRuntimeSystemExtensions]` from `System.Runtime.WindowsRuntime.dll`; always wrap awaits with a bounded timeout (`Wait(2000)`) so a stalled media player (e.g. Spotify/Chrome hanging) never wedges the runspace.
- Dispose `System.Drawing.Icon` and `Bitmap` objects after encoding to PNG to avoid GDI handle leaks.
