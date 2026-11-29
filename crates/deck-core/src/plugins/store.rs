//! Plugin installation and persisted state (`granted: null` until user approval).

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use super::manifest::{parse_manifest, PluginManifest, PluginPermissions};
use crate::schema::SettingsValue;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PluginState {
    pub id: String,
    pub manifest: PluginManifest,
    pub source: String,
    pub sha256: String,
    pub installed_at: String,
    pub enabled: bool,
    pub granted: Option<PluginPermissions>,
    pub settings: BTreeMap<String, SettingsValue>,
}

#[derive(Debug, Serialize, Deserialize)]
struct Persisted {
    version: u32,
    plugins: BTreeMap<String, PluginState>,
}

pub struct PluginStore {
    data_dir: PathBuf,
    state_path: PathBuf,
}

impl PluginStore {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            state_path: data_dir.join("plugins.json"),
            data_dir,
        }
    }

    pub fn plugin_dir(&self, id: &str) -> PathBuf {
        self.data_dir.join("plugins").join(id)
    }

    fn load_state(&self) -> BTreeMap<String, PluginState> {
        match fs::read_to_string(&self.state_path) {
            Ok(text) => serde_json::from_str::<Persisted>(&text)
                .map(|state| state.plugins)
                .unwrap_or_default(),
            Err(_) => BTreeMap::new(),
        }
    }

    fn save_state(&self, plugins: &BTreeMap<String, PluginState>) {
        if let Some(parent) = self.state_path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let persisted = Persisted {
            version: 1,
            plugins: plugins.clone(),
        };
        let _ = fs::write(
            &self.state_path,
            serde_json::to_string_pretty(&persisted).unwrap_or_default(),
        );
    }

    fn commit(
        &self,
        manifest: PluginManifest,
        files: &BTreeMap<String, String>,
        source: String,
    ) -> Result<PluginState, String> {
        let target = self.plugin_dir(&manifest.id);
        fs::remove_dir_all(&target).ok();
        fs::create_dir_all(&target).map_err(|error| error.to_string())?;

        for (name, content) in files {
            let path = target.join(name);
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            fs::write(path, content).map_err(|error| error.to_string())?;
        }

        let mut hasher = Sha256::new();
        for (name, content) in files {
            hasher.update(name.as_bytes());
            hasher.update(content.as_bytes());
        }
        let digest = hex::encode(hasher.finalize());

        let mut plugins = self.load_state();
        let previous = plugins.get(&manifest.id);
        let state = PluginState {
            id: manifest.id.clone(),
            manifest,
            source,
            sha256: digest,
            installed_at: previous
                .map(|value| value.installed_at.clone())
                .unwrap_or_else(|| chrono::Utc::now().to_rfc3339()),
            enabled: previous.map(|value| value.enabled).unwrap_or(true),
            granted: previous.and_then(|value| value.granted.clone()),
            settings: previous
                .map(|value| value.settings.clone())
                .unwrap_or_default(),
        };
        plugins.insert(state.id.clone(), state.clone());
        self.save_state(&plugins);
        Ok(state)
    }

    pub fn install_from_local(&self, dir: &Path) -> Result<PluginState, String> {
        let mut files = BTreeMap::new();
        let entries = fs::read_dir(dir).map_err(|error| error.to_string())?;
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                let name = entry.file_name().to_string_lossy().to_string();
                let content = fs::read_to_string(&path).map_err(|error| error.to_string())?;
                files.insert(name, content);
            }
        }

        let manifest_raw = files
            .get("deck.json")
            .or_else(|| files.get("nookdeck.json"))
            .ok_or_else(|| "plugin manifest deck.json or nookdeck.json is missing".to_string())?;
        let manifest = parse_manifest(
            &serde_json::from_str::<Value>(manifest_raw).map_err(|error| error.to_string())?,
        )?;
        self.commit(manifest, &files, dir.to_string_lossy().to_string())
    }

    pub fn install_from_github<F>(&self, slug: &str, fetch: F) -> Result<PluginState, String>
    where
        F: Fn(&str) -> Option<String>,
    {
        let parts: Vec<&str> = slug.split('/').collect();
        if parts.len() != 2 {
            return Err("GitHub source must be owner/repo".into());
        }
        let branch = "main";
        let manifest_url = format!(
            "https://raw.githubusercontent.com/{}/{}/{}/deck.json",
            parts[0], parts[1], branch
        );
        let raw =
            fetch(&manifest_url).ok_or_else(|| "failed to fetch plugin manifest".to_string())?;
        let manifest = parse_manifest(
            &serde_json::from_str::<Value>(&raw).map_err(|error| error.to_string())?,
        )?;

        let mut files = BTreeMap::new();
        if let Some(main) = &manifest.main {
            let url = format!(
                "https://raw.githubusercontent.com/{}/{}/{}/{}",
                parts[0], parts[1], branch, main
            );
            let content = fetch(&url).ok_or_else(|| "failed to fetch plugin main".to_string())?;
            files.insert("deck.json".into(), raw);
            files.insert(main.clone(), content);
        } else {
            files.insert("deck.json".into(), raw.clone());
            files.insert("nookdeck.json".into(), raw);
        }
        self.commit(manifest, &files, slug.to_string())
    }

    pub fn list(&self) -> Vec<PluginState> {
        self.load_state().into_values().collect()
    }

    pub fn get(&self, id: &str) -> Option<PluginState> {
        self.load_state().get(id).cloned()
    }

    pub fn grant(&self, id: &str, permissions: PluginPermissions) -> Option<PluginState> {
        let mut plugins = self.load_state();
        let state = plugins.get_mut(id)?;
        state.granted = Some(permissions);
        let result = state.clone();
        self.save_state(&plugins);
        Some(result)
    }

    pub fn set_enabled(&self, id: &str, enabled: bool) -> Option<PluginState> {
        let mut plugins = self.load_state();
        let state = plugins.get_mut(id)?;
        state.enabled = enabled;
        let result = state.clone();
        self.save_state(&plugins);
        Some(result)
    }

    pub fn set_settings(
        &self,
        id: &str,
        settings: BTreeMap<String, SettingsValue>,
    ) -> Option<PluginState> {
        let mut plugins = self.load_state();
        let state = plugins.get_mut(id)?;
        state.settings = settings;
        let result = state.clone();
        self.save_state(&plugins);
        Some(result)
    }

    pub fn remove(&self, id: &str) -> bool {
        let mut plugins = self.load_state();
        if plugins.remove(id).is_none() {
            return false;
        }
        self.save_state(&plugins);
        fs::remove_dir_all(self.plugin_dir(id)).ok();
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("deck-plugin-store-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("deck.json"),
            r#"{"id":"dev.test.hello","name":"Hello","version":"1.0.0","main":null,"permissions":{"network":["api.example.com"]}}"#,
        )
        .unwrap();
        dir
    }

    #[test]
    fn installs_ungranted_and_manages_state() {
        let dir = fixture();
        let store = PluginStore::new(dir.join("home"));
        let installed = store.install_from_local(&dir).unwrap();
        assert!(installed.granted.is_none());
        assert!(installed.enabled);

        let granted = store
            .grant(
                "dev.test.hello",
                PluginPermissions {
                    network: vec!["api.example.com".into()],
                    ..PluginPermissions::default()
                },
            )
            .unwrap();
        assert!(granted.granted.is_some());

        assert!(!store.set_enabled("dev.test.hello", false).unwrap().enabled);
        assert!(store.remove("dev.test.hello"));
        assert!(store.list().is_empty());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn github_install_uses_injected_fetch() {
        let dir = fixture();
        let store = PluginStore::new(dir.join("home2"));
        let fake = |url: &str| {
            if url.ends_with("deck.json") {
                Some(
                    r#"{"id":"dev.test.remote","name":"Remote","version":"1.0.0","main":"main.js","permissions":{"network":[]}}"#.into(),
                )
            } else {
                Some("console.log('hi')\n".into())
            }
        };
        let installed = store.install_from_github("acme/plugin", fake).unwrap();
        assert_eq!(installed.id, "dev.test.remote");
        fs::remove_dir_all(dir).unwrap();
    }
}
