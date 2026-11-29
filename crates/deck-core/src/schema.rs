//! Wire schema with exact JSON parity to `packages/shared/src/schema.ts`.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub type SettingsValue = Value;
pub type SettingsMap = BTreeMap<String, SettingsValue>;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    Dark,
    Light,
    Auto,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TileStyle {
    Tint,
    Solid,
    Outline,
    Ios,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Theme {
    pub mode: ThemeMode,
    pub accent: String,
    pub background: String,
    pub tile: String,
    pub text: String,
    pub muted: String,
    pub radius: u32,
    pub gap: u32,
    pub tile_style: TileStyle,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum WidgetKind {
    Clock,
    Cpu,
    Memory,
    Gpu,
    Network,
    Uptime,
    Nowplaying,
    Weather,
    Value,
    Notifications,
    Plugin,
}

pub const PLUGIN_RENDERERS: [&str; 8] = [
    "stat", "gauge", "text", "list", "chart", "image", "status", "card",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PluginRef {
    pub id: String,
    pub widget: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settings: Option<SettingsMap>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub view: Option<PluginView>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PluginView {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ClockOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hour12: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seconds: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_date: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time_zone: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zones: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetricOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chart: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_delta: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_sub: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WeatherOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latitude: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub longitude: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    Open {
        target: String,
    },
    Hotkey {
        keys: String,
    },
    Type {
        text: String,
    },
    Shell {
        command: String,
    },
    Media {
        command: String,
    },
    Volume {
        command: String,
    },
    Page {
        page: String,
    },
    Lock,
    Screenshot {
        #[serde(skip_serializing_if = "Option::is_none")]
        mode: Option<String>,
    },
    Macro {
        steps: Vec<MacroStep>,
    },
    Plugin {
        plugin: String,
        action: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        settings: Option<SettingsMap>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MacroStep {
    pub action: Action,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delay_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ButtonItem {
    pub id: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style: Option<TileStyle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hide_label: Option<bool>,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action: Option<Action>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetItem {
    pub id: String,
    pub widget: WidgetKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style: Option<TileStyle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hide_label: Option<bool>,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clock: Option<ClockOptions>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub metric: Option<MetricOptions>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub weather: Option<WeatherOptions>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub push_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plugin: Option<PluginRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase")]
#[allow(clippy::large_enum_variant)]
pub enum Item {
    Button {
        #[serde(flatten)]
        data: ButtonItem,
    },
    Widget {
        #[serde(flatten)]
        data: WidgetItem,
    },
}

impl Item {
    pub fn id(&self) -> &str {
        match self {
            Item::Button { data } => &data.id,
            Item::Widget { data } => &data.id,
        }
    }

    pub fn rect_parts(&self) -> (i32, i32, i32, i32) {
        match self {
            Item::Button { data } => (data.x, data.y, data.w, data.h),
            Item::Widget { data } => (data.x, data.y, data.w, data.h),
        }
    }

    pub fn button_action(&self) -> Option<&Action> {
        match self {
            Item::Button { data } => data.action.as_ref(),
            Item::Widget { .. } => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub id: String,
    pub name: String,
    pub cols: i32,
    pub rows: i32,
    pub items: Vec<Item>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Layout {
    pub version: u32,
    pub theme: Theme,
    pub pages: Vec<Page>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryStats {
    pub used: u64,
    pub total: u64,
    pub percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GpuStats {
    pub percent: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NetworkStats {
    pub rx_per_sec: f64,
    pub tx_per_sec: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StatsHistory {
    pub cpu: Vec<f64>,
    pub memory: Vec<f64>,
    pub rx_per_sec: Vec<f64>,
    pub tx_per_sec: Vec<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SystemStats {
    pub at: i64,
    pub cpu: f64,
    pub memory: MemoryStats,
    pub gpu: Option<GpuStats>,
    pub network: NetworkStats,
    pub uptime_sec: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub history: Option<StatsHistory>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaState {
    pub title: String,
    pub artist: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album: Option<String>,
    pub playing: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artwork: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artwork_hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub position_sec: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_sec: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app: Option<String>,
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WeatherData {
    pub location_name: String,
    pub latitude: f64,
    pub longitude: f64,
    pub unit: String,
    pub current: WeatherCurrent,
    pub daily: Vec<WeatherDay>,
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WeatherCurrent {
    pub temp: i32,
    pub code: i32,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub humidity: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wind_kph: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct WeatherDay {
    pub date: String,
    pub min: i32,
    pub max: i32,
    pub code: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PushValue {
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sub: Option<String>,
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Notification {
    pub id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub level: Option<String>,
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub id: String,
    pub name: String,
    pub target: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProcessInfo {
    pub pid: u32,
    pub name: String,
    pub cpu: f64,
    pub memory: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum PluginPayload {
    Rendered { render: String, data: Value },
    Failed { error: String },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ServerMessage {
    Assets {
        assets: BTreeMap<String, String>,
    },
    Layout {
        layout: Layout,
        #[serde(skip_serializing_if = "Option::is_none")]
        assets: Option<BTreeMap<String, String>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        asset_parts: Option<usize>,
    },
    Stats {
        stats: SystemStats,
    },
    Media {
        media: Option<MediaState>,
    },
    Weather {
        weather: BTreeMap<String, WeatherData>,
    },
    Pushed {
        values: BTreeMap<String, Option<PushValue>>,
    },
    Notify {
        notification: Notification,
    },
    Processes {
        processes: Vec<ProcessInfo>,
    },
    Plugin {
        items: BTreeMap<String, PluginPayload>,
    },
    Reload,
    Pong,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ActionFrame {
    pub page_id: String,
    pub item_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ControlFrame {
    pub page_id: String,
    pub item_id: String,
    pub control: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct PluginCardActionFrame {
    pub page_id: String,
    pub item_id: String,
    pub action: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub args: Option<SettingsMap>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct ProcessesFrame {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sort: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct PingFrame {}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ClientMessage {
    Action(ActionFrame),
    Control(ControlFrame),
    #[serde(rename = "plugin-card-action")]
    PluginCardAction(PluginCardActionFrame),
    Processes(ProcessesFrame),
    Ping(PingFrame),
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn client_message_rejects_inline_action() {
        let json = r#"{"type":"action","pageId":"home","itemId":"lock","action":{"type":"shell","command":"calc"}}"#;
        assert!(serde_json::from_str::<ClientMessage>(json).is_err());
    }

    #[test]
    fn client_message_accepts_reference_only_frames() {
        let action: ClientMessage =
            serde_json::from_str(r#"{"type":"action","pageId":"home","itemId":"lock"}"#).unwrap();
        assert!(matches!(action, ClientMessage::Action(_)));

        let card: ClientMessage = serde_json::from_str(
            r#"{"type":"plugin-card-action","pageId":"home","itemId":"card","action":"play"}"#,
        )
        .unwrap();
        assert!(matches!(card, ClientMessage::PluginCardAction(_)));

        let ping: ClientMessage = serde_json::from_str(r#"{"type":"ping"}"#).unwrap();
        assert!(matches!(ping, ClientMessage::Ping(_)));
    }

    #[test]
    fn server_message_wire_shape_matches_typescript() {
        let message = ServerMessage::Layout {
            layout: Layout {
                version: 1,
                theme: Theme {
                    mode: ThemeMode::Dark,
                    accent: "#4f8cff".into(),
                    background: "#0b0f14".into(),
                    tile: "#161c24".into(),
                    text: "#e8eef7".into(),
                    muted: "#8b98a9".into(),
                    radius: 16,
                    gap: 8,
                    tile_style: TileStyle::Tint,
                    preset: None,
                },
                pages: vec![],
            },
            assets: None,
            asset_parts: None,
        };
        let json = serde_json::to_string(&message).unwrap();
        assert!(json.contains("\"type\":\"layout\""));
        assert!(json.contains("\"tileStyle\":\"tint\""));
        assert!(!json.contains("\"assetParts\""));
    }

    #[test]
    fn plugin_action_round_trips() {
        let action = Action::Plugin {
            plugin: "dev.me.obs".into(),
            action: "toggle".into(),
            settings: None,
        };
        let json = serde_json::to_string(&action).unwrap();
        assert!(json.contains("\"type\":\"plugin\""));
        let parsed: Action = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, action);
    }
}
