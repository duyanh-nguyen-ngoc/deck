/**
 * Strict validator for plugin manifests (`deck.json` / `nookdeck.json`).
 *
 * Nothing from a manifest is trusted: renderers must be from the safe set,
 * `main` must stay inside the plugin directory, and network permissions must
 * be hostnames or exact WebSocket origins.
 */

import {
  PLUGIN_ID_RE,
  PLUGIN_RENDERERS,
  isAction,
} from '@deck/shared'
import type { MacroStep, PluginRenderer } from '@deck/shared'

export const PLUGIN_SETTING_TYPES = ['string', 'number', 'boolean', 'select', 'secret'] as const
export type PluginSettingType = (typeof PLUGIN_SETTING_TYPES)[number]

export type PluginSettingDef = {
  key: string
  type: PluginSettingType
  label: string
  default?: string | number | boolean
  options?: string[]
}

export type PluginPermissions = {
  network: string[]
  shell?: boolean
  keyboard?: boolean
  storage?: boolean
  notify?: boolean
}

export type PluginHttpSource = {
  url: string
  every?: number
  headers?: Record<string, string>
  method?: string
  body?: string
}

export type PluginWidgetDef = {
  id: string
  name: string
  render: PluginRenderer
  sizes?: string[]
  settings?: string[]
  preview?: string
  source: {
    http?: PluginHttpSource
    command?: { run: string; every?: number; parse?: 'json' | 'text' }
    agent?: { every?: number }
    map?: Record<string, string>
  }
}

export type PluginActionDef = {
  id: string
  name: string
  settings?: string[]
  run: {
    http?: PluginHttpSource
    macro?: MacroStep[]
    agent?: boolean
  }
}

export type PluginManifest = {
  id: string
  name: string
  version: string
  author?: string
  description?: string
  main: string | null
  permissions: PluginPermissions
  settings: PluginSettingDef[]
  widgets: PluginWidgetDef[]
  actions: PluginActionDef[]
}

const SEMVER_RE = /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/
const HOSTNAME_RE = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i
const WS_ORIGIN_RE = /^wss?:\/\/[a-z0-9.-]+:\d{1,5}$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPrimitive(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty string`)
  }
  return value.trim()
}

function validateNetworkEntry(entry: unknown): string {
  if (typeof entry !== 'string' || entry.length === 0) {
    throw new Error('permissions.network entries must be hostnames or exact WebSocket origins')
  }
  const value = entry.trim()
  if (WS_ORIGIN_RE.test(value)) return value
  if (HOSTNAME_RE.test(value) && !value.includes('/') && !value.includes(':')) return value
  throw new Error(`permissions.network entry is not a valid hostname or ws origin: ${entry}`)
}

function validateMain(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('main must be a relative path or null')
  }
  const normalized = value.replace(/\\/g, '/')
  const segments = normalized.split('/')
  if (
    normalized.startsWith('/') ||
    /^[A-Za-z]:/.test(normalized) ||
    segments.includes('..') ||
    segments.includes('.')
  ) {
    throw new Error(`main must not escape the plugin directory: ${value}`)
  }
  return value
}

export function validatePermissions(value: unknown): PluginPermissions {
  if (value === undefined) return { network: [] }
  if (!isRecord(value)) throw new Error('permissions must be an object')

  const rawNetwork = value.network ?? []
  if (!Array.isArray(rawNetwork)) throw new Error('permissions.network must be an array')
  const network = rawNetwork.map(validateNetworkEntry)

  const permissions: PluginPermissions = { network }
  for (const key of ['shell', 'keyboard', 'storage', 'notify'] as const) {
    const flag = value[key]
    if (flag !== undefined) {
      if (typeof flag !== 'boolean') throw new Error(`permissions.${key} must be a boolean`)
      permissions[key] = flag
    }
  }
  return permissions
}

function validateSettings(value: unknown): PluginSettingDef[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error('settings must be an array')

  return value.map((entry, index) => {
    if (!isRecord(entry)) throw new Error(`settings[${index}] must be an object`)
    const key = requireString(entry.key, `settings[${index}].key`)
    const type = entry.type
    if (typeof type !== 'string' || !(PLUGIN_SETTING_TYPES as readonly string[]).includes(type)) {
      throw new Error(`settings[${index}].type is not supported`)
    }
    const label = requireString(entry.label, `settings[${index}].label`)
    const setting: PluginSettingDef = { key, type: type as PluginSettingType, label }
    if (entry.default !== undefined) {
      if (!isPrimitive(entry.default)) throw new Error(`settings[${index}].default must be a primitive`)
      setting.default = entry.default
    }
    if (entry.options !== undefined) {
      if (!Array.isArray(entry.options) || !entry.options.every((option) => typeof option === 'string')) {
        throw new Error(`settings[${index}].options must be an array of strings`)
      }
      setting.options = entry.options as string[]
    }
    return setting
  })
}

function validateStringArray(value: unknown, label: string): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    throw new Error(`${label} must be an array of strings`)
  }
  return value as string[]
}

function validateHeaders(value: unknown, label: string): Record<string, string> | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value) || !Object.values(value).every((entry) => typeof entry === 'string')) {
    throw new Error(`${label} must be an object of string values`)
  }
  return value as Record<string, string>
}

function validateHttp(value: unknown, label: string): PluginHttpSource {
  if (!isRecord(value)) throw new Error(`${label} must be an object`)
  const url = requireString(value.url, `${label}.url`)
  const source: PluginHttpSource = { url }
  if (value.every !== undefined) {
    if (typeof value.every !== 'number' || value.every < 1) throw new Error(`${label}.every must be a positive number`)
    source.every = value.every
  }
  const headers = validateHeaders(value.headers, `${label}.headers`)
  if (headers !== undefined) source.headers = headers
  if (value.method !== undefined) source.method = requireString(value.method, `${label}.method`)
  if (value.body !== undefined) source.body = requireString(value.body, `${label}.body`)
  return source
}

function validateSource(value: unknown, index: number): PluginWidgetDef['source'] {
  if (!isRecord(value)) throw new Error(`widgets[${index}].source must be an object`)

  const source: PluginWidgetDef['source'] = {}
  if (value.http !== undefined) source.http = validateHttp(value.http, `widgets[${index}].source.http`)
  if (value.command !== undefined) {
    if (!isRecord(value.command)) throw new Error(`widgets[${index}].source.command must be an object`)
    const command = value.command
    const run = requireString(command.run, `widgets[${index}].source.command.run`)
    source.command = { run }
    if (command.every !== undefined) {
      if (typeof command.every !== 'number' || command.every < 1) throw new Error('command.every must be positive')
      source.command.every = command.every
    }
    if (command.parse !== undefined) {
      if (command.parse !== 'json' && command.parse !== 'text') throw new Error('command.parse must be json or text')
      source.command.parse = command.parse
    }
  }
  if (value.agent !== undefined) {
    if (!isRecord(value.agent)) throw new Error(`widgets[${index}].source.agent must be an object`)
    source.agent = {}
    if (value.agent.every !== undefined) {
      if (typeof value.agent.every !== 'number' || value.agent.every < 1) throw new Error('agent.every must be positive')
      source.agent.every = value.agent.every
    }
  }
  if (source.http === undefined && source.command === undefined && source.agent === undefined) {
    throw new Error(`widgets[${index}].source must declare http, command, or agent`)
  }

  if (value.map !== undefined) {
    if (!isRecord(value.map) || !Object.values(value.map).every((entry) => typeof entry === 'string')) {
      throw new Error(`widgets[${index}].source.map must map strings to strings`)
    }
    source.map = value.map as Record<string, string>
  }
  return source
}

function validateWidgets(value: unknown): PluginWidgetDef[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error('widgets must be an array')

  return value.map((entry, index) => {
    if (!isRecord(entry)) throw new Error(`widgets[${index}] must be an object`)
    const id = requireString(entry.id, `widgets[${index}].id`)
    const name = requireString(entry.name, `widgets[${index}].name`)
    if (typeof entry.render !== 'string' || !(PLUGIN_RENDERERS as readonly string[]).includes(entry.render)) {
      throw new Error(`widgets[${index}].render is not a safe renderer`)
    }
    const widget: PluginWidgetDef = {
      id,
      name,
      render: entry.render as PluginRenderer,
      source: validateSource(entry.source, index),
    }
    const sizes = validateStringArray(entry.sizes, `widgets[${index}].sizes`)
    if (sizes !== undefined) widget.sizes = sizes
    const settings = validateStringArray(entry.settings, `widgets[${index}].settings`)
    if (settings !== undefined) widget.settings = settings
    if (entry.preview !== undefined) widget.preview = requireString(entry.preview, `widgets[${index}].preview`)
    return widget
  })
}

function validateActions(value: unknown): PluginActionDef[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error('actions must be an array')

  return value.map((entry, index) => {
    if (!isRecord(entry)) throw new Error(`actions[${index}] must be an object`)
    const id = requireString(entry.id, `actions[${index}].id`)
    const name = requireString(entry.name, `actions[${index}].name`)

    if (!isRecord(entry.run)) throw new Error(`actions[${index}].run must be an object`)
    const rawRun = entry.run
    const run: PluginActionDef['run'] = {}
    let forms = 0
    if (rawRun.http !== undefined) {
      run.http = validateHttp(rawRun.http, `actions[${index}].run.http`)
      forms += 1
    }
    if (rawRun.macro !== undefined) {
      if (!Array.isArray(rawRun.macro) || !rawRun.macro.every((step) => isRecord(step) && isAction(step.action))) {
        throw new Error(`actions[${index}].run.macro contains an invalid step`)
      }
      run.macro = rawRun.macro as MacroStep[]
      forms += 1
    }
    if (rawRun.agent !== undefined) {
      if (rawRun.agent !== true) throw new Error(`actions[${index}].run.agent must be true`)
      run.agent = true
      forms += 1
    }
    if (forms !== 1) throw new Error(`actions[${index}].run must declare exactly one of http, macro, or agent`)

    const action: PluginActionDef = { id, name, run }
    const settings = validateStringArray(entry.settings, `actions[${index}].settings`)
    if (settings !== undefined) action.settings = settings
    return action
  })
}

/** Parses and validates a plugin manifest, throwing on any unsafe field. */
export function parseManifest(raw: unknown): PluginManifest {
  if (!isRecord(raw)) throw new Error('manifest must be an object')

  const id = requireString(raw.id, 'id')
  if (!PLUGIN_ID_RE.test(id)) throw new Error(`invalid plugin id: ${id}`)

  const name = requireString(raw.name, 'name')
  const version = requireString(raw.version, 'version')
  if (!SEMVER_RE.test(version)) throw new Error(`invalid plugin version: ${version}`)

  const manifest: PluginManifest = {
    id,
    name,
    version,
    main: validateMain(raw.main),
    permissions: validatePermissions(raw.permissions),
    settings: validateSettings(raw.settings),
    widgets: validateWidgets(raw.widgets),
    actions: validateActions(raw.actions),
  }

  if (raw.author !== undefined) manifest.author = requireString(raw.author, 'author')
  if (raw.description !== undefined) manifest.description = requireString(raw.description, 'description')
  return manifest
}
