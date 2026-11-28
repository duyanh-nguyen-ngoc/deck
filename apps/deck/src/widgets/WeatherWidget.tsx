import type { ComponentChildren } from 'preact'

import type { WidgetItem, WeatherData } from '@deck/shared'
import type { WidgetProps } from './types.ts'

const ICONS = ['☀️', '🌤️', '⛅', '☁️', '🌫️', '🌦️', '🌧️', '❄️', '⛈️']

function iconFor(code: number): string {
  if (code === 0) return ICONS[0] ?? '☀️'
  if (code <= 3) return ICONS[Math.min(3, code + 1)] ?? '☁️'
  if (code <= 48) return ICONS[4] ?? '🌫️'
  if (code <= 67) return ICONS[6] ?? '🌧️'
  if (code <= 77) return ICONS[7] ?? '❄️'
  return ICONS[8] ?? '⛈️'
}

export function WeatherWidget({ item, state }: WidgetProps): ComponentChildren {
  const itemWithWeather = item as WidgetItem
  const all = Object.values(state.weather)
  const weather: WeatherData | undefined =
    (itemWithWeather.pushKey !== undefined ? state.weather[itemWithWeather.pushKey] : undefined) ??
    all.find((entry) => entry.locationName === itemWithWeather.weather?.locationName) ??
    all[0]

  if (weather === undefined) {
    return <div class="weather weather--idle">Waiting for weather…</div>
  }

  const unit = weather.unit === 'f' ? '°F' : '°C'

  return (
    <div class="weather">
      <span class="weather__icon">{iconFor(weather.current.code)}</span>
      <span class="weather__temp">{weather.current.temp}{unit}</span>
      <span class="weather__location">{weather.locationName}</span>
      {item.w >= 2 && weather.daily.length > 0 && (
        <div class="weather__forecast">
          {weather.daily.slice(0, 4).map((day) => (
            <span key={day.date}>
              {day.date.slice(5)} {iconFor(day.code)} {day.max}°/{day.min}°
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
