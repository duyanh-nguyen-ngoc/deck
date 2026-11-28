import type { Platform } from './types.ts'

export * from './types.ts'

/** The current host OS; only `win32` has a platform adapter in v1. */
export function currentPlatformId(): NodeJS.Platform {
  return process.platform
}

export type OwnedPlatform = Platform & { dispose(): Promise<void> }

/** Creates the platform adapter for the current OS, including its helpers. */
export async function createPlatform(): Promise<OwnedPlatform> {
  if (process.platform === 'win32') {
    const { createWin32Platform } = await import('./win32/index.ts')
    return createWin32Platform()
  }
  throw new Error(`Unsupported platform: ${process.platform}`)
}
