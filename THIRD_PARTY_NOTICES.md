# Third-Party Notices

Deck is an independent project inspired by [`howznguyen/nookdeck`](https://github.com/howznguyen/nookdeck) (MIT License).

## Runtime and Build Dependencies

Direct dependencies across the workspaces (full license texts are distributed with each package in `node_modules/`):

| Package | License | Purpose |
|---|---|---|
| `ws` | MIT | WebSocket server for the local agent |
| `qrcode-terminal` | Apache-2.0 | Terminal QR code output during agent startup |
| `preact` | MIT | Lightweight UI runtime for the phone deck (`apps/deck`) |
| `@preact/preset-vite` | MIT | Preact Vite integration |
| `@vitejs/plugin-legacy` | MIT | ES5/polyfill bundle generation for Safari 12+ / Chrome 60+ |
| `react` / `react-dom` | MIT | UI runtime for the desktop management app (`apps/manage`) |
| `tailwindcss` / `@tailwindcss/vite` | MIT | Styling for the desktop management app |
| `qrcode-generator` | MIT | QR code rendering in the management pairing view |
| `vite` | MIT | Frontend bundler |
| `typescript` | Apache-2.0 | Type checking across all workspaces |
| `vitest` | MIT | Unit and integration test runner |
| `@types/node` / `@types/ws` / `@types/react*` | MIT | TypeScript type definitions |

## Data Sources

- **Weather**: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0)
