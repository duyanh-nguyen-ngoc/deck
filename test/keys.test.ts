import { describe, expect, it } from 'vitest'

import { VK, parseHotkey } from '../apps/agent/src/platform/win32/keys.ts'

describe('parseHotkey', () => {
  it('parses modifier combinations into Win32 virtual key codes', () => {
    expect(parseHotkey('ctrl+shift+s')).toEqual({ modifiers: [VK.CONTROL, VK.SHIFT], key: VK.S, extended: false })
    expect(parseHotkey('win+l')).toEqual({ modifiers: [VK.LWIN], key: VK.L, extended: false })
    expect(parseHotkey('alt+f4')).toEqual({ modifiers: [VK.MENU], key: VK.F4, extended: false })
    expect(parseHotkey('cmd+c')).toEqual({ modifiers: [VK.CONTROL], key: VK.C, extended: false })
  })

  it('normalizes aliases, whitespace, and case', () => {
    expect(parseHotkey('CTRL+Shift+A')).toEqual({ modifiers: [VK.CONTROL, VK.SHIFT], key: VK.A, extended: false })
    expect(parseHotkey(' control + alt + delete ')).toEqual({
      modifiers: [VK.CONTROL, VK.MENU],
      key: VK.DELETE,
      extended: true,
    })
    expect(parseHotkey('esc')).toEqual({ modifiers: [], key: VK.ESC, extended: false })
    expect(parseHotkey('space')).toEqual({ modifiers: [], key: VK.SPACE, extended: false })
  })

  it('supports function keys, arrows, and navigation keys', () => {
    expect(parseHotkey('f1').key).toBe(VK.F1)
    expect(parseHotkey('f13').key).toBe(VK.F13)
    expect(parseHotkey('f24').key).toBe(VK.F24)
    expect(parseHotkey('up')).toEqual({ modifiers: [], key: VK.UP, extended: true })
    expect(parseHotkey('right')).toEqual({ modifiers: [], key: VK.RIGHT, extended: true })
    expect(parseHotkey('home')).toEqual({ modifiers: [], key: VK.HOME, extended: true })
    expect(parseHotkey('enter')).toEqual({ modifiers: [], key: VK.ENTER, extended: false })
  })

  it('rejects empty or unknown key names with clear errors', () => {
    expect(() => parseHotkey('')).toThrow(/empty/i)
    expect(() => parseHotkey('   ')).toThrow(/empty/i)
    expect(() => parseHotkey('ctrl+')).toThrow(/unknown/i)
    expect(() => parseHotkey('ctrl+banana')).toThrow(/banana/i)
    expect(() => parseHotkey('f99')).toThrow(/unknown/i)
  })
})
