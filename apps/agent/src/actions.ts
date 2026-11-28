/**
 * Sequential action executor.
 *
 * Every action is validated before dispatch. Macro recursion and step counts
 * are bounded so a malformed saved layout cannot wedge the agent.
 */

import { isAction } from '@deck/shared'
import type { Action } from '@deck/shared'

import { parseHotkey } from './platform/win32/keys.ts'
import type { Platform } from './platform/types.ts'

export const MAX_MACRO_DEPTH = 3
export const MAX_MACRO_STEPS = 25
export const MAX_DELAY_MS = 10_000

export type ActionRunnerOptions = {
  sleep?: (ms: number) => Promise<void>
  onNavigatePage?: (pageId: string) => void
}

export type ActionRunner = {
  run(action: Action, depth?: number): Promise<void>
}

export function ActionRunner(platform: Platform, options: ActionRunnerOptions = {}): ActionRunner {
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))

  async function run(action: Action, depth = 0): Promise<void> {
    if (!isAction(action)) {
      throw new Error(`Unknown action: ${String((action as { type?: unknown })?.type)}`)
    }

    switch (action.type) {
      case 'open':
        await platform.openTarget(action.target)
        return
      case 'hotkey':
        await platform.sendHotkey(parseHotkey(action.keys))
        return
      case 'type':
        await platform.typeText(action.text)
        return
      case 'shell':
        await platform.runShell(action.command)
        return
      case 'media':
        await platform.mediaCommand(action.command)
        return
      case 'volume':
        await platform.setVolume({ command: action.command })
        return
      case 'lock':
        await platform.lockScreen()
        return
      case 'screenshot':
        await platform.takeScreenshot(action.mode)
        return
      case 'page':
        options.onNavigatePage?.(action.page)
        return
      case 'macro': {
        if (depth >= MAX_MACRO_DEPTH) {
          throw new Error(`Macro depth limit exceeded (${MAX_MACRO_DEPTH})`)
        }
        if (action.steps.length > MAX_MACRO_STEPS) {
          throw new Error(`Macro steps limit exceeded (${MAX_MACRO_STEPS})`)
        }

        for (const step of action.steps) {
          await run(step.action, depth + 1)
          const delay = Math.min(MAX_DELAY_MS, Math.max(0, step.delayMs ?? 0))
          await sleep(delay)
        }
        return
      }
    }
  }

  return { run }
}
