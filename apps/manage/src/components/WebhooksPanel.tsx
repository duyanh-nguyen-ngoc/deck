import type { JSX } from 'react'
import { useCallback, useEffect, useState } from 'react'

import { api } from '../api.ts'
import type { CreatedWebhook, WebhookSummary } from '../api.ts'

export function WebhooksPanel(): JSX.Element {
  const [webhooks, setWebhooks] = useState<WebhookSummary[]>([])
  const [key, setKey] = useState('')
  const [label, setLabel] = useState('')
  const [created, setCreated] = useState<CreatedWebhook | null>(null)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    try {
      setWebhooks(await api.getWebhooks())
    } catch (cause) {
      setError((cause as Error).message)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const example = created !== null
    ? `curl -X POST http://localhost:7420/api/push/${created.key} \\\n  -H "Authorization: Bearer ${created.secret}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"value":"42","sub":"celsius"}'`
    : ''

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="card">
        <h2 className="text-lg font-semibold mb-3">Webhook keys</h2>
        <div className="flex flex-col gap-2 max-w-sm">
          <input className="field" placeholder="key (e.g. doorbell)" value={key} onChange={(event) => setKey(event.target.value)} />
          <input className="field" placeholder="label" value={label} onChange={(event) => setLabel(event.target.value)} />
          <button
            className="btn self-start"
            onClick={() => {
              void api.createWebhook(key.trim(), label.trim() || key.trim())
                .then((result) => {
                  setCreated(result)
                  setKey('')
                  setLabel('')
                  setError('')
                  void refresh()
                })
                .catch((cause: Error) => setError(cause.message))
            }}
          >
            Create key
          </button>
        </div>
        {error.length > 0 && <p className="text-red-400 text-xs mt-2">{error}</p>}

        <ul className="mt-4 space-y-2">
          {webhooks.map((webhook) => (
            <li key={webhook.key} className="flex items-center justify-between gap-3 border-b border-white/10 pb-2">
              <div>
                <div className="text-sm font-medium">{webhook.label}</div>
                <div className="text-xs muted">{webhook.key} Â· {new Date(webhook.createdAt).toLocaleDateString()}</div>
              </div>
              <button
                className="btn btn--danger"
                onClick={() => {
                  void api.deleteWebhook(webhook.key).then(() => refresh()).catch((cause: Error) => setError(cause.message))
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2 className="text-lg font-semibold mb-3">New secret (shown once)</h2>
        {created === null ? (
          <p className="text-sm muted">Create a key to generate a bearer secret.</p>
        ) : (
          <>
            <p className="text-xs muted mb-2">Copy this now â€” it is stored only as a SHA-256 hash.</p>
            <code className="block text-xs bg-black/40 p-2 rounded break-all select-all">{created.secret}</code>
            <h3 className="text-sm font-semibold mt-4 mb-2">Push a value</h3>
            <pre className="text-xs bg-black/40 p-3 rounded overflow-auto select-all">{example}</pre>
            <h3 className="text-sm font-semibold mt-4 mb-2">Send a notification</h3>
            <pre className="text-xs bg-black/40 p-3 rounded overflow-auto select-all">
{`curl -X POST http://localhost:7420/api/notify \\\n  -H "Authorization: Bearer ${created.secret}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"title":"Doorbell","body":"Someone is at the door"}'`}
            </pre>
          </>
        )}
      </section>
    </div>
  )
}

