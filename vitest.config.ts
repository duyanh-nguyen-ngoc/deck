import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const sharedEntry = fileURLToPath(new URL('./packages/shared/src/index.ts', import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@deck/shared': sharedEntry,
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    passWithNoTests: false,
  },
})
