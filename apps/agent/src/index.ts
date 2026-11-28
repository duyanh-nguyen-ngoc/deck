import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

import { APP_NAME, DEFAULT_PORT } from '@deck/shared'
import { phoneUrls } from './net.ts'
import { createPlatform } from './platform/index.ts'
import { createAgent } from './server.ts'

const require = createRequire(import.meta.url)
const qrcode = require('qrcode-terminal') as {
  generate(input: string, options: { small: boolean }, callback: (text: string) => void): void
}

const HELP = `${APP_NAME} agent

Usage:
  deck [start] [--port <N>]       Start the local agent (default: ${DEFAULT_PORT})
  deck doctor                     Check firewall, network profile, and helper health
  deck pair                       Print the pairing QR code and current PIN
  deck service                    Manage the Windows logon task

Options:
  -h, --help                      Show this help
  -v, --version                   Show the version
      --port <N>                  Override the listening port

Commands other than start are implemented in Phase 6. The agent must run in
the signed-in interactive desktop session; a Windows service cannot use
SendInput, Core Audio, or media controls.
`

const args = process.argv.slice(2)

if (args.includes('--help') || args.includes('-h')) {
  console.log(HELP)
} else if (args.includes('--version') || args.includes('-v')) {
  console.log(`${APP_NAME} agent 0.1.0`)
} else {
  const knownCommands = ['start', 'doctor', 'pair', 'service']
  const command = knownCommands.find((candidate) => args.includes(candidate)) ?? 'start'

  if (command !== 'start') {
    console.error(`The \`${command}\` command is not implemented yet. Run \`deck --help\`.`)
    process.exitCode = 1
  } else {
    const portIndex = args.indexOf('--port')
    const port = portIndex === -1 ? DEFAULT_PORT : Number(args[portIndex + 1])

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      console.error('Invalid --port value. Expected an integer between 1 and 65535.')
      process.exitCode = 1
    } else {
      const platform = await createPlatform()
      const deckRoot = fileURLToPath(new URL('../../deck/dist/', import.meta.url))
      const manageRoot = fileURLToPath(new URL('../../manage/dist/', import.meta.url))
      const agent = await createAgent({
        port,
        platform,
        disposePlatformOnClose: true,
        staticRoots: { deck: deckRoot, manage: manageRoot },
      })
      const pin = agent.pairing.getPin()
      const urls = phoneUrls(port, pin)

      console.log(`${APP_NAME} agent listening on http://localhost:${port}`)
      console.log(`Management: http://localhost:${port}/manage/`)
      console.log(`Phone:      ${urls.base}`)
      console.log(`Pairing:    ${urls.pairingUrl}`)
      console.log(`PIN:        ${pin}`)
      qrcode.generate(urls.pairingUrl, { small: true }, (text) => console.log(text))

      const shutdown = (): void => {
        void agent.close().then(() => process.exit(0))
      }
      process.once('SIGINT', shutdown)
      process.once('SIGTERM', shutdown)
    }
  }
}
