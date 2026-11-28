import { describe, expect, it } from 'vitest'

import { APP_NAME, CONFIG_DIR_NAME, DEFAULT_PORT } from '@deck/shared'

describe('workspace scaffold', () => {
  it('resolves @deck/shared through the workspace alias', () => {
    expect(APP_NAME).toBe('Deck')
    expect(DEFAULT_PORT).toBe(7420)
    expect(CONFIG_DIR_NAME).toBe('.deck')
  })
})
