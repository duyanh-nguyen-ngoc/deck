import type { ComponentChildren, CSSProperties } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import type { Page } from '@deck/shared'
import type { DeckClient, DeckState } from './client.ts'
import type { NoSleep } from './nosleep.ts'
import { Tile } from './Tile.tsx'

export type DeckProps = {
  client: DeckClient
  noSleep: NoSleep
}

type PairResult = { ok: boolean; retryAfter?: number; error?: string }

function PairingForm({
  onPair,
  message,
}: {
  onPair(pin: string, name: string): Promise<PairResult>
  message: string
}) {
  const [pin, setPin] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState(message)

  async function submit(event: Event): Promise<void> {
    event.preventDefault()
    if (!/^\d{6}$/.test(pin)) {
      setError('Enter the 6-digit PIN shown in the agent terminal.')
      return
    }
    const result = await onPair(pin, name.length > 0 ? name : 'Phone')
    if (!result.ok) {
      setError(
        result.retryAfter !== undefined
          ? `Too many attempts. Try again in ${result.retryAfter}s.`
          : 'That PIN was not accepted. Check the terminal and try again.',
      )
    }
  }

  return (
    <form class="pairing" onSubmit={submit}>
      <div class="pairing__card">
        <div class="pairing__logo">Deck</div>
        <p class="pairing__hint">Enter the PIN from your PC to connect this device.</p>
        <input
          class="pairing__input"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          placeholder="000000"
          value={pin}
          onInput={(event) => setPin((event.target as HTMLInputElement).value.replace(/\D/g, ''))}
        />
        <input
          class="pairing__input pairing__input--name"
          type="text"
          placeholder="Device name (optional)"
          value={name}
          onInput={(event) => setName((event.target as HTMLInputElement).value)}
        />
        {error.length > 0 && <p class="pairing__error">{error}</p>}
        <button class="pairing__button" type="submit">Connect</button>
      </div>
    </form>
  )
}

export function Deck({ client, noSleep }: DeckProps): ComponentChildren {
  const [state, setState] = useState<DeckState>(client.getState())
  const [pageIndex, setPageIndex] = useState(0)
  const [pairError, setPairError] = useState('')
  const [awake, setAwake] = useState(true)
  const [processSort, setProcessSort] = useState<'cpu' | 'memory' | null>(null)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const autoPaired = useRef(false)

  useEffect(() => client.subscribe(setState), [client])

  useEffect(() => {
    noSleep.start()
    return () => noSleep.stop()
  }, [noSleep])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const qrPin = params.get('pin')
    if (qrPin === null || autoPaired.current) return

    autoPaired.current = true
    window.history.replaceState(null, '', window.location.pathname)
    void client.pair(qrPin, 'QR Phone').then((result) => {
      if (!result.ok) {
        setPairError(result.retryAfter !== undefined ? `Try again in ${result.retryAfter}s.` : 'Pairing failed.')
      }
    })
  }, [client])

  useEffect(() => {
    const theme = state.layout?.theme
    if (theme === undefined) return
    const root = document.documentElement
    root.style.setProperty('--accent', theme.accent)
    root.style.setProperty('--background', theme.background)
    root.style.setProperty('--tile-bg', theme.tile)
    root.style.setProperty('--text', theme.text)
    root.style.setProperty('--muted', theme.muted)
    root.style.setProperty('--radius', `${theme.radius}px`)
    root.style.setProperty('--gap', `${theme.gap}px`)
    root.dataset.mode = theme.mode
    root.dataset.tileStyle = theme.tileStyle
  }, [state.layout?.theme])

  const pages: Page[] = state.layout?.pages ?? []
  const page = pages[Math.min(pageIndex, Math.max(0, pages.length - 1))]

  if (state.status === 'unpaired' || (state.status !== 'connected' && pages.length === 0)) {
    if (state.status !== 'unpaired' && pairError.length === 0) {
      return <div class="boot">Connecting to Deck…</div>
    }
    return <PairingForm onPair={client.pair} message={pairError} />
  }

  function navigate(target: string): void {
    const index = pages.findIndex((candidate) => candidate.id === target)
    if (index >= 0) setPageIndex(index)
  }

  function onTouchStart(event: TouchEvent): void {
    const touch = event.touches[0]
    touchStart.current = touch === undefined ? null : { x: touch.clientX, y: touch.clientY }
  }

  function onTouchEnd(event: TouchEvent): void {
    const start = touchStart.current
    touchStart.current = null
    const touch = event.changedTouches[0]
    if (start === null || touch === undefined || pages.length < 2) return

    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return

    setPageIndex((current) =>
      dx < 0 ? Math.min(current + 1, pages.length - 1) : Math.max(current - 1, 0),
    )
  }

  const latestNotification = state.notifications[0]

  return (
    <div class="deck">
      <header class="statusbar">
        <span class={`statusbar__dot statusbar__dot--${state.status}`} />
        <span class="statusbar__page">{page?.name ?? 'Deck'}</span>
        <div class="statusbar__dots">
          {pages.map((candidate, index) => (
            <button
              class={`statusbar__dot-button${index === pageIndex ? ' is-active' : ''}`}
              onClick={() => setPageIndex(index)}
              aria-label={`Page ${index + 1}`}
            />
          ))}
        </div>
        <button
          class={`statusbar__awake${awake ? ' is-active' : ''}`}
          onClick={() => {
            const next = !awake
            setAwake(next)
            if (next) noSleep.start()
            else noSleep.stop()
          }}
        >
          {awake ? '☀' : '☾'}
        </button>
      </header>

      <main
        class="grid"
        style={page === undefined ? undefined : ({ '--cols': page.cols, '--rows': page.rows } as unknown as CSSProperties)}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {page?.items.map((item) => (
          <Tile
            key={item.id}
            item={item}
            pageId={page.id}
            state={state}
            client={client}
            onNavigate={navigate}
            onProcesses={(sort) => {
              client.requestProcesses(sort)
              setProcessSort(sort)
            }}
          />
        ))}
      </main>

      {latestNotification !== undefined && (
        <div class={`toast toast--${latestNotification.level ?? 'info'}`}>
          <strong>{latestNotification.title}</strong>
          {latestNotification.body !== undefined && <span>{latestNotification.body}</span>}
        </div>
      )}

      {processSort !== null && (
        <div class="sheet" onClick={() => setProcessSort(null)}>
          <div class="sheet__panel" onClick={(event) => event.stopPropagation()}>
            <div class="sheet__header">
              <strong>Top processes ({processSort})</strong>
              <button onClick={() => setProcessSort(null)}>Close</button>
            </div>
            <ul class="sheet__list">
              {state.processes.map((process) => (
                <li key={process.pid}>
                  <span>{process.name}</span>
                  <span>{process.cpu.toFixed(0)} ms · {process.memory.toFixed(0)} MB</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}
