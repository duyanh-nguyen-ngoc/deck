//! Open-Meteo forecast/geocoding client with a 15-minute cache.

use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use deck_core::schema::WeatherData;
use serde_json::Value;
use tokio::sync::RwLock;

const CACHE_TTL: Duration = Duration::from_secs(15 * 60);

pub struct WeatherService {
    client: reqwest::Client,
    cache: RwLock<BTreeMap<String, (Instant, WeatherData)>>,
}

fn description(code: i64) -> String {
    match code {
        0 => "Clear sky".into(),
        1..=3 => "Partly cloudy".into(),
        45 | 48 => "Fog".into(),
        51..=67 => "Rain".into(),
        71..=77 => "Snow".into(),
        80..=82 => "Rain showers".into(),
        95 => "Thunderstorm".into(),
        _ => format!("Weather code {}", code),
    }
}

fn convert(value: f64, unit: &str) -> i32 {
    if unit == "f" {
        (value * 1.8 + 32.0).round() as i32
    } else {
        value.round() as i32
    }
}

impl Default for WeatherService {
    fn default() -> Self {
        Self::new()
    }
}

impl WeatherService {
    pub fn new() -> Self {
        Self {
            client: reqwest::Client::new(),
            cache: RwLock::new(BTreeMap::new()),
        }
    }

    pub async fn get_weather(
        &self,
        latitude: f64,
        longitude: f64,
        name: &str,
        unit: &str,
    ) -> anyhow::Result<WeatherData> {
        let key = format!("{:.3},{:.3},{}", latitude, longitude, unit);
        if let Some(cached) = self.cache.read().await.get(&key) {
            if cached.0.elapsed() < CACHE_TTL {
                return Ok(cached.1.clone());
            }
        }

        let response = self
            .client
            .get("https://api.open-meteo.com/v1/forecast")
            .query(&[
                ("latitude", latitude.to_string()),
                ("longitude", longitude.to_string()),
                (
                    "current",
                    "temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code".into(),
                ),
                (
                    "daily",
                    "weather_code,temperature_2m_max,temperature_2m_min".into(),
                ),
                ("timezone", "auto".into()),
            ])
            .send()
            .await?
            .error_for_status()?
            .json::<Value>()
            .await?;

        let current = response
            .get("current")
            .cloned()
            .unwrap_or_else(|| serde_json::json!({}));
        let code = current
            .get("weather_code")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        let temperature = current
            .get("temperature_2m")
            .and_then(Value::as_f64)
            .unwrap_or(0.0);

        let mut daily = Vec::new();
        if let Some(days) = response.get("daily").and_then(Value::as_object) {
            let times = days
                .get("time")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let codes = days
                .get("weather_code")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let highs = days
                .get("temperature_2m_max")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let lows = days
                .get("temperature_2m_min")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            for (index, day) in times.iter().take(7).enumerate() {
                daily.push(deck_core::schema::WeatherDay {
                    date: day.as_str().unwrap_or("").to_string(),
                    min: convert(lows.get(index).and_then(Value::as_f64).unwrap_or(0.0), unit),
                    max: convert(
                        highs.get(index).and_then(Value::as_f64).unwrap_or(0.0),
                        unit,
                    ),
                    code: codes.get(index).and_then(Value::as_i64).unwrap_or(0) as i32,
                });
            }
        }

        let data = WeatherData {
            location_name: name.to_string(),
            latitude,
            longitude,
            unit: unit.to_string(),
            current: deck_core::schema::WeatherCurrent {
                temp: convert(temperature, unit),
                code: code as i32,
                description: description(code),
                humidity: current
                    .get("relative_humidity_2m")
                    .and_then(Value::as_u64)
                    .map(|v| v as u32),
                wind_kph: current.get("wind_speed_10m").and_then(Value::as_f64),
            },
            daily,
            at: chrono::Utc::now().timestamp_millis(),
        };

        self.cache
            .write()
            .await
            .insert(key, (Instant::now(), data.clone()));
        Ok(data)
    }

    pub async fn geocode(&self, query: &str) -> anyhow::Result<Vec<Value>> {
        let response = self
            .client
            .get("https://geocoding-api.open-meteo.com/v1/search")
            .query(&[
                ("name", query),
                ("count", "5"),
                ("language", "en"),
                ("format", "json"),
            ])
            .send()
            .await?
            .error_for_status()?
            .json::<Value>()
            .await?;
        Ok(response
            .get("results")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default())
    }
}
