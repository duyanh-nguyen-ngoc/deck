/**
 * @deck/shared — canonical types and pure helpers shared by the agent, the
 * phone deck, and the desktop management UI.
 */

export * from './schema.ts'
export * from './ws-frames.ts'
export * from './grid.ts'

/** Human readable product name. */
export const APP_NAME = 'Deck'

/** Default TCP port the local agent listens on. */
export const DEFAULT_PORT = 7420

/** Config directory name inside the user's home directory. */
export const CONFIG_DIR_NAME = '.deck'
