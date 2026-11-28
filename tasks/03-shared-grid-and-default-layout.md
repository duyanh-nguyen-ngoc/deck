# Task 03: Shared Grid Math & Default Layout

- **Task ID**: `03`
- **Phase**: `Phase 1 — Monorepo Scaffold & Shared Core`
- **Branch**: `phase-1`
- **Dependencies**: `02`
- **TDD Required**: **Yes** (write tests first, confirm fail, then implement)

---

## Goal

Implement pure, deterministic grid placement, bounds checking, overlap detection/reflow, layout sanitization (`validateLayout`), and a clean default starter layout in `packages/shared/src/grid.ts`. **Marks the Phase 1 Review Checkpoint.**

---

## Files to Create / Modify

- `d:\Deck\packages\shared\src\grid.ts`
- `d:\Deck\packages\shared\src\index.ts`
- `d:\Deck\test\grid.test.ts`

---

## Detailed Specification

1. **Grid Geometry & Collision Helpers**:
   - `DEFAULT_COLS = 5`, `DEFAULT_ROWS = 3` (and support arbitrary `cols` 2..10, `rows` 2..8).
   - `rectsOverlap(a, b)`: checks whether two `{ x, y, w, h }` rectangles intersect.
   - `fitsInGrid(rect, cols, rows)`: ensures `x >= 0`, `y >= 0`, `w >= 1`, `h >= 1`, `x + w <= cols`, `y + h <= rows`.
   - `findFirstFit(items, w, h, cols, rows)`: scans row-major (`y = 0..rows-h`, `x = 0..cols-w`) for the first non-overlapping slot; returns `{ x, y } | null`.
   - `reflowPage(page, newCols, newRows)`: preserves items that still fit without overlap, then auto-places displaced items into free slots (shrinking `w`/`h` only if larger than `newCols`/`newRows`).
2. **`validateLayout(raw: unknown): Layout`**:
   - Validates and normalizes `version` (must be `1`), `theme` (fills missing fields from `DEFAULT_THEME`), and `pages` (at least 1 page).
   - For each page: clamps `cols`/`rows`, ensures unique `page.id`, validates each `item` (`id`, `kind`, `w`/`h` clamped to `1..cols` / `1..rows`, auto-places items missing `x`/`y` or colliding with earlier items, drops or moves unplaceable items with clear deterministic behavior).
   - Throws a descriptive `Error` on structurally invalid inputs (e.g., `pages` is not an array, unknown `kind`, invalid `action.type`).
3. **`createDefaultLayout(): Layout`**:
   - Returns a ready-to-use 2-page starter layout:
     - **Page 1 (`Home`, 5×3)**:
       - `Clock` widget (2×1)
       - `CPU` metric widget (1×1)
       - `Memory` metric widget (1×1)
       - `Lock PC` button (1×1, `{ type: "lock" }`)
       - `Now Playing` widget (3×2)
       - `Vol -` (`{ type: "volume", command: "down" }`), `Mute` (`{ type: "volume", command: "mute" }`), `Vol +` (`{ type: "volume", command: "up" }`), `Screenshot` (`{ type: "screenshot", mode: "region" }`)
     - **Page 2 (`Shortcuts`, 5×3)**:
       - Useful starter buttons (Play/Pause, Next, Previous, Copy, Paste, Task Manager hotkey `ctrl+shift+escape`).

---

## Required Tests (Write First)

- `test/grid.test.ts`:
  - `rectsOverlap` and `fitsInGrid` edge cases (adjacent edges do not overlap; 1-cell intersection does).
  - `findFirstFit` places a `2×2` item around existing `1×1` items; returns `null` when grid is full.
  - `reflowPage` shrinks a `5×3` page to `4×4` without losing or overlapping items.
  - `validateLayout` accepts `createDefaultLayout()` cleanly with zero overlaps and all items within bounds.
  - `validateLayout` auto-places items with omitted `x`/`y` and rejects malformed `action.type`.

---

## Verification Commands

```powershell
npm run typecheck
npm test
```

---

## Acceptance Criteria

- [ ] `createDefaultLayout()` passes `validateLayout()` with 0 overlaps and 0 out-of-bounds items.
- [ ] All grid tests written before implementation and passing.
- [ ] `npm run typecheck` and `npm test` pass cleanly.
- [ ] `STATUS.md` updated (`Phase 1` complete) and committed atomically to `phase-1`.
- [ ] **Phase 1 Checkpoint**: Present Phase 1 summary & test output to the user and wait for approval before merging `phase-1` → `main`.

---

## Pitfalls to Avoid

- Do not mutate the input object passed to `validateLayout` or `reflowPage`; return a fresh normalized copy.
- Ensure `createDefaultLayout()` only uses `Action` types supported by `schema.ts`.
