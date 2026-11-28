import { describe, expect, it } from 'vitest'

import {
  analyzeNetworkProfiles,
  parseFirewallRules,
  parseNetworkProfiles,
} from '../apps/agent/src/doctor.ts'

const NETSH_ALLOW = `
Rule Name:                            Deck Agent 7420
---------------------------------------------------------------------------
Enabled:                              Yes
Direction:                            In
Profiles:                             Private
Grouping:                             Deck
LocalIP:                               Any
RemoteIP:                              LocalSubnet
Protocol:                              TCP
LocalPort:                             7420
Action:                               Allow

Rule Name:                            Block inbound 9999
---------------------------------------------------------------------------
Enabled:                              Yes
Direction:                            In
Profiles:                             Private,Public
LocalIP:                               Any
RemoteIP:                              Any
Protocol:                              TCP
LocalPort:                             9999
Action:                               Block
`

describe('parseFirewallRules', () => {
  it('finds an enabled inbound Allow rule for the agent port on Private', () => {
    const result = parseFirewallRules(NETSH_ALLOW, 7420)

    expect(result.allowed).toBe(true)
    expect(result.matchingRules).toHaveLength(1)
    expect(result.matchingRules[0]).toMatchObject({
      name: 'Deck Agent 7420',
      direction: 'In',
      action: 'Allow',
      enabled: true,
    })
    expect(result.matchingRules[0]?.profiles).toContain('Private')
  })

  it('ignores Block rules, disabled rules, other ports, and outbound rules', () => {
    const blocked = `
Rule Name:                            Block 7420
Enabled:                              Yes
Direction:                            In
Profiles:                             Private
LocalPort:                             7420
Action:                               Block
`
    expect(parseFirewallRules(blocked, 7420).allowed).toBe(false)

    const disabled = NETSH_ALLOW.replace('Enabled:                              Yes', 'Enabled:                              No')
    expect(parseFirewallRules(disabled, 7420).allowed).toBe(false)

    const outbound = NETSH_ALLOW.replace('Direction:                            In', 'Direction:                            Out')
    expect(parseFirewallRules(outbound, 7420).allowed).toBe(false)

    expect(parseFirewallRules(NETSH_ALLOW, 9999).allowed).toBe(false)
  })

  it('treats a Public-only rule as insufficient', () => {
    const publicOnly = `
Rule Name:                            Public only
Enabled:                              Yes
Direction:                            In
Profiles:                             Public
LocalPort:                             7420
Action:                               Allow
`
    expect(parseFirewallRules(publicOnly, 7420).allowed).toBe(false)
  })

  it('returns no matches for empty output', () => {
    expect(parseFirewallRules('', 7420)).toEqual({ allowed: false, matchingRules: [] })
  })
})

describe('network profile parsers', () => {
  const CSV = `"Name","NetworkCategory"
"Home Wi-Fi","Private"
"Coffee Shop","Public"
"Not connected","Public"
`

  it('parses CSV rows into name/category pairs', () => {
    expect(parseNetworkProfiles(CSV)).toEqual([
      { name: 'Home Wi-Fi', category: 'Private' },
      { name: 'Coffee Shop', category: 'Public' },
      { name: 'Not connected', category: 'Public' },
    ])
  })

  it('flags Public profiles with a fix command hint', () => {
    const result = analyzeNetworkProfiles(CSV)
    expect(result.hasPublic).toBe(true)
    expect(result.publicNames).toEqual(['Coffee Shop', 'Not connected'])
    expect(result.fixCommands[0]).toContain('Set-NetConnectionProfile')
  })

  it('is clean when every profile is Private', () => {
    const result = analyzeNetworkProfiles('"Name","NetworkCategory"\n"Home","Private"\n')
    expect(result.hasPublic).toBe(false)
    expect(result.fixCommands).toEqual([])
  })

  it('handles empty and quoted-comma CSV safely', () => {
    expect(parseNetworkProfiles('')).toEqual([])
    expect(parseNetworkProfiles('"Name","NetworkCategory"\n"Home, 5G","Private"\n')).toEqual([
      { name: 'Home, 5G', category: 'Private' },
    ])
  })
})
