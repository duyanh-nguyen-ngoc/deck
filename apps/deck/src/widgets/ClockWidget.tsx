import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'

import type { WidgetItem } from '@deck/shared'
import type { WidgetProps } from './types.ts'

function formatTime(now: Date, hour12: boolean, timeZone?: string, withSeconds = false): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
      second: withSeconds ? '2-digit' : undefined,
      hour12,
      timeZone,
    }).format(now)
  } catch {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hour12 }).format(now)
  }
}

function AnalogClock({ now }: { now: Date }) {
  const hours = (now.getHours() % 12) + now.getMinutes() / 60
  const minutes = now.getMinutes() + now.getSeconds() / 60
  const seconds = now.getSeconds()

  return (
    <svg class="clock__analog" viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-width="2" opacity="0.35" />
      <line x1="50" y1="50" x2={50 + Math.sin(hours * Math.PI / 6) * 26} y2={50 - Math.cos(hours * Math.PI / 6) * 26} stroke="currentColor" stroke-width="5" stroke-linecap="round" />
      <line x1="50" y1="50" x2={50 + Math.sin(minutes * Math.PI / 30) * 36} y2={50 - Math.cos(minutes * Math.PI / 30) * 36} stroke="currentColor" stroke-width="3" stroke-linecap="round" />
      <line x1="50" y1="50" x2={50 + Math.sin(seconds * Math.PI / 30) * 39} y2={50 - Math.cos(seconds * Math.PI / 30) * 39} stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round" />
      <circle cx="50" cy="50" r="3" fill="var(--accent)" />
    </svg>
  )
}

export function ClockWidget({ item }: WidgetProps): ComponentChildren {
  const [now, setNow] = useState(new Date())

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const options = (item as WidgetItem).clock
  const style = options?.style ?? 'digital'
  const hour12 = options?.hour12 ?? false
  const seconds = options?.seconds ?? false
  const showDate = options?.showDate ?? false
  const timeZone = options?.timeZone
  const time = formatTime(now, hour12, timeZone, seconds)
  const date = new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone,
  }).format(now)

  if (style === 'analog') {
    return (
      <div class="clock clock--analog">
        <AnalogClock now={now} />
        {showDate && <span class="clock__date">{date}</span>}
      </div>
    )
  }

  if (style === 'world') {
    const zones = (options?.zones ?? []).slice(0, 3)
    return (
      <div class="clock clock--world">
        <span class="clock__time">{time}</span>
        <span class="clock__zone">{options?.label ?? 'Local'}</span>
        {zones.map((zone) => (
          <span class="clock__zone" key={zone}>
            {zone.split('/').pop()}: {formatTime(now, hour12, zone)}
          </span>
        ))}
      </div>
    )
  }

  if (style === 'flip') {
    return (
      <div class="clock clock--flip">
        <div class="clock__flip-cards">
          {time.split('').map((character, index) => (
            <span class={`clock__flip-card${character === ':' ? ' is-separator' : ''}`} key={`${index}-${character}`}>
              {character}
            </span>
          ))}
        </div>
        {showDate && <span class="clock__date">{date}</span>}
      </div>
    )
  }

  return (
    <div class={`clock ${style === 'minimal' ? 'clock--minimal' : 'clock--digital'}`}>
      <span class="clock__time">{time}</span>
      {showDate && style !== 'minimal' && <span class="clock__date">{date}</span>}
    </div>
  )
}
