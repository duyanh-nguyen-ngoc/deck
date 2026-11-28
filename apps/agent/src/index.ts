import { APP_NAME, DEFAULT_PORT } from '@deck/shared'

const HELP = `${APP_NAME} agent

Usage:
  deck [command] [options]

Commands:
  start            Start the local agent (HTTP + WebSocket) on port ${DEFAULT_PORT}
  doctor           Check firewall, network profile, and helper health
  pair             Print the pairing QR code and current PIN
  service          Manage the Windows logon task

Options:
  -h, --help       Show this help
  -v, --version    Show the version

Notes:
  The agent must run inside the signed-in interactive desktop session.
  It cannot control input, audio, or media from a Windows service.
`

const args = process.argv.slice(2)

if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log(HELP)
} else if (args.includes('--version') || args.includes('-v')) {
  console.log(`${APP_NAME} agent 0.1.0`)
} else {
  console.error(`Unknown command: ${args.join(' ')}`)
  console.error('Run `deck --help` for usage.')
  process.exitCode = 1
}
