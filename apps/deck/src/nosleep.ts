import { SILENT_VIDEO_DATA_URL } from './silent-video.ts'

type WakeLockLike = { release(): Promise<void> }
type WakeLockNavigator = Navigator & {
  wakeLock?: { request(type: 'screen'): Promise<WakeLockLike> }
}

export type NoSleep = {
  /** Arm the keep-awake listeners (no playback until the first user gesture). */
  start(): void
  /** Stop playback and release the wake lock. */
  stop(): void
  /** Alias used on unmount. */
  dispose(): void
  readonly active: boolean
}

/**
 * Keeps an old phone awake on a plain-HTTP LAN page.
 *
 * A tiny muted looping video is the primary path because Wake Lock is only
 * available in secure contexts. Wake Lock is used only when both
 * `window.isSecureContext` and `navigator.wakeLock` exist.
 */
export function createNoSleep(): NoSleep {
  let video: HTMLVideoElement | null = null
  let wakeLock: WakeLockLike | null = null
  let armed = false

  function startVideo(): void {
    if (video !== null || typeof document === 'undefined') return

    const element = document.createElement('video')
    element.src = SILENT_VIDEO_DATA_URL
    element.loop = true
    element.muted = true
    element.setAttribute('playsinline', '')
    element.setAttribute('webkit-playsinline', '')
    element.style.position = 'fixed'
    element.style.width = '1px'
    element.style.height = '1px'
    element.style.opacity = '0'
    element.style.pointerEvents = 'none'
    document.body.appendChild(element)
    video = element
    void element.play().catch(() => undefined)
  }

  async function requestWakeLock(): Promise<void> {
    if (typeof window === 'undefined' || !window.isSecureContext) return
    const nav = navigator as WakeLockNavigator
    if (nav.wakeLock === undefined) return

    try {
      wakeLock = await nav.wakeLock.request('screen')
    } catch {
      wakeLock = null
    }
  }

  function reacquire(): void {
    if (document.visibilityState !== 'visible' || !armed) return
    void requestWakeLock()
    if (video !== null) void video.play().catch(() => undefined)
  }

  function onFirstGesture(): void {
    if (!armed) return
    startVideo()
    void requestWakeLock()
    window.removeEventListener('touchend', onFirstGesture)
    window.removeEventListener('click', onFirstGesture)
  }

  return {
    start() {
      armed = true
      window.addEventListener('touchend', onFirstGesture, { passive: true })
      window.addEventListener('click', onFirstGesture)
      document.addEventListener('visibilitychange', reacquire)
    },

    stop() {
      armed = false
      window.removeEventListener('touchend', onFirstGesture)
      window.removeEventListener('click', onFirstGesture)
      document.removeEventListener('visibilitychange', reacquire)

      if (video !== null) {
        video.pause()
        video.removeAttribute('src')
        video.load()
        video.remove()
        video = null
      }
      if (wakeLock !== null) {
        void wakeLock.release().catch(() => undefined)
        wakeLock = null
      }
    },

    dispose() {
      this.stop()
    },

    get active(): boolean {
      return armed
    },
  }
}
