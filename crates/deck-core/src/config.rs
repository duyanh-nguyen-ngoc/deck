//! Atomic layout persistence with a 20-snapshot undo stack.

use std::fs;
use std::path::{Path, PathBuf};

use rand::Rng;
use serde_json::{json, Value};

use crate::grid::{create_default_layout, validate_layout};
use crate::schema::Layout;

pub const MAX_HISTORY: usize = 20;

pub fn data_dir() -> PathBuf {
    match std::env::var("DECK_HOME") {
        Ok(value) if !value.is_empty() => PathBuf::from(value),
        _ => {
            PathBuf::from(std::env::var("USERPROFILE").unwrap_or_else(|_| ".".into())).join(".deck")
        }
    }
}

fn temp_name() -> String {
    format!(
        "layout.json.{}.tmp",
        hex::encode(rand::thread_rng().gen::<[u8; 8]>())
    )
}

pub fn write_json_atomic(path: &Path, value: &Value) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temp = path.with_file_name(temp_name());
    fs::write(
        &temp,
        serde_json::to_string_pretty(value).unwrap_or_default(),
    )?;
    match fs::rename(&temp, path) {
        Ok(()) => Ok(()),
        Err(error) => {
            let _ = fs::remove_file(&temp);
            Err(error)
        }
    }
}

pub struct ConfigStore {
    data_dir: PathBuf,
    history_dir: PathBuf,
}

impl ConfigStore {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            history_dir: data_dir.join("history"),
            data_dir,
        }
    }

    fn layout_path(&self) -> PathBuf {
        self.data_dir.join("layout.json")
    }

    fn read_layout(&self) -> Option<Layout> {
        let text = fs::read_to_string(self.layout_path()).ok()?;
        let value: Value = serde_json::from_str(&text).ok()?;
        validate_layout(&value).ok()
    }

    pub fn load_layout(&self) -> Layout {
        if let Some(layout) = self.read_layout() {
            return layout;
        }
        let layout = create_default_layout();
        self.save_layout(&json!(layout))
            .expect("failed to write default layout");
        layout
    }

    pub fn save_layout(&self, raw: &Value) -> Result<Layout, String> {
        let layout = validate_layout(raw)?;
        if let Some(previous) = self.read_layout() {
            self.snapshot(&previous)?;
        }
        write_json_atomic(&self.layout_path(), &json!(layout))
            .map_err(|error| error.to_string())?;
        Ok(layout)
    }

    fn snapshot(&self, layout: &Layout) -> Result<(), String> {
        fs::create_dir_all(&self.history_dir).map_err(|error| error.to_string())?;
        let id = format!(
            "{}-{}",
            chrono::Utc::now().to_rfc3339().replace(':', "-"),
            hex::encode(rand::thread_rng().gen::<[u8; 4]>())
        );
        let path = self.history_dir.join(format!("{}.json", id));
        write_json_atomic(
            &path,
            &json!({"createdAt": chrono::Utc::now().to_rfc3339(), "layout": layout}),
        )
        .map_err(|error| error.to_string())?;

        let mut names: Vec<PathBuf> = fs::read_dir(&self.history_dir)
            .map_err(|error| error.to_string())?
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .filter(|path| path.extension().and_then(|ext| ext.to_str()) == Some("json"))
            .collect();
        names.sort();
        while names.len() > MAX_HISTORY {
            let oldest = names.remove(0);
            let _ = fs::remove_file(oldest);
        }
        Ok(())
    }

    pub fn undo_layout(&self) -> Option<(Layout, usize)> {
        let mut names: Vec<PathBuf> = fs::read_dir(&self.history_dir)
            .ok()?
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .filter(|path| path.extension().and_then(|ext| ext.to_str()) == Some("json"))
            .collect();
        names.sort();
        let newest = names.pop()?;
        let text = fs::read_to_string(&newest).ok()?;
        let snapshot: Value = serde_json::from_str(&text).ok()?;
        let layout = validate_layout(snapshot.get("layout")?).ok()?;
        write_json_atomic(&self.layout_path(), &json!(layout)).ok()?;
        let _ = fs::remove_file(newest);
        Some((layout, names.len()))
    }

    pub fn list_history(&self) -> Vec<(String, String)> {
        let mut entries = Vec::new();
        let paths: Vec<PathBuf> = match fs::read_dir(&self.history_dir) {
            Ok(read) => read
                .filter_map(Result::ok)
                .map(|entry| entry.path())
                .collect(),
            Err(_) => return entries,
        };
        for path in paths {
            if let Ok(text) = fs::read_to_string(&path) {
                if let Ok(value) = serde_json::from_str::<Value>(&text) {
                    let id = path
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_string();
                    let created = value
                        .get("createdAt")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    entries.push((id, created));
                }
            }
        }
        entries.sort_by(|a, b| b.0.cmp(&a.0));
        entries
    }

    pub fn root(&self) -> &Path {
        &self.data_dir
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "deck-config-{}-{}",
            std::process::id(),
            rand::random::<u64>()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn creates_default_and_undo() {
        let dir = temp_dir();
        let store = ConfigStore::new(dir.clone());
        let mut layout = store.load_layout();
        assert_eq!(layout.pages.len(), 2);
        layout.theme.gap += 1;
        store.save_layout(&json!(layout)).unwrap();
        let (restored, remaining) = store.undo_layout().unwrap();
        assert_eq!(restored.theme.gap, 8);
        assert_eq!(remaining, 0);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn caps_history_at_twenty() {
        let dir = temp_dir();
        let store = ConfigStore::new(dir.clone());
        let mut layout = store.load_layout();
        for i in 0..25 {
            layout.theme.gap = i;
            store.save_layout(&json!(layout)).unwrap();
        }
        let count = fs::read_dir(dir.join("history")).unwrap().count();
        assert_eq!(count, MAX_HISTORY);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rejects_invalid_layout_without_overwriting() {
        let dir = temp_dir();
        let store = ConfigStore::new(dir.clone());
        let before = store.load_layout();
        assert!(store.save_layout(&json!({"version": 99})).is_err());
        assert_eq!(store.load_layout(), before);
        fs::remove_dir_all(dir).unwrap();
    }
}
