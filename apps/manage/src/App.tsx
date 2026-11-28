import type { JSX } from 'react'
import { useCallback, useEffect, useState } from 'react'
import type { Item, Layout } from '@deck/shared'

import { api } from './api.ts'
import type { Hello, PluginSummary } from './api.ts'
import { GridEditor } from './components/GridEditor.tsx'
import { PairingModal } from './components/PairingModal.tsx'
import { PluginsPanel } from './components/PluginsPanel.tsx'
import { ThemeEditor } from './components/ThemeEditor.tsx'
import { TileInspector } from './components/TileInspector.tsx'
import { WebhooksPanel } from './components/WebhooksPanel.tsx'

type Tab = 'layout' | 'theme' | 'devices' | 'webhooks' | 'plugins'

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'layout', label: 'Layout Editor' },
  { id: 'theme', label: 'Theme' },
  { id: 'devices', label: 'Devices & Pairing' },
  { id: 'webhooks', label: 'Webhooks' },
  { id: 'plugins', label: 'Plugins' },
]

export function App(): JSX.Element {
  const [tab, setTab] = useState<Tab>('layout')
  const [hello, setHello] = useState<Hello | null>(null)
  const [layout, setLayout] = useState<Layout | null>(null)
  const [dirty, setDirty] = useState(false)
  const [status, setStatus] = useState('')
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [plugins, setPlugins] = useState<PluginSummary[]>([])

  const refreshPlugins = useCallback(async () => {
    try {
      setPlugins(await api.getPlugins())
    } catch {
      // The agent may not be reachable while the UI is starting.
    }
  }, [])

  useEffect(() => {
    void api.getHello().then(setHello).catch((cause: Error) => setStatus(cause.message))
    void api.getLayout().then(setLayout).catch((cause: Error) => setStatus(cause.message))
    void refreshPlugins()
  }, [refreshPlugins])

  function changeLayout(next: Layout): void {
    setLayout(next)
    setDirty(true)
  }

  function changeItem(next: Item): void {
    if (layout === null) return
    changeLayout({
      ...layout,
      pages: layout.pages.map((page) => ({
        ...page,
        items: page.items.map((item) => (item.id === next.id ? next : item)),
      })),
    })
  }

  async function save(): Promise<void> {
    if (layout === null) return
    try {
      const saved = await api.saveLayout(layout)
      setLayout(saved)
      setDirty(false)
      setStatus('Saved and pushed to connected phones.')
    } catch (cause) {
      setStatus((cause as Error).message)
    }
  }

  async function undo(): Promise<void> {
    try {
      const result = await api.undoLayout()
      setLayout(result.layout)
      setDirty(false)
      setStatus(`Restored previous layout (${result.remainingUndoCount} undo steps left).`)
    } catch (cause) {
      setStatus((cause as Error).message)
    }
  }

  return (
    <div className="flex min-h-screen bg-[#0b0f14] text-[#e8eef7]">
      <aside className="w-60 shrink-0 border-r border-white/10 p-4 flex flex-col gap-1">
        <div className="text-2xl font-bold text-blue-400 mb-6">Deck</div>
        {TABS.map((entry) => (
          <button
            key={entry.id}
            className={`text-left rounded-lg px-3 py-2 text-sm ${tab === entry.id ? 'bg-white/10 font-semibold' : 'hover:bg-white/5'}`}
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
          </button>
        ))}
        <div className="mt-auto text-xs muted">Agent {hello?.version ?? 'â€¦'}</div>
      </aside>

      <main className="flex-1 min-w-0 flex flex-col">
        <header className="flex items-center gap-3 border-b border-white/10 px-6 py-3">
          <div className="text-sm font-semibold">{TABS.find((entry) => entry.id === tab)?.label}</div>
          {dirty && <span className="text-xs text-amber-400">Unsaved changes</span>}
          <div className="ml-auto flex items-center gap-2">
            <button className="btn btn--ghost" onClick={() => void undo()}>Undo</button>
            <button className="btn" disabled={!dirty || layout === null} onClick={() => void save()}>Save</button>
          </div>
        </header>

        <div className="flex-1 overflow-auto p-6">
          {status.length > 0 && <p className="text-xs muted mb-4">{status}</p>}
          {layout === null && <p className="text-sm muted">Loading layoutâ€¦</p>}
          {layout !== null && tab === 'layout' && (
            <div className="flex gap-4 items-start">
              <div className="flex-1 min-w-0">
                <GridEditor layout={layout} onChange={changeLayout} selectedItemId={selectedItemId} onSelect={setSelectedItemId} />
              </div>
              <TileInspector
                item={layout.pages.flatMap((page) => page.items).find((item) => item.id === selectedItemId) ?? null}
                onChange={changeItem}
                pluginActions={plugins.flatMap((plugin) =>
                  (plugin.manifest?.actions ?? []).map((action) => ({
                    pluginId: plugin.id,
                    actionId: action.id,
                    label: `${plugin.name}: ${action.name}`,
                  })),
                )}
              />
            </div>
          )}
          {layout !== null && tab === 'theme' && <ThemeEditor layout={layout} onChange={changeLayout} />}
          {tab === 'devices' && (
            <PairingModal
              hello={hello}
              onPinChanged={(pin) => setHello((current) => (current === null ? current : { ...current, pin }))}
            />
          )}
          {tab === 'webhooks' && <WebhooksPanel />}
          {tab === 'plugins' && <PluginsPanel onPluginsChanged={() => void refreshPlugins()} />}
        </div>
      </main>
    </div>
  )
}

