# Task 04: Config Store & Undo History

- **Task ID**: `04`
- **Phase**: `Phase 2 — Local Agent Server, Security Guards & Pairing`
- **Branch**: `phase-2` (create from `main` after Phase 1 merge: `git checkout -b phase-2`)
- **Dependencies**: `03`
- **TDD Required**: **Yes**

---

## Goal

Implement persistent, atomic configuration management in `apps/agent/src/config.ts` storing `layout.json` and up to 20 undo snapshots in `~/.deck/` (configurable via `DECK_HOME` for isolated tests).

---

## Files to Create / Modify

- `d:\Deck\apps\agent\src\config.ts`
- `d:\Deck\test\config.test.ts`

---

## Detailed Specification

1. **Data Directory Resolution**:
   - `getDataDir()`: returns `process.env.DECK_HOME` if set, otherwise `path.join(os.homedir(), ".deck")`.
   - Subdirectories: `history/` (undo snapshots), `cache/` (compiled Win32 DLL), `assets/` (custom icons).
2. **Atomic File Writes**:
   - `writeJsonAtomic(filePath, data)`: writes to `${filePath}.${randomUUID()}.tmp`, flushes, and `fs.rename`s onto `filePath` so crashes never corrupt `layout.json`.
3. **Layout Store (`ConfigStore`)**:
   - `loadLayout()`: reads `layout.json`, runs `validateLayout()`. If missing, creates and saves `createDefaultLayout()`.
   - `saveLayout(next: unknown)`: validates `next` via `validateLayout()`, snapshots the *previous* layout into `history/<timestamp>-<seq>.json` (pruning oldest beyond 20 snapshots), writes new `layout.json` atomically, and returns the validated `Layout`.
   - `undoLayout()`: pops the newest snapshot from `history/`, restores it as `layout.json` atomically, and returns `{ layout, remainingUndoCount }`. Throws/returns `null` if history is empty.
   - `listHistory()`: returns metadata (`id`, `createdAt`) of available undo snapshots.
   - Serialize concurrent `saveLayout` / `undoLayout` calls with an in-process async mutex/queue so rapid edits never race.

---

## Required Tests (Write First)

- `test/config.test.ts` (using a temp directory via `mkdtemp` + `DECK_HOME` or injected `dataDir`):
  - Creates default layout on first `loadLayout()` when `layout.json` does not exist.
  - `saveLayout()` validates input, rejects invalid layout without overwriting `layout.json`, and creates an undo snapshot.
  - `undoLayout()` restores previous layout and decrements history; returns `null` when history is empty.
  - History caps at 20 snapshots (25 saves → only 20 snapshots kept on disk).
  - Concurrent `saveLayout()` calls do not corrupt JSON or lose snapshots.

---

## Verification Commands

```powershell
npm run typecheck
npm test
```

---

## Acceptance Criteria

- [ ] No writes occur outside the configured `dataDir` during tests.
- [ ] Concurrent saves are serialized cleanly.
- [ ] `npm run typecheck` and `npm test` pass with 0 skipped tests.
- [ ] `STATUS.md` updated and committed atomically to `phase-2`.

---

## Pitfalls to Avoid

- Never write to the real `~/.deck/` in unit tests; always inject `dataDir` or use `mkdtemp`.
- Ensure `fs.mkdir(..., { recursive: true })` runs before writing temp files.
