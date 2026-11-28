//! PIN pairing with SHA-256 token hashes and constant-time comparisons.

use std::fs;
use std::path::{Path, PathBuf};

use chrono::{Duration, Utc};
use rand::Rng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

pub const COOKIE_NAME: &str = "deck_token";
pub const DEVICE_TTL_SECONDS: i64 = 90 * 24 * 60 * 60;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    pub name: String,
    pub token_hash: String,
    pub created_at: String,
    pub expires_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_seen_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSummary {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub expires_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_seen_at: Option<String>,
}

impl From<&Device> for DeviceSummary {
    fn from(device: &Device) -> Self {
        Self {
            id: device.id.clone(),
            name: device.name.clone(),
            created_at: device.created_at.clone(),
            expires_at: device.expires_at.clone(),
            last_seen_at: device.last_seen_at.clone(),
        }
    }
}

pub fn sha256_hex(value: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(value.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn constant_time_eq_hex(a: &str, b: &str) -> bool {
    let left = hex::decode(a).unwrap_or_default();
    let right = hex::decode(b).unwrap_or_default();
    if left.len() != 32 || right.len() != 32 {
        return false;
    }
    left.ct_eq(&right).into()
}

fn generate_pin() -> String {
    rand::thread_rng().gen_range(100_000..1_000_000).to_string()
}

pub fn parse_cookie(header: Option<&str>) -> Option<String> {
    let header = header?;
    for part in header.split(';') {
        if let Some((key, value)) = part.split_once('=') {
            if key.trim() == COOKIE_NAME {
                return Some(value.trim().to_string());
            }
        }
    }
    None
}

pub fn cookie_header(token: &str) -> String {
    format!(
        "{}={}; HttpOnly; SameSite=Lax; Path=/; Max-Age={}",
        COOKIE_NAME, token, DEVICE_TTL_SECONDS
    )
}

pub struct PairingService {
    devices_path: PathBuf,
    pin: String,
}

impl PairingService {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            devices_path: data_dir.join("devices.json"),
            pin: generate_pin(),
        }
    }

    pub fn get_pin(&self) -> &str {
        &self.pin
    }

    pub fn rotate_pin(&mut self) -> String {
        self.pin = generate_pin();
        self.pin.clone()
    }

    fn read_devices(&self) -> Vec<Device> {
        match fs::read_to_string(&self.devices_path) {
            Ok(text) => serde_json::from_str(&text).unwrap_or_default(),
            Err(_) => Vec::new(),
        }
    }

    fn write_devices(&self, devices: &[Device]) -> std::io::Result<()> {
        if let Some(parent) = self.devices_path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(
            &self.devices_path,
            serde_json::to_string_pretty(devices).unwrap_or_default(),
        )
    }

    pub fn pair(&self, pin: &str, name: &str) -> Option<(String, Device)> {
        let expected = self.pin.as_bytes();
        let candidate = pin.as_bytes();
        if expected.len() != candidate.len() || expected.ct_eq(candidate).unwrap_u8() != 1 {
            return None;
        }

        let token = hex::encode(rand::thread_rng().gen::<[u8; 32]>());
        let now = Utc::now();
        let device = Device {
            id: hex::encode(rand::thread_rng().gen::<[u8; 16]>()),
            name: name.to_string(),
            token_hash: sha256_hex(&token),
            created_at: now.to_rfc3339(),
            expires_at: (now + Duration::seconds(DEVICE_TTL_SECONDS)).to_rfc3339(),
            last_seen_at: None,
        };

        let mut devices = self.read_devices();
        devices.push(device.clone());
        self.write_devices(&devices).ok()?;
        Some((token, device))
    }

    pub fn authenticate_cookie(&self, header: Option<&str>) -> Option<Device> {
        let token = parse_cookie(header)?;
        let hash = sha256_hex(&token);
        let now = Utc::now();

        self.read_devices().into_iter().find(|device| {
            constant_time_eq_hex(&device.token_hash, &hash)
                && chrono::DateTime::parse_from_rfc3339(&device.expires_at)
                    .map(|expires| expires > now)
                    .unwrap_or(false)
        })
    }

    pub fn list_devices(&self) -> Vec<DeviceSummary> {
        self.read_devices()
            .iter()
            .map(DeviceSummary::from)
            .collect()
    }

    pub fn revoke_device(&self, id: &str) -> bool {
        let mut devices = self.read_devices();
        let before = devices.len();
        devices.retain(|device| device.id != id);
        if devices.len() == before {
            return false;
        }
        self.write_devices(&devices).is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "deck-pairing-{}-{}",
            std::process::id(),
            rand::random::<u64>()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn pairing_hashes_tokens_and_revokes() {
        let dir = temp_dir();
        let service = PairingService::new(&dir);
        let pin = service.get_pin().to_string();

        assert!(service.pair("000000", "wrong").is_none() || pin == "000000");
        let (token, device) = service.pair(&pin, "Phone").unwrap();
        let stored = fs::read_to_string(dir.join("devices.json")).unwrap();
        assert!(!stored.contains(&token));
        assert!(stored.contains(&sha256_hex(&token)));

        let cookie = cookie_header(&token);
        assert!(service.authenticate_cookie(Some(&cookie)).is_some());
        assert!(service.revoke_device(&device.id));
        assert!(service.authenticate_cookie(Some(&cookie)).is_none());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rotation_invalidates_old_pin() {
        let dir = temp_dir();
        let mut service = PairingService::new(&dir);
        let old = service.get_pin().to_string();
        let new = service.rotate_pin();
        assert_ne!(old, new);
        assert!(service.pair(&old, "old").is_none());
        assert!(service.pair(&new, "new").is_some());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn constant_time_guard_rejects_bad_digests() {
        assert!(constant_time_eq_hex(&sha256_hex("a"), &sha256_hex("a")));
        assert!(!constant_time_eq_hex("abc", &sha256_hex("a")));
        assert_eq!(
            parse_cookie(Some("theme=dark; deck_token=abc")).as_deref(),
            Some("abc")
        );
    }
}
