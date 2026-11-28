import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ActionRunner, MAX_MACRO_DEPTH, MAX_MACRO_STEPS } from '../apps/agent/src/actions.ts'
import { VK, parseHotkey } from '../apps/agent/src/platform/win32/keys.ts'
import type { Platform } from '../apps/agent/src/platform/types.ts'
import type { Action } from '@deck/shared'

function mockPlatform() {
  return {
    id: 'win32' as NodeJS.Platform,
    sendHotkey: vi.fn(async () => undefined),
    typeText: vi.fn(async () => undefined),
    lockScreen: vi.fn(async () => undefined),
    openTarget: vi.fn(async (_target: string) => undefined),
    runShell: vi.fn(async (_command: string) => undefined),
    takeScreenshot: vi.fn(async (_mode?: 'region' | 'window' | 'screen') => undefined),
    mediaCommand: vi.fn(async (_command: string) => undefined),
    readMedia: vi.fn(async () => null),
    readVolume: vi.fn(async () => null),
    setVolume: vi.fn(async (_change: { command: 'up' | 'down' | 'mute' } | { level: number }) => undefined),
    listApps: vi.fn(async () => []),
    getAppIcon: vi.fn(async (_id: string) => null),
    topProcesses: vi.fn(async (_sort?: 'cpu' | 'memory') => []),
    netCounters: vi.fn(async () => null),
  }
}

let platform: ReturnType<typeof mockPlatform>
let typed: Platform
let sleeps: number[]

beforeEach(() => {
  platform = mockPlatform()
  typed = platform as unknown as Platform
  sleeps = []
})

function runner() {
  return ActionRunner(typed, {
    sleep: async (ms) => {
      sleeps.push(ms)
    },
  })
}

describe('ActionRunner dispatch', () => {
  it('dispatches every non-macro action to the matching Platform method', async () => {
    const actions: Array<[Action, keyof ReturnType<typeof mockPlatform>, unknown[]]> = [
      [{ type: 'open', target: 'notepad.exe' }, 'openTarget', ['notepad.exe']],
      [{ type: 'hotkey', keys: 'ctrl+shift+s' }, 'sendHotkey', [parseHotkey('ctrl+shift+s')]],
      [{ type: 'type', text: 'héllo' }, 'typeText', ['héllo']],
      [{ type: 'shell', command: 'dir' }, 'runShell', ['dir']],
      [{ type: 'media', command: 'next' }, 'mediaCommand', ['next']],
      [{ type: 'volume', command: 'mute' }, 'setVolume', [{ command: 'mute' }]],
      [{ type: 'lock' }, 'lockScreen', []],
      [{ type: 'screenshot', mode: 'region' }, 'takeScreenshot', ['region']],
    ]

    for (const [action, method, args] of actions) {
      await runner().run(action)
      expect(platform[method], method).toHaveBeenCalledWith(...args)
    }
  })

  it('treats a screenshot without a mode as the whole screen', async () => {
    await runner().run({ type: 'screenshot' })
    expect(platform.takeScreenshot).toHaveBeenCalledWith(undefined)
  })

  it('routes page navigation through the optional callback', async () => {
    const onNavigatePage = vi.fn()
    const withHandler = ActionRunner(typed, { onNavigatePage, sleep: async () => undefined })

    await withHandler.run({ type: 'page', page: 'shortcuts' })
    expect(onNavigatePage).toHaveBeenCalledWith('shortcuts')

    await runner().run({ type: 'page', page: 'shortcuts' })
    expect(platform.sendHotkey).not.toHaveBeenCalled()
  })
})

describe('ActionRunner macros', () => {
  it('runs steps in order and waits the requested delay between steps', async () => {
    const order: string[] = []
    platform.openTarget.mockImplementation(async (target) => {
      order.push(`open:${target}`)
    })
    platform.mediaCommand.mockImplementation(async (command) => {
      order.push(`media:${command}`)
    })

    await runner().run({
      type: 'macro',
      steps: [
        { action: { type: 'open', target: 'a' }, delayMs: 5 },
        { action: { type: 'media', command: 'next' }, delayMs: 17 },
      ],
    })

    expect(order).toEqual(['open:a', 'media:next'])
    expect(sleeps).toEqual([5, 17])
  })

  it('clamps delays to 0..10000 ms', async () => {
    await runner().run({
      type: 'macro',
      steps: [
        { action: { type: 'lock' }, delayMs: -100 },
        { action: { type: 'lock' }, delayMs: 50_000 },
      ],
    })

    expect(sleeps).toEqual([0, 10_000])
  })

  it('rejects too many steps', async () => {
    const steps = Array.from({ length: MAX_MACRO_STEPS + 1 }, () => ({ action: { type: 'lock' as const } }))
    await expect(runner().run({ type: 'macro', steps })).rejects.toThrow(/steps/i)
    expect(platform.lockScreen).not.toHaveBeenCalled()
  })

  it('rejects nesting beyond the depth guard', async () => {
    let action: Action = { type: 'lock' }
    for (let i = 0; i <= MAX_MACRO_DEPTH; i += 1) {
      action = { type: 'macro', steps: [{ action }] }
    }

    await expect(runner().run(action)).rejects.toThrow(/depth/i)
  })

  it('allows macros nested up to the depth limit', async () => {
    let action: Action = { type: 'lock' }
    for (let i = 0; i < MAX_MACRO_DEPTH - 1; i += 1) {
      action = { type: 'macro', steps: [{ action }] }
    }

    await expect(runner().run(action)).resolves.toBeUndefined()
    expect(platform.lockScreen).toHaveBeenCalledTimes(1)
  })

  it('rejects malformed actions before touching the platform', async () => {
    await expect(runner().run({ type: 'exec', command: 'calc' } as unknown as Action)).rejects.toThrow(/unknown action/i)
    expect(platform.runShell).not.toHaveBeenCalled()
  })
})

describe('key mapping', () => {
  it('exposes the Win32 modifier codes used by the helper', () => {
    expect(VK.CONTROL).toBe(0x11)
    expect(VK.SHIFT).toBe(0x10)
    expect(VK.MENU).toBe(0x12)
    expect(VK.LWIN).toBe(0x5b)
  })
})
