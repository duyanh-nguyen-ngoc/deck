# Task 18: CLI Doctor & Windows Task Scheduler Autostart

- **Task ID**: `18`
- **Phase**: `Phase 6 — Windows Ergonomics`
- **Branch**: `phase-6` (create from `main` after Phase 5 merge: `git checkout -b phase-6`)
- **Dependencies**: `11`, `17`
- **TDD Required**: No

---

## Goal

Add the `deck doctor` Windows diagnostic command and an `install-autostart.ps1` script that registers Deck in Windows Task Scheduler under the user's **interactive desktop session** (`WinSta0`), never as a Session 0 Windows Service. **Marks the Phase 6 Review Checkpoint.**

---

## Files to Create / Modify

- `d:\Deck\apps\agent\src\doctor.ts`
- `d:\Deck\apps\agent\src\index.ts` (add `doctor` subcommand)
- `d:\Deck\scripts\install-autostart.ps1`
- `d:\Deck\scripts\uninstall-autostart.ps1`
- `d:\Deck\test\doctor.test.ts` (pure parser tests for firewall/network profile check output)

---

## Detailed Specification

1. **`apps/agent/src/doctor.ts` (`node apps/agent/src/index.ts doctor`)**:
   - Checks and prints `PASS` / `WARN` / `FAIL` with exact copy-paste fix commands (never mutates system settings by itself):
     1. **Interactive Desktop Session**: verifies process is not running in Session 0 (`WinSta0` check via `GetProcessWindowStation` or session ID > 0).
     2. **Windows Firewall Rule**: runs `netsh advfirewall firewall show rule name=all` / PowerShell `Get-NetFirewallRule` to check whether `node.exe` or TCP port `7420` (or configured port) has an inbound Allow rule on Private/LocalSubnet (warns if only Public is blocked or if no rule exists, prints exact `netsh advfirewall firewall add rule ... remoteip=localsubnet` command).
     3. **Network Profile**: checks `Get-NetConnectionProfile` — warns if active Wi-Fi/Ethernet profile is `Public` instead of `Private`.
     4. **PowerShell Helpers & Cached DLL**: verifies `input-helper.ps1`, `media-helper.ps1`, and `~/.deck/cache/native-*.dll` load cleanly.
     5. **Built Frontends**: checks `apps/deck/dist` and `apps/manage/dist` exist.
2. **`scripts/install-autostart.ps1` & `uninstall-autostart.ps1`**:
   - Registers a **Task Scheduler** task (`DeckAgent`) triggered `AtLogOn` for the current user (`LogonType InteractiveToken`), running `node.exe "d:\Deck\apps\agent\src\index.ts"` hidden (`-WindowStyle Hidden` / `wscript` or `Start-Process -WindowStyle Hidden`) in the interactive desktop session.
   - `uninstall-autostart.ps1` cleanly removes the scheduled task.

---

## Verification Commands

```powershell
npm run typecheck
npm test
node apps/agent/src/index.ts doctor
```

---

## Acceptance Criteria

- [ ] `doctor` reports accurate diagnostics for session, firewall, network profile, helpers, and built web assets without mutating the OS.
- [ ] `install-autostart.ps1` uses `InteractiveToken` Task Scheduler (never `New-Service`).
- [ ] `npm run typecheck` and `npm test` pass.
- [ ] `STATUS.md` updated (`Phase 6` complete) and committed atomically to `phase-6`.
- [ ] **Phase 6 Checkpoint**: Present final Phase 6 summary to the user and wait for approval before merging `phase-6` → `main`.

---

## Pitfalls to Avoid

- **Never** register Deck as a Windows Service (`sc.exe` / `New-Service`): services run in Session 0 where `SendInput`, CoreAudio, and GSMTC silently fail.
