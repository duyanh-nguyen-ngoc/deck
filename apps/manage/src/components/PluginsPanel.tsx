import { useCallback, useEffect, useState } from 'react'
import type { JSX } from 'react'

import { api } from '../api.ts'
import type { PluginPermissions, PluginSummary } from '../api.ts'

export type PluginsPanelProps = {
  onPluginsChanged?: () => void
}

export function PluginsPanel({ onPluginsChanged }: PluginsPanelProps): JSX.Element {
  const [plugins, setPlugins] = useState<PluginSummary[]>([])
  const [source, setSource] = useState('')
  const [status, setStatus] = useState('')
  const [logs, setLogs] = useState<Record<string, string[]>>({})
  const [drafts, setDrafts] = useState<Record<string, PluginPermissions>>({})

  const refresh = useCallback(async () => {
    try {
      const list = await api.getPlugins()
      setPlugins(list)
      onPluginsChanged?.()
    } catch (cause) {
      setStatus((cause as Error).message)
    }
  }, [onPluginsChanged])

  useEffect(() => {
    void refresh()
  }, [refresh])

  function draftFor(plugin: PluginSummary): PluginPermissions {
    return drafts[plugin.id] ?? plugin.granted ?? {
      network: [...(plugin.manifest?.permissions?.network ?? [])],
      shell: false,
      keyboard: false,
      storage: false,
      notify: false,
    }
  }

  function updateDraft(id: string, next: PluginPermissions): void {
    setDrafts((current) => ({ ...current, [id]: next }))
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="card">
        <h2 className="text-lg font-semibold mb-3">Install a plugin</h2>
        <div className="flex gap-2 max-w-2xl">
          <input
            className="field"
            placeholder="Local folder path or https://github.com/owner/repo"
            value={source}
            onChange={(event) => setSource(event.target.value)}
          />
          <button
            className="btn self-start"
            onClick={() => {
              void api.installPlugin(source.trim()).then(async () => {
                setSource('')
                setStatus('Plugin installed. Review and grant permissions before it runs.')
                await refresh()
              }).catch((cause: Error) => setStatus(cause.message))
            }}
          >
            Install
          </button>
        </div>
        <p className="text-xs muted mt-2">
          Plugins never run on install. Permissions must be granted explicitly below.
        </p>
        {status.length > 0 && <p className="text-xs text-amber-400 mt-2">{status}</p>}
      </section>

      {plugins.length === 0 && <p className="text-sm muted">No plugins installed yet.</p>}

      {plugins.map((plugin) => {
        const draft = draftFor(plugin)
        const manifest = plugin.manifest

        return (
          <section className="card" key={plugin.id}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold">{plugin.name} <span className="muted text-xs">v{plugin.version}</span></h3>
                <p className="text-xs muted">
                  {plugin.id} · {plugin.main === null ? 'no-code' : `code: ${plugin.main}`} · {plugin.source.kind}: {plugin.source.detail}
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={plugin.enabled}
                  onChange={(event) => {
                    void api.setPluginEnabled(plugin.id, event.target.checked).then(() => refresh())
                  }}
                />
                Enabled
              </label>
            </div>

            <div className="grid gap-3 md:grid-cols-2 mt-4">
              <div>
                <h4 className="text-sm font-semibold mb-2">Permissions</h4>
                {plugin.granted === null && <p className="text-xs text-amber-400 mb-2">Not granted — this plugin cannot run.</p>}
                <label className="block text-xs muted">
                  Allowed hosts / exact ws origins (one per line)
                  <textarea
                    className="field mt-1 h-20"
                    value={draft.network.join('\n')}
                    onChange={(event) => updateDraft(plugin.id, {
                      ...draft,
                      network: event.target.value.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0),
                    })}
                  />
                </label>
                <div className="flex flex-wrap gap-3 mt-2">
                  {(['shell', 'keyboard', 'storage', 'notify'] as const).map((key) => (
                    <label className="flex items-center gap-1 text-xs" key={key}>
                      <input
                        type="checkbox"
                        checked={draft[key] === true}
                        onChange={(event) => updateDraft(plugin.id, { ...draft, [key]: event.target.checked })}
                      />
                      {key}
                    </label>
                  ))}
                </div>
                <button
                  className="btn mt-3"
                  onClick={() => {
                    void api.grantPlugin(plugin.id, draft).then(() => refresh()).catch((cause: Error) => setStatus(cause.message))
                  }}
                >
                  Grant Permissions
                </button>
              </div>

              <div>
                <h4 className="text-sm font-semibold mb-2">Settings</h4>
                {(manifest?.settings ?? []).length === 0 && <p className="text-xs muted">No settings declared.</p>}
                {(manifest?.settings ?? []).map((setting) => (
                  <label className="block text-xs muted mb-2" key={setting.key}>
                    {setting.label}
                    {setting.type === 'boolean' ? (
                      <input
                        type="checkbox"
                        className="ml-2"
                        checked={plugin.settings[setting.key] === true}
                        onChange={(event) => {
                          const next = { ...plugin.settings, [setting.key]: event.target.checked }
                          void api.setPluginSettings(plugin.id, next).then(() => refresh())
                        }}
                      />
                    ) : setting.type === 'select' ? (
                      <select
                        className="field mt-1"
                        value={String(plugin.settings[setting.key] ?? setting.default ?? '')}
                        onChange={(event) => {
                          const next = { ...plugin.settings, [setting.key]: event.target.value }
                          void api.setPluginSettings(plugin.id, next).then(() => refresh())
                        }}
                      >
                        {(setting.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                      </select>
                    ) : (
                      <input
                        className="field mt-1"
                        type={setting.type === 'number' ? 'number' : 'text'}
                        value={String(plugin.settings[setting.key] ?? setting.default ?? '')}
                        onChange={(event) => {
                          const value = setting.type === 'number'
                            ? Number(event.target.value)
                            : event.target.value
                          const next = { ...plugin.settings, [setting.key]: value }
                          void api.setPluginSettings(plugin.id, next).then(() => refresh())
                        }}
                      />
                    )}
                  </label>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 mt-4">
              <button className="btn btn--ghost" onClick={() => {
                void api.getPluginLogs(plugin.id).then((result) => setLogs((current) => ({ ...current, [plugin.id]: result.lines })))
              }}>Logs</button>
              <button className="btn btn--ghost" onClick={() => {
                void api.restartPlugin(plugin.id).then(() => refresh())
              }}>Restart</button>
              <button className="btn btn--ghost" onClick={() => {
                void api.stopPlugin(plugin.id)
              }}>Stop</button>
              <button className="btn btn--danger" onClick={() => {
                void api.removePlugin(plugin.id).then(() => refresh())
              }}>Remove</button>
            </div>

            {(logs[plugin.id] ?? []).length > 0 && (
              <pre className="text-xs bg-black/40 p-3 rounded mt-3 overflow-auto max-h-48 select-all">
                {(logs[plugin.id] ?? []).join('\n')}
              </pre>
            )}
          </section>
        )
      })}
    </div>
  )
}
