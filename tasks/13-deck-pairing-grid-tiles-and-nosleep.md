# Task 13: Deck Pairing Screen, Grid, Tiles & NoSleep

- **Task ID**: `13`
- **Phase**: `Phase 4 — Phone Touch Panel (Preact + Legacy Vite)`
- **Branch**: `phase-4`
- **Dependencies**: `12`
- **TDD Required**: No (UI components; verify with build + typecheck + responsive check)

---

## Goal

Build the core phone UI in `apps/deck`: the 6-digit PIN pairing screen (with `?pin=` QR auto-submit), keep-awake (`nosleep.ts`), swipeable fixed-grid pages, and the `Tile` component supporting all 4 visual styles (`tint`, `solid`, `outline`, `ios`).

---

## Files to Create / Modify

- `d:\Deck\apps\deck\src\nosleep.ts`
- `d:\Deck\apps\deck\src\Deck.tsx`
- `d:\Deck\apps\deck\src\Tile.tsx`
- `d:\Deck\apps\deck\src\deck.css`
- `d:\Deck\apps\deck\src\main.tsx`

---

## Detailed Specification

1. **`apps/deck/src/nosleep.ts`**:
   - **Primary path** (required for plain `http://<LAN-IP>:7420`): tiny embedded base64 silent looping `<video playsinline muted loop>` started on the user's first touch/tap event, keeping iOS Safari and Android Chrome awake on a desk stand.
   - **Secondary path**: if `window.isSecureContext && "wakeLock" in navigator`, also request `navigator.wakeLock.request("screen")` (re-acquiring on `visibilitychange`).
2. **Pairing Screen (`Deck.tsx`)**:
   - Shown when WS reports `"unpaired"` (401) or no cookie yet.
   - 6-digit PIN input + optional device name + "Connect" button; displays clear error messages for wrong PIN or `429` rate-limit countdown.
   - If URL has `?pin=123456` (from scanning the QR code), auto-submits `pair(pin)` once on mount and strips `?pin=` from URL via `history.replaceState`.
3. **Page Grid & Navigation (`Deck.tsx`)**:
   - Top status bar (connection dot, current page name, page indicator dots, Keep-Awake toggle).
   - Fixed CSS Grid (`grid-template-columns: repeat(cols, minmax(0, 1fr))`, `grid-template-rows: repeat(rows, minmax(0, 1fr))`, `grid-gap`) filling the viewport cleanly without scrolling.
   - Horizontal touch swipe (and clickable page dots) to switch between pages; `{ type: "page", page }` button action switches pages locally.
4. **Tile Component (`Tile.tsx`) & Theme Variables (`deck.css`)**:
   - Applies `gridColumn: span w`, `gridRow: span h` at `x + 1` / `y + 1`.
   - Implements 4 styles: `tint` (soft tinted fill + colored border), `solid` (saturated fill + contrasting text), `outline` (transparent + colored border), `ios` (squircle gradient + label).
   - Crisp tap feedback (`scale(0.96)` + brief highlight), prevents accidental double-tap zoom (`touch-action: manipulation`).
   - Maps `layout.theme` tokens (`mode`, `accent`, `background`, `tile`, `text`, `muted`, `radius`, `gap`) to CSS custom properties on `:root` (`auto` mode follows `prefers-color-scheme`).

---

## Verification Commands

```powershell
npm run typecheck
npm test
npm run build -w @deck/deck
```

---

## Acceptance Criteria

- [ ] `nosleep.ts` works over plain HTTP without throwing when `navigator.wakeLock` is `undefined`.
- [ ] `?pin=XXXXXX` auto-pairs and cleans the query string.
- [ ] Grid renders `w×h` tiles with all 4 styles (`tint`, `solid`, `outline`, `ios`) and zero horizontal/vertical overflow.
- [ ] `npm run typecheck` and `npm run build -w @deck/deck` pass.
- [ ] `STATUS.md` updated and committed atomically to `phase-4`.

---

## Pitfalls to Avoid

- Never call `navigator.wakeLock.request()` unconditionally without checking `window.isSecureContext && "wakeLock" in navigator`.
- Keep `deck.css` Safari 12 compatible: use `grid-gap` alongside `gap`, avoid `aspect-ratio` hacks that break fixed-height grids, and test `100vh` / `100dvh` with fallback (`height: 100%; height: 100dvh`).
