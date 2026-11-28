import type { MediaState, ProcessInfo } from '@deck/shared'

/** A normalized hotkey: Win32 VK codes for modifiers and the main key. */
export type KeyChord = {
  modifiers: number[]
  key: number
  extended: boolean
}

export type AppInfo = {
  id: string
  name: string
  target: string
}

export type VolumeState = {
  level: number
  muted: boolean
}

/**
 * OS-agnostic boundary for all machine-affecting operations.
 *
 * Unit tests always inject a mock implementation; real Windows calls only
 * happen inside smoke scripts and the Win32 adapter.
 */
export interface Platform {
  readonly id: NodeJS.Platform
  sendHotkey(keys: KeyChord): Promise<void>
  typeText(text: string): Promise<void>
  lockScreen(): Promise<void>
  openTarget(target: string): Promise<void>
  runShell(command: string): Promise<void>
  takeScreenshot(mode?: 'region' | 'window' | 'screen'): Promise<void>
  mediaCommand(cmd: 'playpause' | 'next' | 'previous'): Promise<void>
  readMedia(): Promise<MediaState | null>
  readVolume(): Promise<VolumeState | null>
  setVolume(change: { command: 'up' | 'down' | 'mute' } | { level: number }): Promise<void>
  listApps(): Promise<AppInfo[]>
  getAppIcon(id: string): Promise<string | null>
  topProcesses(sort?: 'cpu' | 'memory'): Promise<ProcessInfo[]>
  netCounters(): Promise<{ rxBytes: number; txBytes: number } | null>
  dispose?(): Promise<void>
}
