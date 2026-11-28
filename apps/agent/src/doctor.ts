/**
 * Read-only diagnostics for the Windows agent.
 *
 * `doctor` reports problems and prints exact fix commands; it never changes
 * firewall rules, network profiles, scheduled tasks, or any other OS setting.
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { DEFAULT_PORT } from '@deck/shared'
import { getDataDir } from './config.ts'

export type FirewallRule = {
  name: string
  profiles: string[]
  direction: string
  action: string
  localPort: string
  enabled: boolean
}

export type FirewallAnalysis = {
  allowed: boolean
  matchingRules: FirewallRule[]
}

/** Parses the text output of `netsh advfirewall firewall show rule name=all`. */
export function parseFirewallRules(output: string, port: number): FirewallAnalysis {
  const blocks = output.split(/^Rule Name:\s*/m).slice(1)
  const matchingRules: FirewallRule[] = []

  for (const block of blocks) {
    const lines = block.split(/\r?\n/)
    const name = (lines[0] ?? '').trim()
    const fields: Record<string, string> = {}

    for (const line of lines.slice(1)) {
      const match = /^([A-Za-z][A-Za-z ]*):\s*(.*)$/.exec(line.trim())
      if (match !== null) fields[match[1]?.trim().toLowerCase() ?? ''] = (match[2] ?? '').trim()
    }

    const ports = (fields['localport'] ?? '').split(',').map((value) => value.trim())
    const profiles = (fields['profiles'] ?? '').split(',').map((value) => value.trim()).filter((value) => value.length > 0)
    const enabled = (fields['enabled'] ?? '').toLowerCase() === 'yes'
    const direction = fields['direction'] ?? ''
    const action = fields['action'] ?? ''

    if (
      name.length > 0 &&
      enabled &&
      direction.toLowerCase() === 'in' &&
      action.toLowerCase() === 'allow' &&
      ports.includes(String(port)) &&
      profiles.some((profile) => profile === 'Private' || profile === 'Domain' || profile === 'Any')
    ) {
      matchingRules.push({ name, profiles, direction, action, localPort: fields['localport'] ?? '', enabled })
    }
  }

  return { allowed: matchingRules.length > 0, matchingRules }
}

export type NetworkProfile = {
  name: string
  category: string
}

function parseCsvLine(line: string): string[] {
  const values: string[] = []
  let current = ''
  let quoted = false

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i] ?? ''
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"'
        i += 1
      } else {
        quoted = !quoted
      }
    } else if (char === ',' && !quoted) {
      values.push(current)
      current = ''
    } else {
      current += char
    }
  }
  values.push(current)
  return values
}

/** Parses `Get-NetConnectionProfile | ConvertTo-Csv -NoTypeInformation`. */
export function parseNetworkProfiles(csv: string): NetworkProfile[] {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim().length > 0)
  if (lines.length < 2) return []

  return lines
    .slice(1)
    .map(parseCsvLine)
    .filter((columns) => columns.length >= 2)
    .map((columns) => ({ name: columns[0] ?? '', category: columns[1] ?? '' }))
}

export type NetworkAnalysis = {
  profiles: NetworkProfile[]
  hasPublic: boolean
  publicNames: string[]
  fixCommands: string[]
}

export function analyzeNetworkProfiles(csv: string): NetworkAnalysis {
  const profiles = parseNetworkProfiles(csv)
  const publicProfiles = profiles.filter((profile) => profile.category.toLowerCase() === 'public')

  return {
    profiles,
    hasPublic: publicProfiles.length > 0,
    publicNames: publicProfiles.map((profile) => profile.name),
    fixCommands: publicProfiles.map(
      (profile) => `Set-NetConnectionProfile -Name "${profile.name}" -NetworkCategory Private`,
    ),
  }
}

export type CheckLevel = 'PASS' | 'WARN' | 'FAIL'

export type DoctorCheck = {
  name: string
  level: CheckLevel
  detail: string
  fix?: string
}

export type DoctorReport = {
  checks: DoctorCheck[]
  ok: boolean
}

export type ExecFn = (command: string, args: string[]) => string

const defaultExec: ExecFn = (command, args) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

function safeExec(exec: ExecFn, command: string, args: string[]): string {
  try {
    return exec(command, args)
  } catch (error) {
    return ''
  }
}

export function runDoctor(port: number = DEFAULT_PORT, exec: ExecFn = defaultExec): DoctorReport {
  const checks: DoctorCheck[] = []

  // 1. Interactive desktop session (never Session 0).
  if (process.platform !== 'win32') {
    checks.push({ name: 'Interactive desktop session', level: 'PASS', detail: `Non-Windows host (${process.platform}); session check not applicable.` })
  } else {
    const sessionOutput = safeExec(exec, 'powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '(Get-Process -Id $PID).SessionId',
    ]).trim()
    const sessionId = Number(sessionOutput)
    checks.push(
      Number.isInteger(sessionId) && sessionId > 0
        ? { name: 'Interactive desktop session', level: 'PASS', detail: `Session ${sessionId} — SendInput, Core Audio and GSMTC are available.` }
        : {
            name: 'Interactive desktop session',
            level: 'FAIL',
            detail: `Session ${sessionOutput || 'unknown'} looks like Session 0; input/media APIs will silently fail.`,
            fix: 'Start Deck normally from your signed-in desktop. Never register it as a Windows Service.',
          },
    )
  }

  // 2. Firewall inbound rule.
  const firewallOutput = safeExec(exec, 'netsh', ['advfirewall', 'firewall', 'show', 'rule', 'name=all'])
  const firewall = parseFirewallRules(firewallOutput, port)
  checks.push(
    firewall.allowed
      ? { name: 'Firewall inbound rule', level: 'PASS', detail: `Inbound Allow rule for TCP ${port}: ${firewall.matchingRules.map((rule) => rule.name).join(', ')}` }
      : {
          name: 'Firewall inbound rule',
          level: 'WARN',
          detail: `No Private/Domain inbound Allow rule found for TCP ${port}. Phones on Wi-Fi may not connect.`,
          fix: `netsh advfirewall firewall add rule name="Deck Agent ${port}" dir=in action=allow protocol=TCP localport=${port} remoteip=localsubnet profile=Private`,
        },
  )

  // 3. Network profile.
  const profileOutput = safeExec(exec, 'powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    'Get-NetConnectionProfile | Select-Object Name,NetworkCategory | ConvertTo-Csv -NoTypeInformation',
  ])
  const network = analyzeNetworkProfiles(profileOutput)
  checks.push(
    network.hasPublic
      ? {
          name: 'Network profile',
          level: 'WARN',
          detail: `Public profile on: ${network.publicNames.join(', ')}. Windows blocks LAN discovery on Public networks.`,
          fix: network.fixCommands.join(' ; '),
        }
      : {
          name: 'Network profile',
          level: network.profiles.length === 0 ? 'WARN' : 'PASS',
          detail:
            network.profiles.length === 0
              ? 'No network profiles reported (offline or unsupported host).'
              : `Profiles: ${network.profiles.map((profile) => `${profile.name}=${profile.category}`).join(', ')}`,
        },
  )

  // 4. Helpers and cached native DLL.
  const helperRoot = fileURLToPath(new URL('./platform/win32/', import.meta.url))
  const helperNames = ['input-helper.ps1', 'media-helper.ps1']
  const missingHelpers = helperNames.filter((name) => !existsSync(`${helperRoot}${name}`))
  let cachedDlls: string[] = []
  try {
    cachedDlls = readdirSync(`${getDataDir()}/cache`).filter((name) => /^native-[0-9a-f]+\.dll$/.test(name))
  } catch {
    cachedDlls = []
  }

  checks.push(
    missingHelpers.length === 0 && cachedDlls.length > 0
      ? { name: 'PowerShell helpers & cached DLL', level: 'PASS', detail: `${helperNames.join(', ')} present; cached ${cachedDlls.join(', ')}` }
      : {
          name: 'PowerShell helpers & cached DLL',
          level: 'WARN',
          detail: `Missing helpers: ${missingHelpers.join(', ') || 'none'}; cached DLL: ${cachedDlls.join(', ') || 'none'}`,
          fix: 'Start the agent once so input-helper.ps1 compiles native.cs into ~/.deck/cache/.',
        },
  )

  // 5. Built frontends.
  const deckIndex = fileURLToPath(new URL('../../deck/dist/index.html', import.meta.url))
  const manageIndex = fileURLToPath(new URL('../../manage/dist/index.html', import.meta.url))
  const missingAssets = [deckIndex, manageIndex].filter((path) => !existsSync(path))
  checks.push(
    missingAssets.length === 0
      ? { name: 'Built frontends', level: 'PASS', detail: 'apps/deck/dist and apps/manage/dist are present.' }
      : {
          name: 'Built frontends',
          level: 'WARN',
          detail: `Missing built assets: ${missingAssets.join(', ')}`,
          fix: 'npm run build',
        },
  )

  return { checks, ok: checks.every((check) => check.level !== 'FAIL') }
}

export function printDoctor(report: DoctorReport): void {
  for (const check of report.checks) {
    console.log(`[${check.level}] ${check.name}: ${check.detail}`)
    if (check.fix !== undefined) console.log(`       fix: ${check.fix}`)
  }
  console.log(report.ok ? 'Doctor: no blocking problems found.' : 'Doctor: blocking problems found (see FAIL above).')
}
