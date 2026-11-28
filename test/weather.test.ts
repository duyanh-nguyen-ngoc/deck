import { describe, expect, it, vi } from 'vitest'

import { WeatherService } from '../apps/agent/src/weather.ts'
import type { FetchLike } from '../apps/agent/src/weather.ts'

type Payload = Record<string, unknown>

function response(payload: Payload, ok = true): { ok: boolean; json(): Promise<unknown> } {
  return { ok, json: async () => payload }
}

function forecastPayload(temp = 21): Payload {
  return {
    current: { temperature_2m: temp, relative_humidity_2m: 60, wind_speed_10m: 12, weather_code: 3, time: '2026-11-28T12:00' },
    daily: {
      time: ['2026-11-28', '2026-11-29'],
      weather_code: [3, 61],
      temperature_2m_max: [24, 19],
      temperature_2m_min: [15, 12],
    },
  }
}

function serviceWith(fetchFn: FetchLike, now: () => number) {
  return WeatherService({ fetchFn, now, cacheMs: 15 * 60_000 })
}

describe('WeatherService', () => {
  it('caches a location for 15 minutes', async () => {
    const fetchFn = vi.fn(async () => response(forecastPayload()))
    const weather = serviceWith(fetchFn, () => 1_000_000)

    const first = await weather.getWeather(10.82, 106.63, 'Ho Chi Minh City')
    const second = await weather.getWeather(10.82, 106.63, 'Ho Chi Minh City')

    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(second).toEqual(first)
  })

  it('refetches after the cache expires', async () => {
    const fetchFn = vi.fn(async () => response(forecastPayload()))
    let now = 1_000_000
    const weather = serviceWith(fetchFn, () => now)

    await weather.getWeather(10.82, 106.63)
    now += 15 * 60_000 + 1
    await weather.getWeather(10.82, 106.63)

    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('maps Open-Meteo data and converts fahrenheit', async () => {
    const fetchFn = vi.fn(async () => response(forecastPayload(20)))
    const weather = serviceWith(fetchFn, () => 1_000_000)

    const metric = await weather.getWeather(1, 2, 'Test')
    expect(metric.current.temp).toBe(20)
    expect(metric.current.description).toBeTruthy()
    expect(metric.daily).toHaveLength(2)
    expect(metric.unit).toBe('c')

    const imperial = await weather.getWeather(3, 4, 'Test F', 'f')
    expect(imperial.current.temp).toBe(68)
    expect(imperial.unit).toBe('f')
  })

  it('serves stale cached data when a refresh fails', async () => {
    const fetchFn = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce(response(forecastPayload(25)))
      .mockRejectedValueOnce(new Error('offline'))
    let now = 1_000_000
    const weather = serviceWith(fetchFn, () => now)

    await weather.getWeather(5, 6)
    now += 15 * 60_000 + 1
    const stale = await weather.getWeather(5, 6)

    expect(stale.current.temp).toBe(25)
  })

  it('throws when a fetch fails with no cached value', async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error('offline')
    })
    const weather = serviceWith(fetchFn, () => 1_000_000)

    await expect(weather.getWeather(7, 8)).rejects.toThrow(/offline/i)
  })

  it('proxies geocoding results', async () => {
    const fetchFn = vi.fn(async (_url: string) =>
      response({ results: [{ name: 'London', latitude: 51.5, longitude: -0.12, country: 'UK' }] }),
    )
    const weather = serviceWith(fetchFn, () => 1_000_000)

    const results = await weather.geocode('London')
    expect(results).toEqual([{ name: 'London', latitude: 51.5, longitude: -0.12, country: 'UK' }])
    expect(fetchFn.mock.calls[0]?.[0]).toContain('geocoding-api.open-meteo.com')
  })
})
