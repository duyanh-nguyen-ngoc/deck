/**
 * Declarative (no-code) plugin runtime.
 *
 * Every widget/action is gated by an explicit user permission grant. Fetch
 * failures are reported generically so URLs, headers and secrets never leak
 * into a toast or a log.
 */

import type { Action, Layout, PluginPayload, PluginSettingsValue } from '@deck/shared'

import { getDataDir } from '../config.ts'
import { PermissionError, assertPermission, hostAllowed } from './permissions.ts'
import { PluginHost } from './host.ts'
import type { PluginState } from './store.ts'
import type { PluginStore } from './store.ts'

export type FetchResponseLike = {
  ok: boolean
  json(): Promise<unknown>
  text(): Promise<string>
}

export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<FetchResponseLike>

export type RuntimeOptions = {
  store: PluginStore
  fetchFn?: FetchLike
  runCommand?: (command: string) => Promise<string>
  actionRunner?: { run(action: Action): Promise<void> }
  dataDir?: string
  onNotification?(title: string, body?: string, level?: string): void
}

type Settings = Record<string, PluginSettingsValue>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function interpolate(template: string, settings: Settings): string {
  return template.replace(/\{\{settings\.([A-Za-z0-9_-]+)\}\}/g, (_match, key: string) => {
    const value = settings[key]
    return value === undefined ? '' : String(value)
  })
}

function dotPath(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>(
    (current, key) => (isRecord(current) ? current[key] : undefined),
    value,
  )
}

function applyMap(value: unknown, map: Record<string, string> | undefined): unknown {
  if (map === undefined) return value
  const result: Record<string, unknown> = {}
  for (const [target, source] of Object.entries(map)) {
    result[target] = dotPath(value, source)
  }
  return result
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return { text }
  }
}

export function PluginRuntime(options: RuntimeOptions) {
  const fetchFn: FetchLike =
    options.fetchFn ??
    ((url, init) => fetch(url, init) as Promise<FetchResponseLike>)

  const hosts = new Map<string, PluginHost>()

  function getHostForState(state: PluginState): PluginHost | null {
    if (state.manifest.main === null) return null
    const existing = hosts.get(state.id)
    if (existing !== null && existing !== undefined) return existing

    const host = new PluginHost({
      pluginId: state.id,
      pluginDir: options.store.pluginDir(state.id),
      main: state.manifest.main,
      dataDir: options.dataDir ?? getDataDir(),
      granted: state.granted,
      onNotification: options.onNotification,
    })
    hosts.set(state.id, host)
    return host
  }

  async function hostCall(
    state: PluginState,
    method: 'provide' | 'action' | 'card',
    params: Record<string, unknown>,
  ): Promise<unknown> {
    const host = getHostForState(state)
    if (host === null) throw new Error('Code plugin host unavailable')
    if (!host.running) {
      host.start()
      await host.ready()
    }
    return host.call(method, params)
  }

  async function refresh(layout: Layout): Promise<Record<string, PluginPayload>> {
    const items: Record<string, PluginPayload> = {}

    for (const page of layout.pages) {
      for (const item of page.items) {
        if (item.kind !== 'widget' || item.widget !== 'plugin' || item.plugin === undefined) continue

        const state = await options.store.get(item.plugin.id)
        if (state === null || !state.enabled || state.granted === null) {
          items[item.id] = { error: 'Permission not granted' }
          continue
        }

        const definition = state.manifest.widgets.find((widget) => widget.id === item.plugin?.widget)
        if (definition === undefined) {
          items[item.id] = { error: 'Unknown plugin widget' }
          continue
        }

        const settings: Settings = { ...state.settings, ...(item.plugin.settings ?? {}) }
        const source = definition.source

        try {
          if (source.http !== undefined) {
            const url = interpolate(source.http.url, settings)
            if (!hostAllowed(url, state.granted.network)) {
              throw new PermissionError('Network permission denied')
            }
            const response = await fetchFn(url, {
              method: source.http.method,
              headers: source.http.headers,
              body: source.http.body === undefined ? undefined : interpolate(source.http.body, settings),
            })
            if (!response.ok) throw new Error('fetch failed')
            const payload = await response.json()
            items[item.id] = { render: definition.render, data: applyMap(payload, source.map) }
            continue
          }

          if (source.command !== undefined) {
            assertPermission(state.granted, 'shell')
            if (options.runCommand === undefined) throw new Error('no command runner')
            const raw = await options.runCommand(interpolate(source.command.run, settings))
            const payload = source.command.parse === 'text' ? { text: raw } : safeJson(raw)
            items[item.id] = { render: definition.render, data: applyMap(payload, source.map) }
            continue
          }

          try {
            const data = await hostCall(state, 'provide', {
              widgetId: definition.id,
              settings,
            })
            items[item.id] = { render: definition.render, data }
          } catch (error) {
            items[item.id] = {
              error: error instanceof PermissionError ? error.message : 'Plugin stopped',
            }
          }
        } catch (error) {
          items[item.id] = {
            error: error instanceof PermissionError ? error.message : 'Source failed',
          }
        }
      }
    }

    return items
  }

  async function runAction(action: Extract<Action, { type: 'plugin' }>): Promise<void> {
    const state = await options.store.get(action.plugin)
    if (state === null || !state.enabled || state.granted === null) {
      throw new PermissionError('Permission not granted')
    }

    const definition = state.manifest.actions.find((entry) => entry.id === action.action)
    if (definition === undefined) throw new Error('Unknown plugin action')

    const settings: Settings = { ...state.settings, ...(action.settings ?? {}) }
    const run = definition.run

    if (run.http !== undefined) {
      const url = interpolate(run.http.url, settings)
      if (!hostAllowed(url, state.granted.network)) throw new PermissionError('Network permission denied')
      const response = await fetchFn(url, {
        method: run.http.method,
        headers: run.http.headers,
        body: run.http.body === undefined ? undefined : interpolate(run.http.body, settings),
      })
      if (!response.ok) throw new Error('fetch failed')
      return
    }

    if (run.macro !== undefined) {
      if (options.actionRunner === undefined) throw new Error('no action runner')
      for (const step of run.macro) {
        await options.actionRunner.run(step.action)
        if (step.delayMs !== undefined && step.delayMs > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, Math.min(10_000, step.delayMs as number)))
        }
      }
      return
    }

    if (run.agent === true) {
      await hostCall(state, 'action', { actionId: definition.id, settings })
      return
    }

    throw new Error('Unknown plugin action runtime')
  }

  async function cardAction(
    pluginId: string,
    action: string,
    args: Record<string, string | number | boolean> | undefined,
  ): Promise<unknown> {
    const state = await options.store.get(pluginId)
    if (state === null || !state.enabled || state.granted === null) {
      throw new PermissionError('Permission not granted')
    }
    return hostCall(state, 'card', { action, args: args ?? {} })
  }

  function getHost(id: string): PluginHost | null {
    return hosts.get(id) ?? null
  }

  async function restartHost(id: string): Promise<boolean> {
    const host = hosts.get(id)
    if (host === null || host === undefined) return false
    await host.restart()
    return true
  }

  async function stopHost(id: string): Promise<boolean> {
    const host = hosts.get(id)
    if (host === null || host === undefined) return false
    await host.stop()
    return true
  }

  async function dispose(): Promise<void> {
    for (const host of hosts.values()) await host.stop()
    hosts.clear()
  }

  return { refresh, runAction, cardAction, getHost, restartHost, stopHost, dispose }
}

export type PluginRuntimeInstance = ReturnType<typeof PluginRuntime>

