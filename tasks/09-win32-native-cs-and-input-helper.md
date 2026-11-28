# Task 09: Win32 `native.cs` & Persistent Input/Audio Helper

- **Task ID**: `09`
- **Phase**: `Phase 3 — Windows Platform Adapter, Actions & Telemetry`
- **Branch**: `phase-3`
- **Dependencies**: `08`
- **TDD Required**: No (Windows P/Invoke integration; verify with compilation + safe live check)

---

## Goal

Create `native.cs` (compiled once and cached to `~/.deck/cache/native-<hash>.dll`) and the persistent **input helper** (`input-helper.ps1`) for sub-15ms `SendInput` hotkeys, `KEYEVENTF_UNICODE` typing, `LockWorkStation`, `GetLastInputInfo`, and CoreAudio master volume/mute.

---

## Files to Create / Modify

- `d:\Deck\apps\agent\src\platform\win32\native.cs`
- `d:\Deck\apps\agent\src\platform\win32\input-helper.ps1`
- `d:\Deck\apps\agent\src\platform\win32\worker.ts` (reusable NDJSON persistent PowerShell process manager with auto-restart & UTF-8 no-BOM stdio)

---

## Detailed Specification

1. **`apps/agent/src/platform/win32/native.cs`**:
   - C# class `DeckNative.Input`:
     - `SendChord(ushort[] modifiers, ushort key)` via `user32.dll` `SendInput` (press modifiers down, key down, key up, modifiers up in reverse; handles `KEYEVENTF_EXTENDEDKEY` for arrows/nav/Win keys).
     - `TypeUnicode(string text)` via `SendInput` with `KEYEVENTF_UNICODE` (handles surrogate pairs and non-ASCII characters without keyboard-layout corruption).
     - `Lock()` via `LockWorkStation()`.
     - `IdleSeconds()` via `GetLastInputInfo` + `Environment.TickCount`.
   - C# class `DeckNative.Audio`:
     - COM interop for `MMDeviceEnumerator` → `IMMDevice` (`eRender`, `eMultimedia`) → `IAudioEndpointVolume`:
       - `GetVolume()` → `{ level: int (0..100), muted: bool }`.
       - `SetVolume(int level)` and `StepVolume(int delta)` and `ToggleMute()`.
2. **DLL Caching (`input-helper.ps1`)**:
   - Compute SHA-256 of `native.cs` (passed or read by PowerShell); target `~/.deck/cache/native-<shortHash>.dll`.
   - If DLL exists, load via `Add-Type -Path $dllPath`. Otherwise compile once with `Add-Type -TypeDefinition $csCode -OutputAssembly $dllPath -ReferencedAssemblies System.Runtime.InteropServices` and load it.
3. **UTF-8 NDJSON Worker Protocol (`worker.ts` + `input-helper.ps1`)**:
   - PowerShell starts with:
     ```powershell
     [Console]::InputEncoding  = [System.Text.UTF8Encoding]::new($false)
     [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
     ```
   - Spawned via `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ...`.
   - Each request line: `{"id":1,"op":"volume.get"}` → response line: `{"id":1,"ok":true,"data":{"level":50,"muted":false}}`.
   - `worker.ts` correlates responses by `id`, enforces per-request timeout (e.g., 5s), and auto-respawns the helper if it exits unexpectedly.

---

## Required Tests

- Unit test in `test/worker.test.ts` testing `worker.ts` NDJSON framing, request `id` correlation, out-of-order responses, timeout rejection, and crash/respawn behavior using a tiny Node mock child process (no real `SendInput` or `LockWorkStation`).

---

## Verification Commands

```powershell
npm run typecheck
npm test
# Safe live check (read-only volume query, verifies native.cs compiles & caches DLL):
node -e "import('./apps/agent/src/platform/win32/worker.ts').then(async m => { const w = m.createInputWorker(); console.log(await w.call('volume.get')); w.dispose(); })"
```

---

## Acceptance Criteria

- [ ] `native.cs` compiles cleanly on Windows PowerShell 5.1 and caches `native-<hash>.dll` in `~/.deck/cache/`.
- [ ] Second invocation loads cached DLL in `< 300ms` total startup and executes `volume.get` in `< 15ms`.
- [ ] UTF-8 non-ASCII strings round-trip cleanly through `worker.ts`.
- [ ] `STATUS.md` updated and committed atomically to `phase-3`.

---

## Pitfalls to Avoid

- PowerShell 5.1's `ConvertTo-Json` defaults to depth 2 — always pass `-Depth 6 -Compress` when serializing responses.
- Never omit UTF-8 no-BOM encoding on `[Console]::InputEncoding` / `OutputEncoding`, or Windows PowerShell defaults to the OEM codepage and corrupts non-ASCII track titles/text.
