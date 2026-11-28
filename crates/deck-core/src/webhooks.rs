//! Bearer-authenticated webhooks with hashed secrets and notification history.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use chrono::Utc;
use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::pairing::{constant_time_eq_hex, sha256_hex};
use crate::schema::{Notification, PushValue};

pub const NOTIFICATION_HISTORY_LIMIT: usize = 50;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WebhookRecord {
    pub key: String,
    pub label: String,
    pub secret_hash: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WebhookSummary {
    pub key: String,
    pub label: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CreatedWebhook {
    pub key: String,
    pub label: String,
    pub secret: String,
}

pub struct WebhookStore {
    path: std::path::PathBuf,
    values: BTreeMap<String, Option<PushValue>>,
    notifications: Vec<Notification>,
}

impl WebhookStore {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            path: data_dir.join("webhooks.json"),
            values: BTreeMap::new(),
            notifications: Vec::new(),
        }
    }

    fn read(&self) -> Vec<WebhookRecord> {
        match fs::read_to_string(&self.path) {
            Ok(text) => serde_json::from_str(&text).unwrap_or_default(),
            Err(_) => Vec::new(),
        }
    }

    fn write(&self, records: &[WebhookRecord]) {
        if let Some(parent) = self.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::write(
            &self.path,
            serde_json::to_string_pretty(records).unwrap_or_default(),
        );
    }

    pub fn create(&self, key: &str, label: &str) -> Option<CreatedWebhook> {
        if key.is_empty()
            || key.len() > 64
            || !key
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        {
            return None;
        }
        let secret = hex::encode(rand::thread_rng().gen::<[u8; 32]>());
        let mut records: Vec<WebhookRecord> = self
            .read()
            .into_iter()
            .filter(|record| record.key != key)
            .collect();
        records.push(WebhookRecord {
            key: key.to_string(),
            label: label.to_string(),
            secret_hash: sha256_hex(&secret),
            created_at: Utc::now().to_rfc3339(),
        });
        self.write(&records);
        Some(CreatedWebhook {
            key: key.into(),
            label: label.into(),
            secret,
        })
    }

    pub fn verify(&self, key: &str, authorization: Option<&str>) -> bool {
        let header = match authorization {
            Some(value) => value,
            None => return false,
        };
        let secret = match header.strip_prefix("Bearer ") {
            Some(value) if !value.trim().is_empty() => value.trim(),
            _ => return false,
        };
        let expected = sha256_hex(secret);
        self.read()
            .into_iter()
            .any(|record| record.key == key && constant_time_eq_hex(&record.secret_hash, &expected))
    }

    pub fn list(&self) -> Vec<WebhookSummary> {
        self.read()
            .into_iter()
            .map(|record| WebhookSummary {
                key: record.key,
                label: record.label,
                created_at: record.created_at,
            })
            .collect()
    }

    pub fn remove(&self, key: &str) -> bool {
        let mut records = self.read();
        let before = records.len();
        records.retain(|record| record.key != key);
        if records.len() == before {
            return false;
        }
        self.write(&records);
        true
    }

    pub fn set_push(&mut self, key: &str, value: &str, sub: Option<&str>) -> PushValue {
        let entry = PushValue {
            value: value.to_string(),
            sub: sub.map(str::to_string),
            at: Utc::now().timestamp_millis(),
        };
        self.values.insert(key.to_string(), Some(entry.clone()));
        entry
    }

    pub fn pushed_values(&self) -> BTreeMap<String, Option<PushValue>> {
        self.values.clone()
    }

    pub fn add_notification(
        &mut self,
        title: &str,
        body: Option<&str>,
        level: Option<&str>,
    ) -> Notification {
        let notification = Notification {
            id: hex::encode(rand::thread_rng().gen::<[u8; 8]>()),
            title: title.to_string(),
            body: body.map(str::to_string),
            level: level.map(str::to_string),
            at: Utc::now().timestamp_millis(),
        };
        self.notifications.insert(0, notification.clone());
        self.notifications.truncate(NOTIFICATION_HISTORY_LIMIT);
        notification
    }

    pub fn notifications(&self) -> &[Notification] {
        &self.notifications
    }

    pub fn as_json(&self) -> Value {
        json!({"values": self.pushed_values()})
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "deck-hooks-{}-{}",
            std::process::id(),
            rand::random::<u64>()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn verifies_bearer_secret_and_never_stores_raw() {
        let dir = temp_dir();
        let store = WebhookStore::new(&dir);
        let created = store.create("doorbell", "Doorbell").unwrap();
        let raw = fs::read_to_string(dir.join("webhooks.json")).unwrap();
        assert!(!raw.contains(&created.secret));
        assert!(store.verify("doorbell", Some(&format!("Bearer {}", created.secret))));
        assert!(!store.verify("doorbell", Some("Bearer wrong")));
        assert!(!store.verify("doorbell", None));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn pushed_values_and_notification_ring() {
        let dir = temp_dir();
        let mut store = WebhookStore::new(&dir);
        store.set_push("temp", "42", Some("celsius"));
        assert_eq!(store.pushed_values()["temp"].as_ref().unwrap().value, "42");
        for i in 0..60 {
            store.add_notification(&format!("n{}", i), None, None);
        }
        assert_eq!(store.notifications().len(), NOTIFICATION_HISTORY_LIMIT);
        fs::remove_dir_all(dir).unwrap();
    }
}
