//! 256 KB WebSocket asset framing for old iOS Safari.

use std::collections::BTreeMap;

use serde_json::json;

use crate::schema::Layout;

pub const ASSETS_PART_MAX: usize = 256 * 1024;

fn entry_bytes(key: &str, value: &str) -> usize {
    serde_json::to_string(key).map(|s| s.len()).unwrap_or(0)
        + 1
        + serde_json::to_string(value).map(|s| s.len()).unwrap_or(0)
}

pub fn split_assets(
    assets: &BTreeMap<String, String>,
    max: usize,
) -> Vec<BTreeMap<String, String>> {
    let wrapper = serde_json::to_string(&json!({"type":"assets","assets":{}}))
        .unwrap_or_default()
        .len();
    let mut parts: Vec<BTreeMap<String, String>> = Vec::new();
    let mut current = BTreeMap::new();
    let mut content = 0usize;

    for (key, value) in assets {
        let size = entry_bytes(key, value);
        if !current.is_empty() && wrapper + content + size + current.len() > max {
            parts.push(std::mem::take(&mut current));
            content = 0;
        }
        current.insert(key.clone(), value.clone());
        content += size;
    }
    if !current.is_empty() {
        parts.push(current);
    }
    parts
}

pub fn layout_frames(
    layout: &Layout,
    assets: &BTreeMap<String, String>,
    max: usize,
) -> Vec<String> {
    let inline = json!({"type":"layout","layout":layout,"assets":assets});
    let inline_text = inline.to_string();
    if inline_text.len() <= max {
        return vec![inline_text];
    }

    let parts = split_assets(assets, max);
    let mut frames: Vec<String> = parts
        .iter()
        .map(|part| json!({"type":"assets","assets":part}).to_string())
        .collect();
    frames.push(json!({"type":"layout","layout":layout,"assetParts":parts.len()}).to_string());
    frames
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::grid::create_default_layout;
    use serde_json::Value;

    #[test]
    fn inline_small_assets() {
        let mut assets = BTreeMap::new();
        assets.insert("a".into(), "data:image/png;base64,AA".into());
        let frames = layout_frames(&create_default_layout(), &assets, ASSETS_PART_MAX);
        assert_eq!(frames.len(), 1);
        assert!(frames[0].contains("\"type\":\"layout\""));
    }

    #[test]
    fn chunks_large_assets_within_byte_cap() {
        let mut assets = BTreeMap::new();
        for i in 0..300 {
            assets.insert(
                format!("icon-{}", i),
                format!("data:image/png;base64,{}", "A".repeat(2048)),
            );
        }
        let frames = layout_frames(&create_default_layout(), &assets, ASSETS_PART_MAX);
        assert!(frames.len() > 2);
        for frame in frames.iter().take(frames.len() - 1) {
            assert!(frame.len() <= ASSETS_PART_MAX);
        }
        let last: Value = serde_json::from_str(frames.last().unwrap()).unwrap();
        assert_eq!(last["type"], "layout");
        assert_eq!(
            last["assetParts"].as_u64().unwrap() as usize,
            frames.len() - 1
        );
    }

    #[test]
    fn oversized_single_entry_is_alone() {
        let mut assets = BTreeMap::new();
        assets.insert("huge".into(), "x".repeat(ASSETS_PART_MAX + 10));
        assets.insert("small".into(), "y".into());
        let parts = split_assets(&assets, ASSETS_PART_MAX);
        assert_eq!(parts.len(), 2);
        assert!(parts[0].contains_key("huge"));
        assert!(parts[1].contains_key("small"));
    }
}
