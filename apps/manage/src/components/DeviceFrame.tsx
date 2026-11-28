import { useState } from 'react'
import type { JSX, ReactNode } from 'react'

export type Orientation = 'portrait' | 'landscape'

type Preset = {
  id: string
  name: string
  width: number
  height: number
}

const PRESETS: Preset[] = [
  { id: 'se', name: 'iPhone SE (320×568)', width: 320, height: 568 },
  { id: '15', name: 'iPhone 15 (393×852)', width: 393, height: 852 },
  { id: 'promax', name: 'iPhone Pro Max (430×932)', width: 430, height: 932 },
  { id: 'android', name: 'Android Compact (360×800)', width: 360, height: 800 },
  { id: 'ipad', name: 'iPad Mini (744×1133)', width: 744, height: 1133 },
  { id: 'custom', name: 'Custom', width: 0, height: 0 },
]

export type DeviceFrameProps = {
  width: number
  height: number
  orientation: Orientation
  cols: number
  rows: number
  onSizeChange(width: number, height: number): void
  onOrientationChange(orientation: Orientation): void
  children: ReactNode
}

export function DeviceFrame({
  width,
  height,
  orientation,
  cols,
  rows,
  onSizeChange,
  onOrientationChange,
  children,
}: DeviceFrameProps): JSX.Element {
  const [presetId, setPresetId] = useState('se')
  const effectiveWidth = orientation === 'landscape' ? height : width
  const effectiveHeight = orientation === 'landscape' ? width : height
  const cellWidth = effectiveWidth / Math.max(1, cols)
  const cellHeight = effectiveHeight / Math.max(1, rows)
  const smallTargets = Math.min(cellWidth, cellHeight) < 44

  function applyPreset(id: string): void {
    setPresetId(id)
    const preset = PRESETS.find((entry) => entry.id === id)
    if (preset !== undefined && preset.width > 0) onSizeChange(preset.width, preset.height)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <select
          className="field max-w-xs"
          value={presetId}
          onChange={(event) => applyPreset(event.target.value)}
        >
          {PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>{preset.name}</option>
          ))}
        </select>
        <div className="flex rounded-lg overflow-hidden border border-white/10">
          {(['portrait', 'landscape'] as Orientation[]).map((value) => (
            <button
              key={value}
              className={`px-3 py-1.5 text-xs ${orientation === value ? 'bg-blue-500 text-slate-950' : 'bg-white/5'}`}
              onClick={() => onOrientationChange(value)}
            >
              {value === 'portrait' ? 'Portrait' : 'Landscape'}
            </button>
          ))}
        </div>
        <label className="text-xs muted">
          W{' '}
          <input
            className="field w-20 inline-block"
            type="number"
            min={240}
            max={1200}
            value={width}
            onChange={(event) => {
              setPresetId('custom')
              onSizeChange(Number(event.target.value), height)
            }}
          />
        </label>
        <label className="text-xs muted">
          H{' '}
          <input
            className="field w-20 inline-block"
            type="number"
            min={320}
            max={1600}
            value={height}
            onChange={(event) => {
              setPresetId('custom')
              onSizeChange(width, Number(event.target.value))
            }}
          />
        </label>
        <span className="text-xs muted">{effectiveWidth}×{effectiveHeight} · cell {cellWidth.toFixed(0)}×{cellHeight.toFixed(0)}</span>
      </div>

      {smallTargets && (
        <p className="text-xs text-amber-400">
          Tap targets are {cellWidth.toFixed(0)}×{cellHeight.toFixed(0)} px — below the 44×44 px guideline. Reduce cols/rows or use a larger frame.
        </p>
      )}

      <div className="overflow-auto border border-white/10 rounded-xl bg-black/30 p-3">
        <div
          className="relative shrink-0 rounded-xl overflow-hidden"
          style={{ width: effectiveWidth, height: effectiveHeight }}
        >
          {children}
        </div>
      </div>
    </div>
  )
}
