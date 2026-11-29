//! Strict plugin manifest parsing for `deck.json` / `nookdeck.json`.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::schema::{SettingsMap, PLUGIN_RENDERERS};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct PluginPermissions {
    pub network: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shell: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keyboard: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub storage: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notify: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PluginSettingDef {
    pub key: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PluginWidgetDef {
    pub id: String,
    pub name: String,
    pub render: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub map: Option<SettingsMap>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PluginActionDef {
    pub id: String,
    pub name: String,
    pub run: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub main: Option<String>,
    pub permissions: PluginPermissions,
    #[serde(default)]
    pub settings: Vec<PluginSettingDef>,
    #[serde(default)]
    pub widgets: Vec<PluginWidgetDef>,
    #[serde(default)]
    pub actions: Vec<PluginActionDef>,
}

fn is_plugin_id(id: &str) -> bool {
    let parts: Vec<&str> = id.split('.').collect();
    if parts.len() < 2 || parts.len() > 5 {
        return false;
    }
    parts.iter().all(|part| {
        !part.is_empty()
            && part.len() <= 48
            && part
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-')
            && part
                .chars()
                .next()
                .map(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
                .unwrap_or(false)
    })
}

fn valid_network_entry(entry: &str) -> bool {
    if entry.starts_with("ws://") || entry.starts_with("wss://") {
        return entry
            .split_once("://")
            .and_then(|(_, rest)| rest.split_once(':'))
            .map(|(host, port)| !host.is_empty() && port.parse::<u16>().is_ok())
            .unwrap_or(false);
    }
    let host = entry.strip_prefix("*.").unwrap_or(entry);
    !host.is_empty()
        && !host.contains('/')
        && !host.contains(':')
        && host.split('.').all(|part| {
            !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        })
}

fn text(value: Option<&Value>) -> Option<&str> {
    value
        .and_then(Value::as_str)
        .filter(|text| !text.is_empty())
}

pub fn parse_manifest(raw: &Value) -> Result<PluginManifest, String> {
    let object = raw
        .as_object()
        .ok_or_else(|| "manifest must be an object".to_string())?;

    let id = text(object.get("id")).ok_or_else(|| "manifest id is required".to_string())?;
    if !is_plugin_id(id) {
        return Err(format!("invalid plugin id: {}", id));
    }
    let name = text(object.get("name")).ok_or_else(|| "manifest name is required".to_string())?;
    let version =
        text(object.get("version")).ok_or_else(|| "manifest version is required".to_string())?;
    if version.split('.').count() != 3
        || !version
            .split('.')
            .all(|part| part.chars().all(|c| c.is_ascii_digit()))
    {
        return Err(format!("invalid plugin version: {}", version));
    }

    let main = match object.get("main") {
        None | Some(Value::Null) => None,
        Some(Value::String(path)) => {
            let normalized = path.replace('\\', "/");
            if normalized.starts_with('/')
                || normalized.split('/').any(|part| part == "..")
                || normalized.starts_with("C:")
            {
                return Err(format!(
                    "main must not escape the plugin directory: {}",
                    path
                ));
            }
            Some(path.clone())
        }
        _ => return Err("main must be a relative path or null".into()),
    };

    let permissions = match object.get("permissions") {
        None => PluginPermissions::default(),
        Some(Value::Object(map)) => {
            let raw_network = map
                .get("network")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let mut network = Vec::new();
            for entry in raw_network {
                let entry = entry
                    .as_str()
                    .ok_or_else(|| "permissions.network entries must be strings".to_string())?;
                if !valid_network_entry(entry) {
                    return Err(format!("permissions.network entry is invalid: {}", entry));
                }
                network.push(entry.to_string());
            }
            let mut permissions = PluginPermissions {
                network,
                ..PluginPermissions::default()
            };
            for key in ["shell", "keyboard", "storage", "notify"] {
                if let Some(value) = map.get(key) {
                    let flag = value
                        .as_bool()
                        .ok_or_else(|| format!("permissions.{} must be boolean", key))?;
                    match key {
                        "shell" => permissions.shell = Some(flag),
                        "keyboard" => permissions.keyboard = Some(flag),
                        "storage" => permissions.storage = Some(flag),
                        "notify" => permissions.notify = Some(flag),
                        _ => {}
                    }
                }
            }
            permissions
        }
        _ => return Err("permissions must be an object".into()),
    };

    let settings = match object.get("settings") {
        None => Vec::new(),
        Some(Value::Array(items)) => items
            .iter()
            .map(|entry| {
                let map = entry
                    .as_object()
                    .ok_or_else(|| "settings entries must be objects".to_string())?;
                let key =
                    text(map.get("key")).ok_or_else(|| "settings.key is required".to_string())?;
                let kind =
                    text(map.get("type")).ok_or_else(|| "settings.type is required".to_string())?;
                if !["string", "number", "boolean", "select", "secret"].contains(&kind) {
                    return Err(format!("settings.type is not supported: {}", kind));
                }
                let label = text(map.get("label"))
                    .ok_or_else(|| "settings.label is required".to_string())?;
                Ok(PluginSettingDef {
                    key: key.to_string(),
                    kind: kind.to_string(),
                    label: label.to_string(),
                    default: map.get("default").cloned(),
                    options: map.get("options").and_then(Value::as_array).map(|values| {
                        values
                            .iter()
                            .filter_map(Value::as_str)
                            .map(str::to_string)
                            .collect()
                    }),
                })
            })
            .collect::<Result<Vec<_>, String>>()?,
        _ => return Err("settings must be an array".into()),
    };

    let widgets = match object.get("widgets") {
        None => Vec::new(),
        Some(Value::Array(items)) => items
            .iter()
            .map(|entry| {
                let map = entry
                    .as_object()
                    .ok_or_else(|| "widgets entries must be objects".to_string())?;
                let render = text(map.get("render"))
                    .ok_or_else(|| "widgets.render is required".to_string())?;
                if !PLUGIN_RENDERERS.contains(&render) {
                    return Err(format!("widgets.render is not a safe renderer: {}", render));
                }
                let source_value = map.get("source").cloned();
                let map_value = map
                    .get("map")
                    .or_else(|| source_value.as_ref().and_then(|value| value.get("map")));

                Ok(PluginWidgetDef {
                    id: text(map.get("id")).unwrap_or("").to_string(),
                    name: text(map.get("name")).unwrap_or("").to_string(),
                    render: render.to_string(),
                    source: source_value.clone(),
                    map: map_value.and_then(Value::as_object).map(|values| {
                        values
                            .iter()
                            .filter_map(|(key, value)| {
                                value
                                    .as_str()
                                    .map(|text| (key.clone(), Value::String(text.to_string())))
                            })
                            .collect()
                    }),
                })
            })
            .collect::<Result<Vec<_>, String>>()?,
        _ => return Err("widgets must be an array".into()),
    };

    let actions = match object.get("actions") {
        None => Vec::new(),
        Some(Value::Array(items)) => items
            .iter()
            .map(|entry| {
                let map = entry
                    .as_object()
                    .ok_or_else(|| "actions entries must be objects".to_string())?;
                let run = map
                    .get("run")
                    .filter(|value| value.is_object())
                    .cloned()
                    .ok_or_else(|| "actions.run must be an object".to_string())?;
                Ok(PluginActionDef {
                    id: text(map.get("id")).unwrap_or("").to_string(),
                    name: text(map.get("name")).unwrap_or("").to_string(),
                    run,
                })
            })
            .collect::<Result<Vec<_>, String>>()?,
        _ => return Err("actions must be an array".into()),
    };

    Ok(PluginManifest {
        id: id.to_string(),
        name: name.to_string(),
        version: version.to_string(),
        main,
        permissions,
        settings,
        widgets,
        actions,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_no_code_and_code_manifests() {
        let base = serde_json::json!({
            "id": "dev.test.hello", "name": "Hello", "version": "1.2.3", "main": null,
            "permissions": {"network": ["api.example.com", "*.example.org", "wss://stream.example.com:443"]},
            "widgets": [{"id":"value","name":"Value","render":"stat","source":{"http":{"url":"https://api.example.com/value"}}}],
            "actions": [{"id":"refresh","name":"Refresh","run":{"http":{"url":"https://api.example.com/refresh"}}}]
        });
        let parsed = parse_manifest(&base).unwrap();
        assert!(parsed.main.is_none());
        assert_eq!(parsed.permissions.network.len(), 3);
        assert_eq!(parsed.widgets[0].render, "stat");

        let mut code = base.clone();
        code["main"] = serde_json::json!("src/index.ts");
        assert_eq!(
            parse_manifest(&code).unwrap().main.as_deref(),
            Some("src/index.ts")
        );
    }

    #[test]
    fn rejects_unsafe_fields() {
        let base = serde_json::json!({
            "id": "dev.test.hello", "name": "Hello", "version": "1.0.0", "main": null
        });
        let mut bad = base.clone();
        bad["id"] = serde_json::json!("Bad ID");
        assert!(parse_manifest(&bad).is_err());

        let mut bad = base.clone();
        bad["main"] = serde_json::json!("../evil.js");
        assert!(parse_manifest(&bad).is_err());

        let mut bad = base.clone();
        bad["widgets"] = serde_json::json!([{"id":"x","name":"X","render":"html","source":{}}]);
        assert!(parse_manifest(&bad).is_err());

        let mut bad = base.clone();
        bad["permissions"] = serde_json::json!({"network":["ftp://evil.com"]});
        assert!(parse_manifest(&bad).is_err());
    }
}
