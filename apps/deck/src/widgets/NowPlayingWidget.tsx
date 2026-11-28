import type { ComponentChildren, CSSProperties } from 'preact'
import { useState } from 'preact/hooks'

import type { WidgetProps } from './types.ts'

export function NowPlayingWidget({ state, onControl }: WidgetProps): ComponentChildren {
  const media = state.media
  const [volume, setVolume] = useState(50)

  if (media === null) {
    return (
      <div class="nowplaying nowplaying--idle">
        <span class="nowplaying__idle-icon">♪</span>
        <span>Nothing playing</span>
      </div>
    )
  }

  const artworkStyle: CSSProperties | undefined =
    media.artwork === undefined || media.artwork === null
      ? undefined
      : ({ '--artwork': `url("${media.artwork}")` } as unknown as CSSProperties)

  function changeVolume(next: number): void {
    const clamped = Math.max(0, Math.min(100, next))
    setVolume(clamped)
    onControl('volume', clamped)
  }

  return (
    <div class="nowplaying" style={artworkStyle}>
      <div class="nowplaying__art" />
      <div class="nowplaying__info">
        <span class="nowplaying__title">{media.title || 'Unknown track'}</span>
        <span class="nowplaying__artist">{media.artist || media.app || ''}</span>
      </div>
      <div class="nowplaying__controls">
        <button onClick={() => onControl('previous')} aria-label="Previous">⏮</button>
        <button onClick={() => onControl('playpause')} aria-label="Play or pause">
          {media.playing ? '⏸' : '▶'}
        </button>
        <button onClick={() => onControl('next')} aria-label="Next">⏭</button>
      </div>
      <div class="nowplaying__volume">
        <button onClick={() => changeVolume(volume - 10)} aria-label="Volume down">−</button>
        <input
          type="range"
          min="0"
          max="100"
          value={volume}
          onInput={(event) => changeVolume(Number((event.target as HTMLInputElement).value))}
        />
        <button onClick={() => changeVolume(volume + 10)} aria-label="Volume up">+</button>
      </div>
    </div>
  )
}
