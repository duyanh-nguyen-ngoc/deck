/**
 * Open-Meteo weather fetcher with a 15-minute in-memory cache.
 *
 * No API key is required. Fetching is injectable so tests never hit the
 * network, and stale cached data is served if a refresh fails.
 */

import type { WeatherData } from '@deck/shared'

export type FetchResponse = {
  ok: boolean
  json(): Promise<unknown>
}

export type FetchLike = (url: string) => Promise<FetchResponse>

export type WeatherServiceOptions = {
  fetchFn?: FetchLike
  now?: () => number
  cacheMs?: number
}

export type GeoResult = {
  name: string
  latitude: number
  longitude: number
  country?: string
}

const DESCRIPTIONS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Dense drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  81: 'Rain showers',
  82: 'Violent showers',
  95: 'Thunderstorm',
}

function description(code: number): string {
  return DESCRIPTIONS[code] ?? `Weather code ${code}`
}

function toFahrenheit(celsius: number): number {
  return Math.round(celsius * 1.8 + 32)
}

export function WeatherService(options: WeatherServiceOptions = {}) {
  const fetchFn: FetchLike = options.fetchFn ?? ((url) => fetch(url) as Promise<FetchResponse>)
  const now = options.now ?? Date.now
  const cacheMs = options.cacheMs ?? 15 * 60_000

  const cache = new Map<string, { at: number; value: WeatherData }>()
  const inFlight = new Map<string, Promise<WeatherData>>()

  async function request(url: string): Promise<Record<string, unknown>> {
    const response = await fetchFn(url)
    if (!response.ok) throw new Error('Weather service returned an error')
    const payload = await response.json()
    if (typeof payload !== 'object' || payload === null) throw new Error('Invalid weather response')
    return payload as Record<string, unknown>
  }

  async function getWeather(
    latitude: number,
    longitude: number,
    locationName = `${latitude.toFixed(2)}, ${longitude.toFixed(2)}`,
    unit: 'c' | 'f' = 'c',
  ): Promise<WeatherData> {
    const key = `${latitude.toFixed(3)},${longitude.toFixed(3)},${unit}`
    const cached = cache.get(key)
    if (cached !== undefined && now() - cached.at < cacheMs) return cached.value

    const pending = inFlight.get(key)
    if (pending !== undefined) return pending

    const task = (async (): Promise<WeatherData> => {
      try {
        const params = new URLSearchParams({
          latitude: String(latitude),
          longitude: String(longitude),
          current: 'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code',
          daily: 'weather_code,temperature_2m_max,temperature_2m_min',
          timezone: 'auto',
        })
        const payload = await request(`https://api.open-meteo.com/v1/forecast?${params.toString()}`)

        const current = (payload.current ?? {}) as Record<string, number>
        const daily = (payload.daily ?? {}) as Record<string, Array<string | number> | undefined>
        const dates = daily.time ?? []
        const codes = daily.weather_code ?? []
        const highs = daily.temperature_2m_max ?? []
        const lows = daily.temperature_2m_min ?? []

        const convert = (value: number): number => (unit === 'f' ? toFahrenheit(value) : Math.round(value))

        const value: WeatherData = {
          locationName,
          latitude,
          longitude,
          unit,
          current: {
            temp: convert(Number(current.temperature_2m ?? 0)),
            code: Number(current.weather_code ?? 0),
            description: description(Number(current.weather_code ?? 0)),
            humidity: Number(current.relative_humidity_2m ?? 0),
            windKph: Number(current.wind_speed_10m ?? 0),
          },
          daily: dates.slice(0, 7).map((date, index) => ({
            date: String(date),
            min: convert(Number(lows[index] ?? 0)),
            max: convert(Number(highs[index] ?? 0)),
            code: Number(codes[index] ?? 0),
          })),
          at: now(),
        }

        cache.set(key, { at: now(), value })
        return value
      } catch (error) {
        if (cached !== undefined) return cached.value
        throw error
      } finally {
        inFlight.delete(key)
      }
    })()

    inFlight.set(key, task)
    return task
  }

  async function geocode(query: string): Promise<GeoResult[]> {
    const params = new URLSearchParams({ name: query, count: '5', language: 'en', format: 'json' })
    const payload = await request(`https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`)
    const results = Array.isArray(payload.results) ? (payload.results as Record<string, unknown>[]) : []

    return results
      .filter((entry) => typeof entry.name === 'string' && typeof entry.latitude === 'number' && typeof entry.longitude === 'number')
      .map((entry) => {
        const result: GeoResult = {
          name: String(entry.name),
          latitude: Number(entry.latitude),
          longitude: Number(entry.longitude),
        }
        if (typeof entry.country === 'string') result.country = entry.country
        return result
      })
  }

  return {
    getWeather,
    geocode,
    clearCache(): void {
      cache.clear()
    },
  }
}

export type WeatherServiceInstance = ReturnType<typeof WeatherService>
