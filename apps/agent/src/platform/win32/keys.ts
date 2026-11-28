/**
 * Windows virtual-key mapping for hotkey strings such as `ctrl+shift+s`.
 *
 * `cmd` is treated as `Ctrl` on Windows so layouts authored on macOS remain
 * useful; `win` maps to the left Windows key.
 */

import type { KeyChord } from '../types.ts'

export const VK = {
  SHIFT: 0x10,
  CONTROL: 0x11,
  MENU: 0x12,
  LWIN: 0x5b,
  BACKSPACE: 0x08,
  TAB: 0x09,
  ENTER: 0x0d,
  SHIFT_KEY: 0x10,
  ESC: 0x1b,
  SPACE: 0x20,
  PAGEUP: 0x21,
  PAGEDOWN: 0x22,
  END: 0x23,
  HOME: 0x24,
  LEFT: 0x25,
  UP: 0x26,
  RIGHT: 0x27,
  DOWN: 0x28,
  INSERT: 0x2d,
  DELETE: 0x2e,
  PRINT: 0x2c,
  ZERO: 0x30,
  A: 0x41,
  C: 0x43,
  F4: 0x73,
  F1: 0x70,
  F13: 0x7c,
  F24: 0x87,
  L: 0x4c,
  S: 0x53,
} as const

const MODIFIER_ALIASES: Record<string, number> = {
  ctrl: VK.CONTROL,
  control: VK.CONTROL,
  cmd: VK.CONTROL,
  command: VK.CONTROL,
  shift: VK.SHIFT,
  alt: VK.MENU,
  option: VK.MENU,
  win: VK.LWIN,
  super: VK.LWIN,
  meta: VK.LWIN,
}

const EXTENDED_KEYS = new Set<number>([
  VK.PAGEUP,
  VK.PAGEDOWN,
  VK.END,
  VK.HOME,
  VK.LEFT,
  VK.UP,
  VK.RIGHT,
  VK.DOWN,
  VK.INSERT,
  VK.DELETE,
  VK.PRINT,
  VK.LWIN,
])

const NAMED_KEYS: Record<string, number> = {
  backspace: VK.BACKSPACE,
  tab: VK.TAB,
  enter: VK.ENTER,
  return: VK.ENTER,
  esc: VK.ESC,
  escape: VK.ESC,
  space: VK.SPACE,
  spacebar: VK.SPACE,
  pageup: VK.PAGEUP,
  pagedown: VK.PAGEDOWN,
  end: VK.END,
  home: VK.HOME,
  left: VK.LEFT,
  up: VK.UP,
  right: VK.RIGHT,
  down: VK.DOWN,
  insert: VK.INSERT,
  delete: VK.DELETE,
  del: VK.DELETE,
  print: VK.PRINT,
  printscreen: VK.PRINT,
  win: VK.LWIN,
  super: VK.LWIN,
}

function lookupKey(token: string): number {
  if (/^[a-z]$/.test(token)) return token.charCodeAt(0) - 97 + VK.A
  if (/^[0-9]$/.test(token)) return token.charCodeAt(0) - 48 + 0x30

  const functionMatch = /^f([1-9]|1\d|2[0-4])$/.exec(token)
  if (functionMatch !== null) return VK.F1 + Number(functionMatch[1]) - 1

  const named = NAMED_KEYS[token]
  if (named !== undefined) return named

  throw new Error(`Unknown key in hotkey: ${token}`)
}

/** Parses a hotkey string into press-order modifiers plus the main key. */
export function parseHotkey(spec: string): KeyChord {
  if (typeof spec !== 'string' || spec.trim().length === 0) {
    throw new Error('Hotkey specification must not be empty')
  }

  const tokens = spec.split('+').map((token) => token.trim().toLowerCase())

  if (tokens.length === 0) {
    throw new Error('Hotkey specification must not be empty')
  }

  const modifiers: number[] = []
  const keys: string[] = []

  for (const token of tokens) {
    const modifier = MODIFIER_ALIASES[token]
    if (modifier !== undefined) {
      if (!modifiers.includes(modifier)) modifiers.push(modifier)
    } else {
      keys.push(token)
    }
  }

  if (keys.length !== 1) {
    throw new Error(`Hotkey must contain exactly one main key: ${spec}`)
  }

  const key = lookupKey(keys[0] as string)
  return { modifiers, key, extended: EXTENDED_KEYS.has(key) }
}
