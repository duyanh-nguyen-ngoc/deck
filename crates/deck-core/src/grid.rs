//! Pure grid geometry, layout validation and the default starter deck.

use crate::schema::{
    Action, ButtonItem, Item, Layout, Page, Theme, ThemeMode, TileStyle, WidgetItem, WidgetKind,
};
use crate::schema::{ClockOptions, MetricOptions};

pub const DEFAULT_COLS: i32 = 5;
pub const DEFAULT_ROWS: i32 = 3;
pub const MIN_COLS: i32 = 2;
pub const MAX_COLS: i32 = 10;
pub const MIN_ROWS: i32 = 2;
pub const MAX_ROWS: i32 = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

pub fn rects_overlap(a: Rect, b: Rect) -> bool {
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

pub fn fits_in_grid(rect: Rect, cols: i32, rows: i32) -> bool {
    rect.x >= 0
        && rect.y >= 0
        && rect.w >= 1
        && rect.h >= 1
        && rect.x + rect.w <= cols
        && rect.y + rect.h <= rows
}

pub fn find_first_fit(items: &[Rect], w: i32, h: i32, cols: i32, rows: i32) -> Option<(i32, i32)> {
    if w < 1 || h < 1 || w > cols || h > rows {
        return None;
    }

    for y in 0..=rows - h {
        for x in 0..=cols - w {
            let candidate = Rect { x, y, w, h };
            if !items.iter().any(|item| rects_overlap(*item, candidate)) {
                return Some((x, y));
            }
        }
    }
    None
}

pub fn default_theme() -> Theme {
    Theme {
        mode: ThemeMode::Dark,
        accent: "#4f8cff".into(),
        background: "#0b0f14".into(),
        tile: "#161c24".into(),
        text: "#e8eef7".into(),
        muted: "#8b98a9".into(),
        radius: 16,
        gap: 8,
        tile_style: TileStyle::Tint,
        preset: Some("dark".into()),
    }
}

fn button(
    id: &str,
    label: &str,
    icon: Option<&str>,
    x: i32,
    y: i32,
    action: Option<Action>,
) -> Item {
    Item::Button {
        data: ButtonItem {
            id: id.into(),
            label: label.into(),
            icon: icon.map(str::to_string),
            color: None,
            style: None,
            hide_label: None,
            x,
            y,
            w: 1,
            h: 1,
            action,
        },
    }
}

fn widget(id: &str, widget: WidgetKind, x: i32, y: i32, w: i32, h: i32) -> Item {
    Item::Widget {
        data: WidgetItem {
            id: id.into(),
            widget,
            color: None,
            style: None,
            hide_label: None,
            x,
            y,
            w,
            h,
            clock: if widget == WidgetKind::Clock {
                Some(ClockOptions {
                    style: Some("digital".into()),
                    hour12: Some(false),
                    seconds: Some(false),
                    show_date: Some(true),
                    time_zone: None,
                    zones: None,
                    label: None,
                })
            } else {
                None
            },
            metric: if widget == WidgetKind::Cpu || widget == WidgetKind::Memory {
                Some(MetricOptions {
                    chart: Some("ring".into()),
                    window: None,
                    show_delta: None,
                    show_sub: None,
                })
            } else {
                None
            },
            weather: None,
            push_key: None,
            label: None,
            plugin: None,
        },
    }
}

pub fn create_default_layout() -> Layout {
    Layout {
        version: 1,
        theme: default_theme(),
        pages: vec![
            Page {
                id: "home".into(),
                name: "Home".into(),
                cols: DEFAULT_COLS,
                rows: DEFAULT_ROWS,
                items: vec![
                    widget("clock", WidgetKind::Clock, 0, 0, 2, 1),
                    widget("cpu", WidgetKind::Cpu, 2, 0, 1, 1),
                    widget("memory", WidgetKind::Memory, 3, 0, 1, 1),
                    button("lock", "Lock PC", Some("lock"), 4, 0, Some(Action::Lock)),
                    Item::Widget {
                        data: WidgetItem {
                            id: "nowplaying".into(),
                            widget: WidgetKind::Nowplaying,
                            color: None,
                            style: None,
                            hide_label: None,
                            x: 0,
                            y: 1,
                            w: 3,
                            h: 2,
                            clock: None,
                            metric: None,
                            weather: None,
                            push_key: None,
                            label: None,
                            plugin: None,
                        },
                    },
                    button(
                        "volume-down",
                        "Vol -",
                        Some("volume-down"),
                        3,
                        1,
                        Some(Action::Volume {
                            command: "down".into(),
                        }),
                    ),
                    button(
                        "mute",
                        "Mute",
                        Some("volume-mute"),
                        4,
                        1,
                        Some(Action::Volume {
                            command: "mute".into(),
                        }),
                    ),
                    button(
                        "volume-up",
                        "Vol +",
                        Some("volume-up"),
                        3,
                        2,
                        Some(Action::Volume {
                            command: "up".into(),
                        }),
                    ),
                    button(
                        "screenshot",
                        "Screenshot",
                        Some("camera"),
                        4,
                        2,
                        Some(Action::Screenshot {
                            mode: Some("region".into()),
                        }),
                    ),
                ],
            },
            Page {
                id: "shortcuts".into(),
                name: "Shortcuts".into(),
                cols: DEFAULT_COLS,
                rows: DEFAULT_ROWS,
                items: vec![
                    button(
                        "playpause",
                        "Play",
                        Some("play"),
                        0,
                        0,
                        Some(Action::Media {
                            command: "playpause".into(),
                        }),
                    ),
                    button(
                        "next",
                        "Next",
                        Some("next"),
                        1,
                        0,
                        Some(Action::Media {
                            command: "next".into(),
                        }),
                    ),
                    button(
                        "previous",
                        "Prev",
                        Some("previous"),
                        2,
                        0,
                        Some(Action::Media {
                            command: "previous".into(),
                        }),
                    ),
                    button(
                        "copy",
                        "Copy",
                        Some("copy"),
                        3,
                        0,
                        Some(Action::Hotkey {
                            keys: "ctrl+c".into(),
                        }),
                    ),
                    button(
                        "paste",
                        "Paste",
                        Some("paste"),
                        4,
                        0,
                        Some(Action::Hotkey {
                            keys: "ctrl+v".into(),
                        }),
                    ),
                    button(
                        "task-manager",
                        "Task Mgr",
                        Some("activity"),
                        0,
                        1,
                        Some(Action::Hotkey {
                            keys: "ctrl+shift+escape".into(),
                        }),
                    ),
                ],
            },
        ],
    }
}

fn clamp_int(value: Option<i64>, min: i32, max: i32, fallback: i32) -> i32 {
    match value {
        Some(value) => value.clamp(min as i64, max as i64) as i32,
        None => fallback,
    }
}

fn as_string(value: Option<&serde_json::Value>) -> Option<String> {
    match value {
        Some(serde_json::Value::String(text)) if !text.is_empty() => Some(text.clone()),
        _ => None,
    }
}

/// Validates a raw JSON layout and normalizes recoverable problems.
pub fn validate_layout(raw: &serde_json::Value) -> Result<Layout, String> {
    let object = raw
        .as_object()
        .ok_or_else(|| "layout must be an object".to_string())?;

    let version = object.get("version").and_then(|v| v.as_u64()).unwrap_or(1);
    if version != 1 {
        return Err(format!("unsupported layout version: {}", version));
    }

    let pages_value = object
        .get("pages")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "layout.pages must be an array".to_string())?;
    if pages_value.is_empty() {
        return Err("layout.pages must contain at least one page".into());
    }

    let theme = match object.get("theme") {
        Some(serde_json::Value::Object(map)) => Theme {
            mode: match as_string(map.get("mode")).as_deref() {
                Some("light") => ThemeMode::Light,
                Some("auto") => ThemeMode::Auto,
                _ => ThemeMode::Dark,
            },
            accent: as_string(map.get("accent")).unwrap_or_else(|| "#4f8cff".into()),
            background: as_string(map.get("background")).unwrap_or_else(|| "#0b0f14".into()),
            tile: as_string(map.get("tile")).unwrap_or_else(|| "#161c24".into()),
            text: as_string(map.get("text")).unwrap_or_else(|| "#e8eef7".into()),
            muted: as_string(map.get("muted")).unwrap_or_else(|| "#8b98a9".into()),
            radius: clamp_int(map.get("radius").and_then(|v| v.as_i64()), 0, 64, 16) as u32,
            gap: clamp_int(map.get("gap").and_then(|v| v.as_i64()), 0, 48, 8) as u32,
            tile_style: match as_string(map.get("tileStyle")).as_deref() {
                Some("solid") => TileStyle::Solid,
                Some("outline") => TileStyle::Outline,
                Some("ios") => TileStyle::Ios,
                _ => TileStyle::Tint,
            },
            preset: as_string(map.get("preset")),
        },
        _ => default_theme(),
    };

    let mut pages = Vec::new();
    let mut page_ids: Vec<String> = Vec::new();

    for (index, raw_page) in pages_value.iter().enumerate() {
        let map = raw_page
            .as_object()
            .ok_or_else(|| format!("page {} must be an object", index))?;
        let cols = clamp_int(
            map.get("cols").and_then(|v| v.as_i64()),
            MIN_COLS,
            MAX_COLS,
            DEFAULT_COLS,
        );
        let rows = clamp_int(
            map.get("rows").and_then(|v| v.as_i64()),
            MIN_ROWS,
            MAX_ROWS,
            DEFAULT_ROWS,
        );
        let id = unique_id(
            as_string(map.get("id")).unwrap_or_else(|| format!("page-{}", index + 1)),
            &page_ids,
        );
        page_ids.push(id.clone());

        let raw_items = map
            .get("items")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        let mut items: Vec<Item> = Vec::new();
        let mut item_ids: Vec<String> = Vec::new();

        for (item_index, raw_item) in raw_items.iter().enumerate() {
            let item_map = raw_item
                .as_object()
                .ok_or_else(|| format!("page item {} must be an object", item_index))?;
            let item_id = unique_id(
                as_string(item_map.get("id")).unwrap_or_else(|| format!("item-{}", item_index + 1)),
                &item_ids,
            );
            let w = clamp_int(item_map.get("w").and_then(|v| v.as_i64()), 1, cols, 1);
            let h = clamp_int(item_map.get("h").and_then(|v| v.as_i64()), 1, rows, 1);

            let rects: Vec<Rect> = items
                .iter()
                .map(|item| {
                    let (x, y, w, h) = item.rect_parts();
                    Rect { x, y, w, h }
                })
                .collect();

            let mut x = item_map.get("x").and_then(|v| v.as_i64()).unwrap_or(-1) as i32;
            let mut y = item_map.get("y").and_then(|v| v.as_i64()).unwrap_or(-1) as i32;
            let candidate = Rect { x, y, w, h };
            if !fits_in_grid(candidate, cols, rows)
                || rects.iter().any(|other| rects_overlap(*other, candidate))
            {
                match find_first_fit(&rects, w, h, cols, rows) {
                    Some((fit_x, fit_y)) => {
                        x = fit_x;
                        y = fit_y;
                    }
                    None => continue,
                }
            }

            let kind = as_string(item_map.get("kind")).unwrap_or_default();
            let item = match kind.as_str() {
                "button" => {
                    let action = match item_map.get("action") {
                        Some(value) if !value.is_null() => {
                            Some(serde_json::from_value::<Action>(value.clone()).map_err(
                                |error| format!("item {} has invalid action: {}", item_id, error),
                            )?)
                        }
                        _ => None,
                    };
                    Item::Button {
                        data: ButtonItem {
                            id: item_id.clone(),
                            label: as_string(item_map.get("label"))
                                .unwrap_or_else(|| item_id.clone()),
                            icon: as_string(item_map.get("icon")),
                            color: as_string(item_map.get("color")),
                            style: parse_style(item_map.get("style")),
                            hide_label: item_map.get("hideLabel").and_then(|v| v.as_bool()),
                            x,
                            y,
                            w,
                            h,
                            action,
                        },
                    }
                }
                "widget" => {
                    let widget_name = as_string(item_map.get("widget"))
                        .ok_or_else(|| format!("item {} has unknown widget", item_id))?;
                    let widget = parse_widget_kind(&widget_name).ok_or_else(|| {
                        format!("item {} has unknown widget: {}", item_id, widget_name)
                    })?;
                    Item::Widget {
                        data: WidgetItem {
                            id: item_id.clone(),
                            widget,
                            color: as_string(item_map.get("color")),
                            style: parse_style(item_map.get("style")),
                            hide_label: item_map.get("hideLabel").and_then(|v| v.as_bool()),
                            x,
                            y,
                            w,
                            h,
                            clock: item_map
                                .get("clock")
                                .and_then(|v| serde_json::from_value(v.clone()).ok()),
                            metric: item_map
                                .get("metric")
                                .and_then(|v| serde_json::from_value(v.clone()).ok()),
                            weather: item_map
                                .get("weather")
                                .and_then(|v| serde_json::from_value(v.clone()).ok()),
                            push_key: as_string(item_map.get("pushKey")),
                            label: as_string(item_map.get("label")),
                            plugin: item_map
                                .get("plugin")
                                .and_then(|v| serde_json::from_value(v.clone()).ok()),
                        },
                    }
                }
                _ => {
                    return Err(format!(
                        "page item {} has unknown kind: {}",
                        item_index, kind
                    ))
                }
            };

            item_ids.push(item_id);
            items.push(item);
        }

        pages.push(Page {
            id,
            name: as_string(map.get("name")).unwrap_or_else(|| format!("Page {}", index + 1)),
            cols,
            rows,
            items,
        });
    }

    Ok(Layout {
        version: 1,
        theme,
        pages,
    })
}

fn unique_id(candidate: String, used: &[String]) -> String {
    if !used.contains(&candidate) {
        return candidate;
    }
    let mut suffix = 2;
    loop {
        let next = format!("{}-{}", candidate, suffix);
        if !used.contains(&next) {
            return next;
        }
        suffix += 1;
    }
}

fn parse_style(value: Option<&serde_json::Value>) -> Option<TileStyle> {
    match as_string(value).as_deref() {
        Some("solid") => Some(TileStyle::Solid),
        Some("outline") => Some(TileStyle::Outline),
        Some("ios") => Some(TileStyle::Ios),
        Some("tint") => Some(TileStyle::Tint),
        _ => None,
    }
}

fn parse_widget_kind(value: &str) -> Option<WidgetKind> {
    match value {
        "clock" => Some(WidgetKind::Clock),
        "cpu" => Some(WidgetKind::Cpu),
        "memory" => Some(WidgetKind::Memory),
        "gpu" => Some(WidgetKind::Gpu),
        "network" => Some(WidgetKind::Network),
        "uptime" => Some(WidgetKind::Uptime),
        "nowplaying" => Some(WidgetKind::Nowplaying),
        "weather" => Some(WidgetKind::Weather),
        "value" => Some(WidgetKind::Value),
        "notifications" => Some(WidgetKind::Notifications),
        "plugin" => Some(WidgetKind::Plugin),
        _ => None,
    }
}

/// Re-fits a page into a new grid size while preserving as many tiles as possible.
pub fn reflow_page(page: &Page, cols: i32, rows: i32) -> Page {
    let cols = cols.clamp(MIN_COLS, MAX_COLS);
    let rows = rows.clamp(MIN_ROWS, MAX_ROWS);
    let mut items: Vec<Item> = Vec::new();

    for source in &page.items {
        let (x, y, source_w, source_h) = source.rect_parts();
        let w = source_w.min(cols);
        let h = source_h.min(rows);
        let rects: Vec<Rect> = items
            .iter()
            .map(|item| {
                let (x, y, w, h) = item.rect_parts();
                Rect { x, y, w, h }
            })
            .collect();
        let candidate = Rect { x, y, w, h };

        let position = if fits_in_grid(candidate, cols, rows)
            && !rects.iter().any(|other| rects_overlap(*other, candidate))
        {
            Some((x, y, w, h))
        } else {
            match find_first_fit(&rects, w, h, cols, rows) {
                Some((fit_x, fit_y)) => Some((fit_x, fit_y, w, h)),
                None => find_first_fit(&rects, 1, 1, cols, rows)
                    .map(|(fit_x, fit_y)| (fit_x, fit_y, 1, 1)),
            }
        };

        if let Some((final_x, final_y, final_w, final_h)) = position {
            let mut item = source.clone();
            match &mut item {
                Item::Button { data } => {
                    data.x = final_x;
                    data.y = final_y;
                    data.w = final_w;
                    data.h = final_h;
                }
                Item::Widget { data } => {
                    data.x = final_x;
                    data.y = final_y;
                    data.w = final_w;
                    data.h = final_h;
                }
            }
            items.push(item);
        }
    }

    Page {
        id: page.id.clone(),
        name: page.name.clone(),
        cols,
        rows,
        items,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn overlap_and_bounds() {
        assert!(!rects_overlap(
            Rect {
                x: 0,
                y: 0,
                w: 1,
                h: 1
            },
            Rect {
                x: 1,
                y: 0,
                w: 1,
                h: 1
            }
        ));
        assert!(rects_overlap(
            Rect {
                x: 0,
                y: 0,
                w: 2,
                h: 2
            },
            Rect {
                x: 1,
                y: 1,
                w: 1,
                h: 1
            }
        ));
        assert!(fits_in_grid(
            Rect {
                x: 4,
                y: 2,
                w: 1,
                h: 1
            },
            5,
            3
        ));
        assert!(!fits_in_grid(
            Rect {
                x: 5,
                y: 0,
                w: 1,
                h: 1
            },
            5,
            3
        ));
    }

    #[test]
    fn first_fit_and_reflow() {
        let occupied = vec![
            Rect {
                x: 0,
                y: 0,
                w: 1,
                h: 1,
            },
            Rect {
                x: 1,
                y: 0,
                w: 1,
                h: 1,
            },
        ];
        assert_eq!(find_first_fit(&occupied, 1, 1, 5, 3), Some((2, 0)));
        assert_eq!(find_first_fit(&occupied, 3, 3, 2, 2), None);

        let layout = create_default_layout();
        let page = &layout.pages[0];
        let reflowed = reflow_page(page, 4, 4);
        assert_eq!(reflowed.items.len(), page.items.len());
        let rects: Vec<Rect> = reflowed
            .items
            .iter()
            .map(|item| {
                let (x, y, w, h) = item.rect_parts();
                Rect { x, y, w, h }
            })
            .collect();
        for (i, a) in rects.iter().enumerate() {
            assert!(fits_in_grid(*a, 4, 4));
            for b in rects.iter().skip(i + 1) {
                assert!(!rects_overlap(*a, *b));
            }
        }
    }

    #[test]
    fn validate_default_layout_and_reject_bad_action() {
        let layout = create_default_layout();
        let value = serde_json::to_value(&layout).unwrap();
        assert_eq!(validate_layout(&value).unwrap(), layout);

        let mut bad = value.clone();
        let item = bad["pages"][0]["items"][3]["action"]
            .as_object_mut()
            .unwrap();
        item.insert("type".into(), json!("exec"));
        assert!(validate_layout(&bad).is_err());
    }

    #[test]
    fn auto_places_items_without_coordinates() {
        let raw = json!({
            "version": 1,
            "theme": {},
            "pages": [{
                "id": "home", "name": "Home", "cols": 3, "rows": 2,
                "items": [
                    {"id": "a", "kind": "button", "label": "A", "w": 1, "h": 1},
                    {"id": "b", "kind": "button", "label": "B", "w": 1, "h": 1}
                ]
            }]
        });
        let layout = validate_layout(&raw).unwrap();
        let (ax, ay, _, _) = layout.pages[0].items[0].rect_parts();
        let (bx, by, _, _) = layout.pages[0].items[1].rect_parts();
        assert_eq!((ax, ay), (0, 0));
        assert_eq!((bx, by), (1, 0));
    }
}
