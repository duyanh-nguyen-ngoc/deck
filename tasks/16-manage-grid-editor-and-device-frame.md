# Task 16: Manage Grid Editor & Device Frame Preview

- **Task ID**: `16`
- **Phase**: `Phase 5 — Desktop Management UI (React 19 + Tailwind v4)`
- **Branch**: `phase-5`
- **Dependencies**: `15`
- **TDD Required**: No

---

## Goal

Build the interactive drag-and-drop **Grid Editor** (`GridEditor.tsx`) inside a selectable **Device Frame** (`DeviceFrame.tsx`) supporting phone screen presets, tile placement/move/resize (`1×1` up to `4×3`), widget/button palette, page CRUD, Undo, and Save (pushing live updates to phones).

---

## Files to Create / Modify

- `d:\Deck\apps\manage\src\components\DeviceFrame.tsx`
- `d:\Deck\apps\manage\src\components\GridEditor.tsx`
- `d:\Deck\apps\manage\src\App.tsx` (integrate `GridEditor` + `DeviceFrame` into Layout tab)

---

## Detailed Specification

1. **`DeviceFrame.tsx`**:
   - Screen size presets:
     - `iPhone SE (320×568)`
     - `iPhone 15 (393×852)`
     - `iPhone Pro Max (430×932)`
     - `Android Compact (360×800)`
     - `iPad Mini (744×1133)`
     - `Custom` (editable width × height)
   - Orientation toggle (`Landscape` / `Portrait`) and live tap-target size warning when individual cells drop below `44×44` px.
2. **`GridEditor.tsx`**:
   - Renders the active page's `cols × rows` grid inside `DeviceFrame` using the current `theme` tokens so the preview matches the phone.
   - **Drag-and-drop**: drag existing tiles to empty slots (using `fitsInGrid` / `rectsOverlap` from `@deck/shared`) or drag new button/widget templates from a side palette onto the grid.
   - **Resize**: quick `w×h` size selector (`1×1`..`4×3`) on the selected tile, validated against grid bounds & collisions.
   - **Page Management**: tabs for switching pages, **+ Add Page**, rename page, change `cols`/`rows` (calls `reflowPage` from `@deck/shared`), delete page (if > 1 page).
   - **Save & Undo**: Save calls `PUT /api/layout` (which validates and immediately broadcasts the new layout over WS to connected phones); Undo calls `POST /api/layout/undo`.

---

## Verification Commands

```powershell
npm run typecheck
npm test
npm run build -w @deck/manage
```

---

## Acceptance Criteria

- [ ] Tiles can be added from palette, dragged to new cells, resized without overlapping, and deleted.
- [ ] `DeviceFrame` accurately previews `320×568` iPhone SE and flags undersized tap targets.
- [ ] Clicking **Save** persists `layout.json` and updates open phone tabs in real time.
- [ ] `STATUS.md` updated and committed atomically to `phase-5`.

---

## Pitfalls to Avoid

- Reuse `fitsInGrid`, `rectsOverlap`, `findFirstFit`, and `reflowPage` from `@deck/shared` instead of duplicating collision math in `apps/manage`.
