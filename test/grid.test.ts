import { describe, expect, it } from 'vitest'

import {
  DEFAULT_COLS,
  DEFAULT_ROWS,
  DEFAULT_THEME,
  MAX_COLS,
  MAX_ROWS,
  MIN_COLS,
  MIN_ROWS,
  createDefaultLayout,
  findFirstFit,
  fitsInGrid,
  rectsOverlap,
  reflowPage,
  validateLayout,
} from '@deck/shared'
import type { Item, Layout, Page, Rect } from '@deck/shared'

function pageRects(page: Page): Rect[] {
  return page.items.map((item) => ({ x: item.x, y: item.y, w: item.w, h: item.h }))
}

function expectNoOverlaps(page: Page): void {
  const rects = pageRects(page)
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      expect(rectsOverlap(rects[i] as Rect, rects[j] as Rect), `items ${i} and ${j} overlap`).toBe(false)
    }
  }
}

function expectInBounds(page: Page): void {
  for (const item of page.items) {
    expect(fitsInGrid(item, page.cols, page.rows), `${item.id} is out of bounds`).toBe(true)
  }
}

function rawLayout(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    theme: { ...DEFAULT_THEME },
    pages: [{ id: 'home', name: 'Home', cols: 5, rows: 3, items: [] }],
    ...overrides,
  }
}

describe('grid constants', () => {
  it('uses a 5x3 default with sane clamp ranges', () => {
    expect(DEFAULT_COLS).toBe(5)
    expect(DEFAULT_ROWS).toBe(3)
    expect(MIN_COLS).toBeLessThan(DEFAULT_COLS)
    expect(MAX_COLS).toBeGreaterThan(DEFAULT_COLS)
    expect(MIN_ROWS).toBeLessThan(DEFAULT_ROWS)
    expect(MAX_ROWS).toBeGreaterThan(DEFAULT_ROWS)
  })
})

describe('rectsOverlap', () => {
  it('treats touching edges as non-overlapping', () => {
    expect(rectsOverlap({ x: 0, y: 0, w: 1, h: 1 }, { x: 1, y: 0, w: 1, h: 1 })).toBe(false)
    expect(rectsOverlap({ x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 1, w: 1, h: 1 })).toBe(false)
    expect(rectsOverlap({ x: 0, y: 0, w: 2, h: 2 }, { x: 2, y: 2, w: 1, h: 1 })).toBe(false)
  })

  it('detects a single shared cell and full containment', () => {
    expect(rectsOverlap({ x: 0, y: 0, w: 2, h: 2 }, { x: 1, y: 1, w: 1, h: 1 })).toBe(true)
    expect(rectsOverlap({ x: 0, y: 0, w: 3, h: 3 }, { x: 1, y: 1, w: 1, h: 1 })).toBe(true)
    expect(rectsOverlap({ x: 1, y: 1, w: 1, h: 1 }, { x: 0, y: 0, w: 3, h: 3 })).toBe(true)
    expect(rectsOverlap({ x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 1, h: 1 })).toBe(true)
  })
})

describe('fitsInGrid', () => {
  it('accepts rects that exactly fill the grid', () => {
    expect(fitsInGrid({ x: 0, y: 0, w: 5, h: 3 }, 5, 3)).toBe(true)
    expect(fitsInGrid({ x: 4, y: 2, w: 1, h: 1 }, 5, 3)).toBe(true)
  })

  it('rejects out-of-bounds, negative, empty, and fractional rects', () => {
    expect(fitsInGrid({ x: 5, y: 0, w: 1, h: 1 }, 5, 3)).toBe(false)
    expect(fitsInGrid({ x: 0, y: 3, w: 1, h: 1 }, 5, 3)).toBe(false)
    expect(fitsInGrid({ x: -1, y: 0, w: 1, h: 1 }, 5, 3)).toBe(false)
    expect(fitsInGrid({ x: 0, y: 0, w: 0, h: 1 }, 5, 3)).toBe(false)
    expect(fitsInGrid({ x: 0, y: 0, w: 1, h: 0 }, 5, 3)).toBe(false)
    expect(fitsInGrid({ x: 0.5, y: 0, w: 1, h: 1 }, 5, 3)).toBe(false)
    expect(fitsInGrid({ x: 0, y: 0, w: 4, h: 2 }, 5, 3)).toBe(true)
  })
})

describe('findFirstFit', () => {
  it('places at the origin on an empty grid', () => {
    expect(findFirstFit([], 1, 1, 5, 3)).toEqual({ x: 0, y: 0 })
    expect(findFirstFit([], 2, 2, 5, 3)).toEqual({ x: 0, y: 0 })
  })

  it('scans row-major around existing tiles', () => {
    const items: Rect[] = [
      { x: 0, y: 0, w: 1, h: 1 },
      { x: 1, y: 0, w: 1, h: 1 },
    ]
    expect(findFirstFit(items, 1, 1, 5, 3)).toEqual({ x: 2, y: 0 })
    expect(findFirstFit(items, 2, 1, 5, 3)).toEqual({ x: 2, y: 0 })
  })

  it('moves a wide tile to the next row when the first row is blocked', () => {
    const items: Rect[] = [
      { x: 0, y: 0, w: 1, h: 1 },
      { x: 1, y: 0, w: 1, h: 1 },
      { x: 2, y: 0, w: 1, h: 1 },
      { x: 3, y: 0, w: 1, h: 1 },
      { x: 4, y: 0, w: 1, h: 1 },
    ]
    expect(findFirstFit(items, 2, 1, 5, 3)).toEqual({ x: 0, y: 1 })
  })

  it('returns null when the grid cannot hold the tile', () => {
    const items: Rect[] = [
      { x: 0, y: 0, w: 1, h: 1 },
      { x: 1, y: 0, w: 1, h: 1 },
      { x: 0, y: 1, w: 1, h: 1 },
      { x: 1, y: 1, w: 1, h: 1 },
    ]
    expect(findFirstFit(items, 1, 1, 2, 2)).toBeNull()
    expect(findFirstFit([], 3, 3, 2, 2)).toBeNull()
  })
})

describe('reflowPage', () => {
  it('shrinks 5x3 to 4x4 without losing or overlapping items', () => {
    const page = createDefaultLayout().pages[0] as Page
    const reflowed = reflowPage(page, 4, 4)

    expect(reflowed.cols).toBe(4)
    expect(reflowed.rows).toBe(4)
    expect(reflowed.items).toHaveLength(page.items.length)
    expectNoOverlaps(reflowed)
    expectInBounds(reflowed)
    expect(reflowed.id).toBe(page.id)
  })

  it('does not mutate the input page', () => {
    const page = createDefaultLayout().pages[0] as Page
    const snapshot = JSON.parse(JSON.stringify(page)) as Page
    reflowPage(page, 3, 3)
    expect(page).toEqual(snapshot)
  })

  it('clamps the requested grid size into the supported range', () => {
    const page = createDefaultLayout().pages[0] as Page
    expect(reflowPage(page, 1, 1).cols).toBe(MIN_COLS)
    expect(reflowPage(page, 1, 1).rows).toBe(MIN_ROWS)
    expect(reflowPage(page, 99, 99).cols).toBe(MAX_COLS)
    expect(reflowPage(page, 99, 99).rows).toBe(MAX_ROWS)
  })
})

describe('validateLayout', () => {
  it('accepts the default layout with no overlaps and everything in bounds', () => {
    const layout = createDefaultLayout()
    const normalized = validateLayout(layout)

    expect(normalized.version).toBe(1)
    expect(normalized.pages).toHaveLength(2)

    for (const page of normalized.pages) {
      expectNoOverlaps(page)
      expectInBounds(page)
      expect(page.items.length).toBeGreaterThan(0)
    }
  })

  it('is idempotent for an already normalized layout', () => {
    const layout = createDefaultLayout()
    expect(validateLayout(layout)).toEqual(layout)
    expect(validateLayout(validateLayout(layout))).toEqual(layout)
  })

  it('auto-places items with omitted coordinates', () => {
    const raw = rawLayout({
      pages: [
        {
          id: 'home',
          name: 'Home',
          cols: 3,
          rows: 2,
          items: [
            { id: 'a', kind: 'button', label: 'A', w: 1, h: 1 },
            { id: 'b', kind: 'button', label: 'B', w: 1, h: 1 },
            { id: 'c', kind: 'button', label: 'C', w: 1, h: 1 },
          ],
        },
      ],
    })

    const layout = validateLayout(raw)
    const page = layout.pages[0] as Page

    expect(page.items).toHaveLength(3)
    expect(page.items.map((item) => ({ x: item.x, y: item.y }))).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ])
    expectNoOverlaps(page)
    expectInBounds(page)
  })

  it('relocates colliding items instead of keeping overlapping coordinates', () => {
    const raw = rawLayout({
      pages: [
        {
          id: 'home',
          name: 'Home',
          cols: 3,
          rows: 2,
          items: [
            { id: 'a', kind: 'button', label: 'A', x: 0, y: 0, w: 1, h: 1 },
            { id: 'b', kind: 'button', label: 'B', x: 0, y: 0, w: 1, h: 1 },
          ],
        },
      ],
    })

    const page = validateLayout(raw).pages[0] as Page
    expect(page.items).toHaveLength(2)
    expect(page.items[1]).toMatchObject({ x: 1, y: 0 })
    expectNoOverlaps(page)
  })

  it('clamps oversized tiles to the page', () => {
    const raw = rawLayout({
      pages: [
        {
          id: 'home',
          name: 'Home',
          cols: 5,
          rows: 3,
          items: [{ id: 'big', kind: 'button', label: 'Big', x: 0, y: 0, w: 99, h: 99 }],
        },
      ],
    })

    const page = validateLayout(raw).pages[0] as Page
    expect(page.items[0]).toMatchObject({ w: 5, h: 3 })
    expectInBounds(page)
  })

  it('drops items that cannot be placed at all', () => {
    const items: unknown[] = []
    for (let i = 0; i < 10; i += 1) {
      items.push({ id: `fill-${i}`, kind: 'button', label: 'x', x: i % 5, y: Math.floor(i / 5), w: 1, h: 1 })
    }
    items.push({ id: 'overflow', kind: 'button', label: 'x', w: 1, h: 1 })

    const raw = rawLayout({
      pages: [{ id: 'home', name: 'Home', cols: 5, rows: 2, items }],
    })

    const page = validateLayout(raw).pages[0] as Page
    expect(page.items.map((item) => item.id)).toEqual([
      'fill-0',
      'fill-1',
      'fill-2',
      'fill-3',
      'fill-4',
      'fill-5',
      'fill-6',
      'fill-7',
      'fill-8',
      'fill-9',
    ])
  })

  it('normalizes missing theme fields and deduplicates page ids', () => {
    const raw = rawLayout({
      theme: { mode: 'nonsense', accent: '#fff' },
      pages: [
        { id: 'home', name: 'Home', cols: 5, rows: 3, items: [] },
        { id: 'home', name: 'Other', cols: 5, rows: 3, items: [] },
      ],
    })

    const layout = validateLayout(raw)
    expect(layout.theme.mode).toBe('dark')
    expect(layout.theme.accent).toBe('#fff')
    expect(layout.theme.background).toBe(DEFAULT_THEME.background)
    expect(layout.pages[0]?.id).not.toBe(layout.pages[1]?.id)
  })

  it('rejects structurally invalid layouts', () => {
    expect(() => validateLayout(null)).toThrow(/object/i)
    expect(() => validateLayout({ version: 2, theme: DEFAULT_THEME, pages: [] })).toThrow(/version/i)
    expect(() => validateLayout({ version: 1, theme: DEFAULT_THEME, pages: 'nope' })).toThrow(/pages/i)
    expect(() => validateLayout({ version: 1, theme: DEFAULT_THEME, pages: [] })).toThrow(/at least one page/i)
    expect(() =>
      validateLayout(
        rawLayout({
          pages: [{ id: 'home', name: 'Home', cols: 5, rows: 3, items: [{ id: 'x', kind: 'gadget' }] }],
        }),
      ),
    ).toThrow(/kind/i)
  })

  it('rejects malformed action types', () => {
    expect(() =>
      validateLayout(
        rawLayout({
          pages: [
            {
              id: 'home',
              name: 'Home',
              cols: 5,
              rows: 3,
              items: [{ id: 'bad', kind: 'button', label: 'Bad', action: { type: 'exec', command: 'calc' } }],
            },
          ],
        }),
      ),
    ).toThrow(/action/i)
  })

  it('does not mutate the input object', () => {
    const raw = rawLayout({
      pages: [
        {
          id: 'home',
          name: 'Home',
          cols: 5,
          rows: 3,
          items: [
            { id: 'a', kind: 'button', label: 'A', w: 1, h: 1 },
            { id: 'b', kind: 'button', label: 'B', x: 0, y: 0, w: 1, h: 1 },
          ],
        },
      ],
    })
    const snapshot = JSON.parse(JSON.stringify(raw)) as unknown

    validateLayout(raw)

    expect(raw).toEqual(snapshot)
  })
})

describe('createDefaultLayout', () => {
  it('builds a two page starter deck with the expected widgets', () => {
    const layout = createDefaultLayout()
    expect(layout.pages.map((page) => page.name)).toEqual(['Home', 'Shortcuts'])

    const home = layout.pages[0] as Page
    const widgets = home.items.filter((item: Item) => item.kind === 'widget').map((item) => item.widget)
    expect(widgets).toEqual(expect.arrayContaining(['clock', 'cpu', 'memory', 'nowplaying']))

    const actions = home.items
      .filter((item): item is Extract<Item, { kind: 'button' }> => item.kind === 'button')
      .map((item) => item.action?.type)
    expect(actions).toEqual(expect.arrayContaining(['lock', 'volume', 'screenshot']))

    const shortcuts = layout.pages[1] as Page
    const shortcutActions = shortcuts.items
      .filter((item): item is Extract<Item, { kind: 'button' }> => item.kind === 'button')
      .map((item) => item.action?.type)
    expect(shortcutActions).toEqual(expect.arrayContaining(['media', 'hotkey']))
  })

  it('returns a fresh object on every call', () => {
    const first = createDefaultLayout()
    const home = first.pages[0] as Page
    ;(home.items[0] as Item).x = 4

    const second = createDefaultLayout()
    expect((second.pages[0] as Page).items[0]?.x).toBe(0)
  })
})

describe('layout type surface', () => {
  it('exposes a Layout type usable by consumers', () => {
    const layout: Layout = createDefaultLayout()
    expect(layout.version).toBe(1)
  })
})
