import type { JSX } from 'react'
import { useCallback, useEffect, useState } from 'react'
import qrcode from 'qrcode-generator'

import { api } from '../api.ts'
import type { DeviceSummary, Hello } from '../api.ts'

type QrFactory = (typeNumber: number, errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H') => {
  addData(text: string): void
  make(): void
  createDataURL(cellSize: number): string
}

const makeQr = qrcode as unknown as QrFactory

export type PairingModalProps = {
  hello: Hello | null
  onPinChanged(pin: string): void
}

export function PairingModal({ hello, onPinChanged }: PairingModalProps): JSX.Element {
  const [devices, setDevices] = useState<DeviceSummary[]>([])
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    try {
      setDevices(await api.getDevices())
    } catch (cause) {
      setError((cause as Error).message)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const base = hello?.lanUrls.base ?? `http://localhost:${hello?.port ?? 7420}`
  const pin = hello?.pin ?? '------'
  const pairingUrl = `${base}/?pin=${pin}`

  let qrUrl = ''
  try {
    const qr = makeQr(0, 'M')
    qr.addData(pairingUrl)
    qr.make()
    qrUrl = qr.createDataURL(4)
  } catch {
    qrUrl = ''
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="card">
        <h2 className="text-lg font-semibold mb-3">Pair a phone</h2>
        <p className="text-sm muted mb-3">
          Scan this QR code with the phone on the same Wi-Fi, or open the URL below and enter the PIN.
        </p>
        <div className="flex items-start gap-4">
          {qrUrl.length > 0 && <img src={qrUrl} alt="Pairing QR code" className="w-32 h-32 bg-white p-2 rounded" />}
          <div>
            <div className="text-xs muted uppercase tracking-wide">PIN</div>
            <div className="text-4xl font-bold tracking-[0.2em] text-blue-400">{pin}</div>
            <a className="text-xs text-blue-400 break-all" href={pairingUrl}>{pairingUrl}</a>
          </div>
        </div>
        <button
          className="btn mt-4"
          onClick={() => {
            void api.rotatePin().then((result) => {
              onPinChanged(result.pin)
              setError('')
            }).catch((cause: Error) => setError(cause.message))
          }}
        >
          New PIN
        </button>
        {error.length > 0 && <p className="text-red-400 text-xs mt-2">{error}</p>}
      </section>

      <section className="card">
        <h2 className="text-lg font-semibold mb-3">Paired devices</h2>
        {devices.length === 0 && <p className="text-sm muted">No paired devices yet.</p>}
        <ul className="space-y-2">
          {devices.map((device) => (
            <li key={device.id} className="flex items-center justify-between gap-3 border-b border-white/10 pb-2">
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{device.name}</div>
                <div className="text-xs muted">
                  Paired {new Date(device.createdAt).toLocaleString()} Â· expires {new Date(device.expiresAt).toLocaleDateString()}
                </div>
              </div>
              <button
                className="btn btn--danger"
                onClick={() => {
                  void api.revokeDevice(device.id).then(() => refresh()).catch((cause: Error) => setError(cause.message))
                }}
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}


