# Task 08: Platform Interface, Keys & Action Runner

- **Task ID**: `08`
- **Phase**: `Phase 3 — Windows Platform Adapter, Actions & Telemetry`
- **Branch**: `phase-3` (create from `main` after Phase 2 merge: `git checkout -b phase-3`)
- **Dependencies**: `07`
- **TDD Required**: **Yes**

---

## Goal

Define the OS-agnostic `Platform` interface, Windows virtual-key (`VK_*`) hotkey parser, and the sequential action/macro executor (`actions.ts`) with full unit test coverage using a mocked `Platform`.

---

## Files to Create / Modify

- `d:\Deck\apps\agent\src\platform\types.ts`
- `d:\Deck\apps\agent\src\platform\index.ts`
- `d:\Deck\apps\agent\src\platform\win32\keys.ts`
- `d:\Deck\apps\agent\src\actions.ts`
- `d:\Deck\test\keys.test.ts`
- `d:\Deck\test\actions.test.ts`

---

## Detailed Specification

1. **`apps/agent/src/platform/types.ts`**:
   - `Platform` interface:
     - `readonly id: NodeJS.Platform`
     - `sendHotkey(keys: KeyChord): Promise<void>`
     - `typeText(text: string): Promise<void>`
     - `lockScreen(): Promise<void>`
     - `openTarget(target: string): Promise<void>`
     - `runShell(command: string): Promise<void>`
     - `takeScreenshot(mode?: "region" | "window" | "screen"): Promise<void>`
     - `mediaCommand(cmd: "playpause" | "next" | "previous"): Promise<void>`
     - `readMedia(): Promise<MediaState | null>`
     - `readVolume(): Promise<{ level: number; muted: boolean } | null>`
     - `setVolume(change: { command: "up" | "down" | "mute" } | { level: number }): Promise<void>`
     - `listApps(): Promise<AppInfo[]>`
     - `getAppIcon(id: string): Promise<string | null>` (base64 PNG data URL)
     - `topProcesses(sort?: "cpu" | "memory"): Promise<ProcessInfo[]>`
     - `netCounters(): Promise<{ rxBytes: number; txBytes: number } | null>`
2. **`apps/agent/src/platform/win32/keys.ts`**:
   - `parseHotkey(spec: string): KeyChord` (normalizes `"ctrl+shift+s"`, `"win+r"`, `"cmd+c"` → `ctrl` alias on Windows, `"alt+tab"`, `"f1"`..`"f24"`, `"space"`, `"enter"`, `"esc"`, `"up"`/`"down"`/`"left"`/`"right"`, `"a"`..`"z"`, `"0"`..`"9"`).
   - Maps to Win32 Virtual Key codes (`VK_CONTROL = 0x11`, `VK_SHIFT = 0x10`, `VK_MENU = 0x12`, `VK_LWIN = 0x5B`, etc.) and throws a clear `Error` on unknown key names.
3. **`apps/agent/src/actions.ts`**:
   - `ActionRunner(platform: Platform)`:
     - Executes `open`, `hotkey`, `type`, `shell`, `media`, `volume`, `lock`, `screenshot`, `macro`.
     - `macro`: runs steps sequentially, awaits `delayMs` (clamped `0..10000` ms) between steps, enforces `MAX_MACRO_DEPTH = 3` and `MAX_MACRO_STEPS = 25` to prevent infinite recursion.
     - `page` action: handled via callback (`onNavigatePage(pageId)`) or ignored if non-WS.

---

## Required Tests (Write First)

- `test/keys.test.ts`:
  - Parses `"ctrl+shift+s"`, `"win+l"`, `"alt+f4"`, `"f13"`, `"cmd+c"` into expected modifier + key VK codes.
  - Rejects empty strings or unknown key tokens (`"ctrl+banana"`).
- `test/actions.test.ts` (strictly using a mocked `Platform`, **never** real OS calls):
  - Dispatches each `Action` variant to the corresponding `Platform` method.
  - `macro` executes steps in order with delays.
  - `macro` exceeding `MAX_MACRO_DEPTH` or `MAX_MACRO_STEPS` throws cleanly.

---

## Verification Commands

```powershell
npm run typecheck
npm test
```

---

## Acceptance Criteria

- [ ] `keys.test.ts` and `actions.test.ts` written first and passing with mocked `Platform`.
- [ ] Zero live OS calls (`SendInput`, `LockWorkStation`, `shell`) during unit tests.
- [ ] `STATUS.md` updated and committed atomically to `phase-3`.

---

## Pitfalls to Avoid

- Remember Windows key modifier mapping: treat `"cmd"` as `VK_CONTROL` on Windows if a cross-platform layout uses `cmd+c`, or document `ctrl`/`win` explicitly.
