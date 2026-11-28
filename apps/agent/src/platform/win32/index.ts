/**
 * Windows Platform implementation.
 *
 * Input/audio calls go through the low-latency input helper; media, apps,
 * processes and network counters go through the media helper's RunspacePool.
 * Both helpers are persistent child processes owned by this adapter.
 */

import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import type { MediaState, ProcessInfo } from '@deck/shared'

import type { AppInfo, Platform, VolumeState } from '../types.ts'
import { parseHotkey } from './keys.ts'
import { createInputWorker, createPersistentWorker } from './worker.ts'

const MEDIA_HELPER = fileURLToPath(new URL('./media-helper.ps1', import.meta.url))

export type Win32Platform = Platform & {
  dispose(): Promise<void>
}

type RawProcess = {
  pid: number
  name: string
  cpuMs: number
  memoryMb: number
}

export function createWin32Platform(): Win32Platform {
  const input = createInputWorker()
  const media = createPersistentWorker({
    command: 'powershell.exe',
    args: [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      MEDIA_HELPER,
    ],
    timeoutMs: 8_000,
  })

  const platform: Win32Platform = {
    id: 'win32',

    async sendHotkey(chord) {
      await input.call('hotkey', {
        modifiers: chord.modifiers,
        key: chord.key,
        extended: chord.extended,
      })
    },

    async typeText(text) {
      await input.call('type', { text })
    },

    async lockScreen() {
      await input.call('lock')
    },

    async openTarget(target) {
      const child = spawn('cmd', ['/c', 'start', '', target], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      })
      child.unref()
    },

    async runShell(command) {
      const child = spawn('powershell.exe', ['-NoProfile', '-Command', command], {
        stdio: 'ignore',
        windowsHide: true,
      })
      child.unref()
    },

    async takeScreenshot(mode) {
      // Windows 11 routes both region and window capture through this chord.
      await platform.sendHotkey(parseHotkey('win+shift+s'))
      void mode
    },

    async mediaCommand(command) {
      await media.call('media.control', { command })
    },

    async readMedia() {
      return media.call<MediaState | null>('media.read')
    },

    async readVolume() {
      return input.call<VolumeState | null>('volume.get')
    },

    async setVolume(change) {
      await input.call('volume.set', change)
    },

    async listApps() {
      return media.call<AppInfo[]>('apps.list')
    },

    async getAppIcon(id) {
      return media.call<string | null>('apps.icon', { appId: id })
    },

    async topProcesses(sort = 'cpu') {
      const processes = await media.call<RawProcess[]>('procs.top', { sort })
      return processes.map((entry): ProcessInfo => ({
        pid: entry.pid,
        name: entry.name,
        cpu: entry.cpuMs,
        memory: entry.memoryMb,
      }))
    },

    async netCounters() {
      return media.call<{ rxBytes: number; txBytes: number } | null>('net.counters')
    },

    async dispose() {
      await Promise.all([input.dispose(), media.dispose()])
    },
  }

  return platform
}
