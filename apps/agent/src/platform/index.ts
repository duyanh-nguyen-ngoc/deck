export * from './types.ts'

/** The current host OS; only `win32` has a platform adapter in v1. */
export function currentPlatformId(): NodeJS.Platform {
  return process.platform
}
