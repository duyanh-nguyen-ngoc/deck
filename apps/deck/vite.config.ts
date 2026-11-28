import legacy from '@vitejs/plugin-legacy'
import preact from '@preact/preset-vite'
import { defineConfig } from 'vite'

export default defineConfig({
  base: '/',
  plugins: [
    preact(),
    legacy({ targets: ['safari >= 12', 'chrome >= 60'] }),
  ],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:7420',
      '/ws': { target: 'ws://127.0.0.1:7420', ws: true },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
})
