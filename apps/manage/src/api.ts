import type { Layout } from '@deck/shared'

export type Hello = {
  version: string
  port: number
  lanUrls: { base: string; pairingUrl: string }
  pin: string
}

export type DeviceSummary = {
  id: string
  name: string
  createdAt: string
  expiresAt: string
  lastSeenAt?: string
}

export type AppInfo = {
  id: string
  name: string
  target: string
}

export type WebhookSummary = {
  key: string
  label: string
  createdAt: string
}

export type PluginPermissions = {
  network: string[]
  shell?: boolean
  keyboard?: boolean
  storage?: boolean
  notify?: boolean
}

export type PluginSettingDef = {
  key: string
  type: 'string' | 'number' | 'boolean' | 'select' | 'secret'
  label: string
  default?: string | number | boolean
  options?: string[]
}

export type PluginWidgetDef = {
  id: string
  name: string
  render: string
}

export type PluginActionDef = { id: string; name: string }

export type PluginSummary = {
  id: string
  name: string
  version: string
  author?: string
  description?: string
  main: string | null
  enabled: boolean
  granted: PluginPermissions | null
  settings: Record<string, string | number | boolean>
  source: { kind: string; detail: string }
  manifest: {
    id?: string
    name?: string
    version?: string
    permissions: PluginPermissions
    settings: PluginSettingDef[]
    widgets: PluginWidgetDef[]
    actions: PluginActionDef[]
  }
}

export type CreatedWebhook = WebhookSummary & { secret: string }

async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  if (method !== 'GET') {
    headers['x-deck'] = '1'
    headers['content-type'] = 'application/json'
  }

  const response = await fetch(path, {
    method,
    headers,
    credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new Error(`${method} ${path} → ${response.status}${text.length > 0 ? `: ${text}` : ''}`)
  }

  return (await response.json()) as T
}

export const api = {
  getHello: () => request<Hello>('/api/hello'),
  getLayout: () => request<Layout>('/api/layout'),
  saveLayout: (layout: Layout) => request<Layout>('/api/layout', 'PUT', layout),
  undoLayout: () => request<{ layout: Layout; remainingUndoCount: number }>('/api/layout/undo', 'POST'),
  getDevices: () => request<DeviceSummary[]>('/api/devices'),
  revokeDevice: (id: string) => request<{ removed: boolean }>(`/api/devices/${encodeURIComponent(id)}`, 'DELETE'),
  rotatePin: () => request<{ pin: string }>('/api/pair/pin', 'POST'),
  getApps: () => request<AppInfo[]>('/api/apps'),
  getAppIcon: async (id: string): Promise<string | null> => {
    const result = await request<{ icon: string }>(`/api/apps/icon?id=${encodeURIComponent(id)}`)
    return result.icon ?? null
  },
  getWebhooks: () => request<WebhookSummary[]>('/api/webhooks'),
  createWebhook: (key: string, label: string) =>
    request<CreatedWebhook>('/api/webhooks', 'POST', { key, label }),
  deleteWebhook: (key: string) => request<{ removed: boolean }>(`/api/webhooks/${encodeURIComponent(key)}`, 'DELETE'),
  geocode: (query: string) =>
    request<Array<{ name: string; latitude: number; longitude: number; country?: string }>>(
      `/api/weather/geocode?q=${encodeURIComponent(query)}`,
    ),
  getPlugins: async () =>
    (await request<PluginSummary[]>('/api/plugins')).map((plugin) => ({
      ...plugin,
      name: plugin.name ?? plugin.manifest?.name ?? plugin.id,
      version: plugin.version ?? plugin.manifest?.version ?? '0.0.0',
    })),
  installPlugin: (source: string) => request<PluginSummary>('/api/plugins', 'POST', { source }),
  removePlugin: (id: string) => request<{ removed: boolean }>(`/api/plugins/${encodeURIComponent(id)}`, 'DELETE'),
  grantPlugin: (id: string, permissions: PluginPermissions) =>
    request<PluginSummary>(`/api/plugins/${encodeURIComponent(id)}/grant`, 'POST', { permissions }),
  setPluginEnabled: (id: string, enabled: boolean) =>
    request<PluginSummary>(`/api/plugins/${encodeURIComponent(id)}/enabled`, 'POST', { enabled }),
  setPluginSettings: (id: string, settings: Record<string, string | number | boolean>) =>
    request<PluginSummary>(`/api/plugins/${encodeURIComponent(id)}/settings`, 'PUT', settings),
  getPluginLogs: (id: string) =>
    request<{ lines: string[] }>(`/api/plugins/${encodeURIComponent(id)}/logs`),
  restartPlugin: (id: string) =>
    request<{ restarted: boolean }>(`/api/plugins/${encodeURIComponent(id)}/restart`, 'POST'),
  stopPlugin: (id: string) =>
    request<{ stopped: boolean }>(`/api/plugins/${encodeURIComponent(id)}/stop`, 'POST'),
}
