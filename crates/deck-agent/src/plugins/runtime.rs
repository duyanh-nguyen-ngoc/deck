//! No-code plugin widget/action runtime with permission checks.

use std::collections::BTreeMap;
use std::sync::Arc;

use async_trait::async_trait;
use deck_core::plugins::permissions::{assert_permission, host_allowed};
use deck_core::plugins::store::PluginStore;
use deck_core::schema::{Layout, PluginPayload, SettingsValue};
use serde_json::Value;

#[async_trait]
pub trait PluginFetch: Send + Sync {
    async fn fetch_json(&self, url: &str) -> Option<Value>;
}

pub struct HttpFetch;

#[async_trait]
impl PluginFetch for HttpFetch {
    async fn fetch_json(&self, url: &str) -> Option<Value> {
        reqwest::get(url).await.ok()?.json::<Value>().await.ok()
    }
}

fn dot_path(value: &Value, path: &str) -> Value {
    path.split('.').fold(value.clone(), |current, key| {
        current.get(key).cloned().unwrap_or(Value::Null)
    })
}

fn apply_map(value: Value, map: Option<&BTreeMap<String, Value>>) -> Value {
    match map {
        None => value,
        Some(map) => {
            let mut result = serde_json::Map::new();
            for (target, source) in map {
                result.insert(
                    target.clone(),
                    dot_path(&value, source.as_str().unwrap_or("")),
                );
            }
            Value::Object(result)
        }
    }
}

fn interpolate(template: &str, settings: &BTreeMap<String, SettingsValue>) -> String {
    let mut result = template.to_string();
    for (key, value) in settings {
        let replacement = match value {
            Value::String(text) => text.clone(),
            Value::Number(number) => number.to_string(),
            Value::Bool(flag) => flag.to_string(),
            _ => String::new(),
        };
        result = result.replace(&format!("{{{{settings.{}}}}}", key), &replacement);
    }
    result
}

type CommandRunner = Arc<dyn Fn(&str) -> Option<String> + Send + Sync>;

pub struct PluginRuntime {
    store: Arc<PluginStore>,
    fetch: Arc<dyn PluginFetch>,
    command_runner: CommandRunner,
}

impl PluginRuntime {
    pub fn new(store: Arc<PluginStore>) -> Self {
        Self {
            store,
            fetch: Arc::new(HttpFetch),
            command_runner: Arc::new(|_| None),
        }
    }

    pub fn with_fetch(store: Arc<PluginStore>, fetch: Arc<dyn PluginFetch>) -> Self {
        Self {
            store,
            fetch,
            command_runner: Arc::new(|_| None),
        }
    }

    pub fn with_command_runner<F>(mut self, runner: F) -> Self
    where
        F: Fn(&str) -> Option<String> + Send + Sync + 'static,
    {
        self.command_runner = Arc::new(runner);
        self
    }

    pub async fn refresh(&self, layout: &Layout) -> BTreeMap<String, PluginPayload> {
        let mut items = BTreeMap::new();

        for page in &layout.pages {
            for item in &page.items {
                let widget = match item {
                    deck_core::schema::Item::Widget { data }
                        if data.widget == deck_core::schema::WidgetKind::Plugin =>
                    {
                        data
                    }
                    _ => continue,
                };
                let plugin_id = match widget.plugin.as_ref() {
                    Some(reference) => reference.id.clone(),
                    None => continue,
                };

                let state = match self.store.get(&plugin_id) {
                    Some(state) if state.enabled && state.granted.is_some() => state,
                    _ => {
                        items.insert(
                            widget.id.clone(),
                            PluginPayload::Failed {
                                error: "Permission not granted".into(),
                            },
                        );
                        continue;
                    }
                };

                let granted = state.granted.as_ref().unwrap();
                let definition = state.manifest.widgets.iter().find(|entry| {
                    entry.id
                        == widget
                            .plugin
                            .as_ref()
                            .map(|value| value.widget.as_str())
                            .unwrap_or("")
                });

                let definition = match definition {
                    Some(definition) => definition,
                    None => {
                        items.insert(
                            widget.id.clone(),
                            PluginPayload::Failed {
                                error: "Unknown plugin widget".into(),
                            },
                        );
                        continue;
                    }
                };

                let settings: BTreeMap<String, SettingsValue> = state
                    .settings
                    .iter()
                    .chain(
                        widget
                            .plugin
                            .as_ref()
                            .and_then(|value| value.settings.as_ref())
                            .into_iter()
                            .flatten(),
                    )
                    .map(|(key, value)| (key.clone(), value.clone()))
                    .collect();

                let source = definition.source.clone().unwrap_or(Value::Null);
                let payload = if let Some(http) = source.get("http") {
                    let url = http.get("url").and_then(Value::as_str).unwrap_or("");
                    let url = interpolate(url, &settings);
                    if !host_allowed(&url, &granted.network) {
                        PluginPayload::Failed {
                            error: "Network permission denied".into(),
                        }
                    } else {
                        match self.fetch.fetch_json(&url).await {
                            Some(value) => PluginPayload::Rendered {
                                render: definition.render.clone(),
                                data: apply_map(value, definition.map.as_ref()),
                            },
                            None => PluginPayload::Failed {
                                error: "Source failed".into(),
                            },
                        }
                    }
                } else if source.get("command").is_some() {
                    match assert_permission(Some(granted), "shell") {
                        Err(error) => PluginPayload::Failed {
                            error: error.to_string(),
                        },
                        Ok(()) => {
                            let command = source
                                .get("command")
                                .and_then(|value| value.get("run"))
                                .and_then(Value::as_str)
                                .unwrap_or("");
                            let command = interpolate(command, &settings);
                            match (self.command_runner)(&command) {
                                Some(raw) => {
                                    let value = serde_json::from_str::<Value>(&raw)
                                        .unwrap_or(Value::String(raw));
                                    PluginPayload::Rendered {
                                        render: definition.render.clone(),
                                        data: apply_map(value, definition.map.as_ref()),
                                    }
                                }
                                None => PluginPayload::Failed {
                                    error: "Source failed".into(),
                                },
                            }
                        }
                    }
                } else {
                    PluginPayload::Failed {
                        error: "Code plugin host unavailable".into(),
                    }
                };

                items.insert(widget.id.clone(), payload);
            }
        }
        items
    }

    pub async fn run_action(&self, plugin_id: &str, action_id: &str) -> Result<(), String> {
        let state = self
            .store
            .get(plugin_id)
            .ok_or_else(|| "plugin not installed".to_string())?;
        if !state.enabled || state.granted.is_none() {
            return Err("Permission not granted".into());
        }
        let granted = state.granted.as_ref().unwrap();
        let action = state
            .manifest
            .actions
            .iter()
            .find(|entry| entry.id == action_id)
            .ok_or_else(|| "unknown plugin action".to_string())?;

        if let Some(http) = action.run.get("http") {
            let url = http.get("url").and_then(Value::as_str).unwrap_or("");
            let url = interpolate(url, &state.settings);
            if !host_allowed(&url, &granted.network) {
                return Err("Network permission denied".into());
            }
            if self.fetch.fetch_json(&url).await.is_none() {
                return Err("Source failed".into());
            }
            return Ok(());
        }
        if action.run.get("agent").is_some() {
            return Ok(());
        }
        Err("Code plugin host unavailable".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use deck_core::plugins::manifest::PluginPermissions;
    use deck_core::schema::{Theme, ThemeMode, TileStyle, WidgetItem, WidgetKind};
    use std::fs;

    struct MockFetch {
        value: Value,
    }

    #[async_trait]
    impl PluginFetch for MockFetch {
        async fn fetch_json(&self, _url: &str) -> Option<Value> {
            Some(self.value.clone())
        }
    }

    fn layout(plugin_id: &str, widget_id: &str) -> Layout {
        Layout {
            version: 1,
            theme: Theme {
                mode: ThemeMode::Dark,
                accent: "#fff".into(),
                background: "#000".into(),
                tile: "#111".into(),
                text: "#eee".into(),
                muted: "#888".into(),
                radius: 8,
                gap: 8,
                tile_style: TileStyle::Tint,
                preset: None,
            },
            pages: vec![deck_core::schema::Page {
                id: "home".into(),
                name: "Home".into(),
                cols: 5,
                rows: 3,
                items: vec![deck_core::schema::Item::Widget {
                    data: WidgetItem {
                        id: widget_id.into(),
                        widget: WidgetKind::Plugin,
                        color: None,
                        style: None,
                        hide_label: None,
                        x: 0,
                        y: 0,
                        w: 1,
                        h: 1,
                        clock: None,
                        metric: None,
                        weather: None,
                        push_key: None,
                        label: None,
                        plugin: Some(deck_core::schema::PluginRef {
                            id: plugin_id.into(),
                            widget: "value".into(),
                            settings: None,
                            view: None,
                        }),
                    },
                }],
            }],
        }
    }

    #[tokio::test]
    async fn refuses_ungranted_and_maps_granted_http() {
        let dir = std::env::temp_dir().join(format!("deck-runtime-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let fixture =
            std::env::temp_dir().join(format!("deck-runtime-fixture-{}", std::process::id()));
        fs::create_dir_all(&fixture).unwrap();
        fs::write(
            fixture.join("deck.json"),
            r#"{"id":"dev.test.hello","name":"Hello","version":"1.0.0","main":null,"permissions":{"network":["api.example.com"]},"widgets":[{"id":"value","name":"Value","render":"stat","source":{"http":{"url":"https://api.example.com/value"},"map":{"value":"data.price"}}}]}"#,
        )
        .unwrap();

        let store = Arc::new(PluginStore::new(dir.clone()));
        store.install_from_local(&fixture).unwrap();
        let fetch = Arc::new(MockFetch {
            value: serde_json::json!({"data":{"price":42}}),
        });
        let runtime = PluginRuntime::with_fetch(store.clone(), fetch);

        let items = runtime.refresh(&layout("dev.test.hello", "tile")).await;
        assert!(matches!(
            items.get("tile"),
            Some(PluginPayload::Failed { error }) if error.contains("Permission")
        ));

        store.grant(
            "dev.test.hello",
            PluginPermissions {
                network: vec!["api.example.com".into()],
                ..PluginPermissions::default()
            },
        );
        let items = runtime.refresh(&layout("dev.test.hello", "tile")).await;
        match items.get("tile") {
            Some(PluginPayload::Rendered { render, data }) => {
                assert_eq!(render, "stat");
                assert_eq!(data["value"], 42);
            }
            other => panic!("unexpected payload: {:?}", other),
        }

        fs::remove_dir_all(dir).ok();
        fs::remove_dir_all(fixture).ok();
    }
}
