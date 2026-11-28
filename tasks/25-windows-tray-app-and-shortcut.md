# Task 25: Native Windows System Tray App (`Deck.exe`) & Start Menu Shortcut

- **Task ID**: `25`
- **Phase**: `Phase 8 — Native Windows System Tray App`
- **Branch**: `phase-8` (create from `main`: `git checkout -b phase-8`)
- **Dependencies**: `18`
- **TDD Required**: No (Windows Forms System Tray & Job Object integration; verify with build + live launch/quit smoke test)

---

## Goal

Build a native, windowless Windows System Tray application (`dist/Deck.exe`) compiled with the built-in .NET Framework `csc.exe` (`/target:winexe`) so the user can start, stop, pair, open `/manage/`, view logs, and toggle **Start with Windows** from the system tray and Start Menu without ever opening PowerShell.

---

## Files to Create / Modify

- `d:\Deck\apps\tray\DeckTray.cs`
- `d:\Deck\scripts\build-tray.ps1`
- `d:\Deck\scripts\install-app.ps1`
- `d:\Deck\package.json` (add `"build:app"` script)

---

## Detailed Specification

1. **Single-Instance & Windowless Launch (`apps/tray/DeckTray.cs`)**:
   - Uses a named `System.Threading.Mutex` (`DeckTraySingleInstance`). If another instance is already running, opens `http://localhost:7420/manage/` in the default browser and exits immediately.
   - Compiled with `/target:winexe` so zero console window ever appears.
2. **Silent Agent Process + Job Object Cleanup**:
   - Resolves `DeckRoot` (parent of `dist/` or configured working directory) and `node.exe` (via `PATH` or `C:\Program Files\nodejs\node.exe`).
   - Spawns `node.exe "apps/agent/src/index.ts"` with `UseShellExecute = false`, `CreateNoWindow = true`, `RedirectStandardOutput = true`, `RedirectStandardError = true`.
   - Appends timestamped stdout/stderr to `%USERPROFILE%\.deck\logs\agent.log` (truncates/rotates if > 2 MB).
   - Attaches the child `node.exe` process to a Windows **Job Object** (`AssignProcessToJobObject` with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`), guaranteeing `node.exe` and its PowerShell helpers exit cleanly if `Deck.exe` exits or is terminated.
3. **System Tray Icon & Menu (`System.Windows.Forms.NotifyIcon`)**:
   - Status label (disabled): `Deck — Running (:7420)` or `Deck — Stopped` (polled/updated on process state).
   - **Open Management UI**: opens `http://localhost:7420/manage/`.
   - **Pair a Phone…**: fetches `GET http://localhost:7420/api/hello` (with `Host: localhost:7420`) and opens `http://localhost:7420/manage/` (or shows a native WinForms dialog with the LAN URL & 6-digit PIN + "Copy URL" / "Open Manage" buttons).
   - **Restart Agent** / **Start / Stop Agent**.
   - **Start with Windows** (checked toggle): reads/writes `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\Deck` pointing to `"<DeckRoot>\dist\Deck.exe"` (runs in the interactive desktop session on login, zero UAC, zero PowerShell flash).
   - **Open Logs Folder**: opens `%USERPROFILE%\.deck\logs` in Explorer.
   - **Quit**: stops the agent process cleanly, disposes the `NotifyIcon`, and exits.
4. **Build & Install Scripts**:
   - `scripts/build-tray.ps1`: generates a clean `apps/tray/deck.ico` (16×16 / 32×32 / 48×48) using `System.Drawing` if missing, and compiles `apps/tray/DeckTray.cs` via `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /target:winexe /optimize+ /win32icon:apps/tray/deck.ico /out:dist/Deck.exe /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Net.Http.dll`.
   - `scripts/install-app.ps1`: runs `npm run build` + `build-tray.ps1`, creates `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Deck.lnk` (pointing to `dist\Deck.exe` with `WorkingDirectory = d:\Deck` and `deck.ico`), and optionally a Desktop shortcut (`-Desktop`).
   - Add `"build:app": "npm run build && powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-tray.ps1"` to root `package.json`.

---

## Verification Commands

```powershell
npm run typecheck
npm test
npm run build:app
# Live Smoke Test:
# 1. Launch dist\Deck.exe (no console window)
# 2. Verify http://localhost:7420/api/hello returns 200
# 3. Verify launching dist\Deck.exe a second time does not create a duplicate process
# 4. Quit via tray (or stop Deck.exe) and verify zero orphan node.exe / powershell.exe processes remain
```

---

## Acceptance Criteria

- [ ] `dist/Deck.exe` compiles cleanly with `csc.exe` and runs with zero console window.
- [ ] Launching `Deck.exe` starts the agent silently and logs to `~/.deck/logs/agent.log`.
- [ ] Job Object ensures `node.exe` and its PowerShell helpers exit when `Deck.exe` exits.
- [ ] `scripts/install-app.ps1` creates the Start Menu shortcut `Deck.lnk`.
- [ ] `npm run typecheck` and `npm test` remain green.
- [ ] `STATUS.md` updated and committed atomically to `phase-8`.
- [ ] **Phase 8 Checkpoint**: Present Phase 8 summary & live smoke test results to the user and wait for approval before merging `phase-8` → `main`.

---

## Pitfalls to Avoid

- Do not use `Process.Start("node.exe")` with `UseShellExecute = true` — that flashes a console window; always use `UseShellExecute = false, CreateNoWindow = true`.
- Make sure `DeckTray.cs` targets C# 5 syntax supported by .NET Framework 4.x `csc.exe` (no C# 6+ string interpolation `$""`, no `nameof`, no pattern matching).
