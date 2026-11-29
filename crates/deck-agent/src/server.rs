//! Axum HTTP + WebSocket server with exact wire parity to the TypeScript agent.

use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::ws::{WebSocket, WebSocketUpgrade};
use axum::extract::{FromRequestParts, Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, Request, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use deck_core::config::ConfigStore;
use deck_core::guard::{self, RequestHeaders, LOCAL_NAMES};
use deck_core::pairing::{cookie_header, DeviceSummary, PairingService};
use deck_core::plugins::store::PluginStore;
use deck_core::ratelimit::PinRateLimiter;
use deck_core::schema::{ClientMessage, Layout, ServerMessage};
use deck_core::webhooks::WebhookStore;
use deck_core::ws_frames::{layout_frames, ASSETS_PART_MAX};
use futures_util::{SinkExt, StreamExt};
use rust_embed::RustEmbed;
use serde_json::{json, Value};
use tokio::sync::{broadcast, RwLock};

use crate::actions::{ActionRunner, NoopActionSink};
use crate::platform::win32::Win32Platform;
use crate::platform::{Platform, VolumeChange};
use crate::plugins::runtime::PluginRuntime;
use crate::stats::StatsService;
use crate::weather::WeatherService;

#[derive(RustEmbed)]
#[folder = "../../apps/deck/dist"]
struct DeckAssets;

#[derive(RustEmbed)]
#[folder = "../../apps/manage/dist"]
struct ManageAssets;

#[derive(Debug, Clone, PartialEq)]
pub enum ExecutedEvent {
    Action(String),
    Control(String),
    PluginCardAction(String),
}

pub struct AppState {
    pub port: u16,
    pub config: ConfigStore,
    pub pairing: tokio::sync::Mutex<PairingService>,
    pub limiter: tokio::sync::Mutex<PinRateLimiter>,
    pub webhooks: tokio::sync::Mutex<WebhookStore>,
    pub layout: RwLock<Layout>,
    pub events: broadcast::Sender<String>,
    pub executed: tokio::sync::Mutex<Vec<ExecutedEvent>>,
    pub weather: WeatherService,
    pub platform: Arc<dyn Platform>,
    pub action_runner: Arc<ActionRunner>,
    pub stats: tokio::sync::Mutex<StatsService>,
    pub plugin_store: Arc<PluginStore>,
    pub plugin_runtime: Arc<PluginRuntime>,
}

impl AppState {
    pub fn new(data_dir: PathBuf, port: u16) -> Self {
        Self::new_with_platform(data_dir, port, Arc::new(Win32Platform))
    }

    pub fn new_with_platform(data_dir: PathBuf, port: u16, platform: Arc<dyn Platform>) -> Self {
        let config = ConfigStore::new(data_dir.clone());
        let layout = config.load_layout();
        let (events, _) = broadcast::channel(128);
        let action_runner = Arc::new(ActionRunner::new(
            platform.clone(),
            Arc::new(NoopActionSink),
        ));
        let plugin_store = Arc::new(PluginStore::new(data_dir.clone()));

        Self {
            port,
            config,
            pairing: tokio::sync::Mutex::new(PairingService::new(&data_dir)),
            limiter: tokio::sync::Mutex::new(PinRateLimiter::default_limits()),
            webhooks: tokio::sync::Mutex::new(WebhookStore::new(&data_dir)),
            layout: RwLock::new(layout),
            events,
            executed: tokio::sync::Mutex::new(Vec::new()),
            weather: WeatherService::new(),
            platform,
            action_runner,
            stats: tokio::sync::Mutex::new(StatsService::new()),
            plugin_store: plugin_store.clone(),
            plugin_runtime: Arc::new(PluginRuntime::new(plugin_store)),
        }
    }

    fn local_error(&self, method: &str, headers: &HeaderMap) -> Option<String> {
        let mut converted = RequestHeaders::default();
        for (key, value) in headers.iter() {
            if let Ok(text) = value.to_str() {
                converted.insert(key.as_str(), text);
            }
        }
        let allowed: Vec<String> = LOCAL_NAMES.iter().map(|name| name.to_string()).collect();
        guard::local_request_error(self.port, method, &converted, &allowed)
    }

    fn deny(&self, method: &str, headers: &HeaderMap) -> Option<Response> {
        self.local_error(method, headers)
            .map(|message| StatusCode::FORBIDDEN.into_response().wrap_body(message))
    }

    fn broadcast(&self, message: ServerMessage) {
        if let Ok(text) = serde_json::to_string(&message) {
            let _ = self.events.send(text);
        }
    }
}

// Small helper so guard failures still explain why they were rejected.
trait WithBody {
    fn wrap_body(self, body: String) -> Response;
}

impl WithBody for Response {
    fn wrap_body(mut self, body: String) -> Response {
        *self.body_mut() = Body::from(body);
        self
    }
}

fn bad_request(message: &str) -> Response {
    Response::builder()
        .status(StatusCode::BAD_REQUEST)
        .body(Body::from(message.to_string()))
        .unwrap()
}

pub fn app(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/", get(deck_static))
        .route("/{*path}", get(deck_static))
        .route("/manage", get(manage_static))
        .route("/manage/", get(manage_static))
        .route("/manage/{*path}", get(manage_static))
        .route("/api/pair", post(pair))
        .route("/ws", get(ws_handler))
        .route("/api/push/{key}", post(push_value))
        .route("/api/notify", post(notify))
        .route("/api/hello", get(hello))
        .route("/api/layout", get(get_layout).put(put_layout))
        .route("/api/layout/undo", post(undo_layout))
        .route("/api/devices", get(list_devices))
        .route("/api/devices/{id}", delete(revoke_device))
        .route("/api/pair/pin", post(rotate_pin))
        .route("/api/webhooks", get(list_webhooks).post(create_webhook))
        .route("/api/webhooks/{key}", delete(delete_webhook))
        .route("/api/apps", get(list_apps))
        .route("/api/apps/icon", get(app_icon))
        .route("/api/weather", get(get_weather))
        .route("/api/weather/geocode", get(geocode))
        .route("/api/plugins", get(list_plugins).post(install_plugin))
        .route("/api/plugins/{id}", delete(delete_plugin))
        .route("/api/plugins/{id}/grant", post(plugin_grant))
        .route("/api/plugins/{id}/enabled", post(plugin_enabled))
        .route("/api/plugins/{id}/settings", put(plugin_settings))
        .route("/api/plugins/{id}/logs", get(plugin_logs))
        .route("/api/plugins/{id}/restart", post(plugin_control))
        .route("/api/plugins/{id}/stop", post(plugin_control))
        .with_state(state)
}

async fn list_plugins(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if let Some(denied) = state.deny("GET", &headers) {
        return denied;
    }
    Json(state.plugin_store.list()).into_response()
}

async fn install_plugin(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if let Some(denied) = state.deny("POST", &headers) {
        return denied;
    }
    let source = body
        .get("source")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let path = std::path::PathBuf::from(&source);
    let result = if path.exists() {
        state.plugin_store.install_from_local(&path)
    } else {
        let owner_repo = source
            .trim_start_matches("https://github.com/")
            .trim_end_matches('/');
        let fetch = |url: &str| {
            let client = reqwest::blocking::Client::new();
            client.get(url).send().ok()?.text().ok()
        };
        state.plugin_store.install_from_github(owner_repo, fetch)
    };

    match result {
        Ok(state) => Json(state).into_response(),
        Err(error) => bad_request(&error),
    }
}

async fn delete_plugin(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    if let Some(denied) = state.deny("DELETE", &headers) {
        return denied;
    }
    let removed = state.plugin_store.remove(&id);
    Json(json!({"removed": removed})).into_response()
}

async fn plugin_grant(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if let Some(denied) = state.deny("POST", &headers) {
        return denied;
    }
    let permissions = match serde_json::from_value::<deck_core::plugins::manifest::PluginPermissions>(
        body.get("permissions").cloned().unwrap_or(Value::Null),
    ) {
        Ok(permissions) => permissions,
        Err(error) => return bad_request(&error.to_string()),
    };
    match state.plugin_store.grant(&id, permissions) {
        Some(state) => Json(state).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn plugin_enabled(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if let Some(denied) = state.deny("POST", &headers) {
        return denied;
    }
    match state.plugin_store.set_enabled(
        &id,
        body.get("enabled")
            .and_then(Value::as_bool)
            .unwrap_or(false),
    ) {
        Some(state) => Json(state).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn plugin_settings(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if let Some(denied) = state.deny("PUT", &headers) {
        return denied;
    }
    let settings = body
        .as_object()
        .map(|map| {
            map.iter()
                .filter_map(|(key, value)| match value {
                    Value::String(text) => Some((key.clone(), Value::String(text.clone()))),
                    Value::Number(number) => Some((key.clone(), Value::Number(number.clone()))),
                    Value::Bool(flag) => Some((key.clone(), Value::Bool(*flag))),
                    _ => None,
                })
                .collect()
        })
        .unwrap_or_default();
    match state.plugin_store.set_settings(&id, settings) {
        Some(state) => Json(state).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn plugin_logs(
    State(_state): State<Arc<AppState>>,
    Path(_id): Path<String>,
    headers: HeaderMap,
) -> Response {
    if let Some(denied) = _state.deny("GET", &headers) {
        return denied;
    }
    Json(json!({"lines": []})).into_response()
}

async fn plugin_control(
    State(_state): State<Arc<AppState>>,
    Path(_id): Path<String>,
    headers: HeaderMap,
) -> Response {
    if let Some(denied) = _state.deny("POST", &headers) {
        return denied;
    }
    StatusCode::NO_CONTENT.into_response()
}

async fn serve_embedded(
    assets: impl Fn(&str) -> Option<rust_embed::EmbeddedFile>,
    key: &str,
) -> Response {
    let fallback = if key.contains("index.html") || !key.contains('.') {
        "index.html"
    } else {
        key
    };
    match assets(fallback) {
        Some(file) => {
            let mime = mime_guess::from_path(fallback).first_or_text_plain();
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime.to_string())
                .body(Body::from(file.data.into_owned()))
                .unwrap()
        }
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn deck_static(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    serve_embedded(DeckAssets::get, path).await
}

async fn manage_static(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    uri: Uri,
) -> Response {
    if let Some(denied) = state.deny("GET", &headers) {
        return denied;
    }
    let path = uri
        .path()
        .strip_prefix("/manage")
        .unwrap_or(uri.path())
        .trim_start_matches('/');
    serve_embedded(ManageAssets::get, path).await
}

async fn hello(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if let Some(denied) = state.deny("GET", &headers) {
        return denied;
    }
    let pin = state.pairing.lock().await.get_pin().to_string();
    let info = crate::net::get_lan_addresses();
    let (base, pairing_url) = crate::net::phone_urls(state.port, &pin, &info);
    Json(json!({
        "version": env!("CARGO_PKG_VERSION"),
        "port": state.port,
        "lanUrls": {"base": base, "pairingUrl": pairing_url},
        "pin": pin
    }))
    .into_response()
}

async fn pair(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(payload): Json<Value>,
) -> Response {
    let ip = headers
        .get("x-forwarded-for")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("local-ip")
        .to_string();
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;

    let allowed = state.limiter.lock().await.check(&ip, now).allowed;
    if !allowed {
        let retry = state
            .limiter
            .lock()
            .await
            .check(&ip, now)
            .retry_after_sec
            .unwrap_or(60);
        return Response::builder()
            .status(StatusCode::TOO_MANY_REQUESTS)
            .header(header::RETRY_AFTER, retry.to_string())
            .body(Body::from("Too Many Requests"))
            .unwrap();
    }

    let pin = payload
        .get("pin")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let name = payload
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("Phone")
        .to_string();
    let result = {
        let service = state.pairing.lock().await;
        service.pair(&pin, &name)
    };

    match result {
        Some((token, device)) => {
            state.limiter.lock().await.record_success(&ip);
            let mut response_headers = HeaderMap::new();
            if let Ok(value) = HeaderValue::from_str(&cookie_header(&token)) {
                response_headers.insert(header::SET_COOKIE, value);
            }
            (
                response_headers,
                Json(json!({"device": DeviceSummary::from(&device)})),
            )
                .into_response()
        }
        None => {
            let rotate = state.limiter.lock().await.record_failure(&ip, now);
            if rotate {
                state.pairing.lock().await.rotate_pin();
            }
            StatusCode::UNAUTHORIZED.into_response()
        }
    }
}

async fn ws_handler(State(state): State<Arc<AppState>>, request: Request<Body>) -> Response {
    let (mut parts, _body) = request.into_parts();
    let headers = parts.headers.clone();

    let origin = headers
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok());
    let host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok());
    let allowed = crate::net::phone_allowed_names(&[], &crate::net::get_lan_addresses());

    if !guard::ws_origin_allowed(origin, host, state.port, &allowed) {
        return StatusCode::FORBIDDEN.into_response();
    }

    let cookie = headers
        .get(header::COOKIE)
        .and_then(|value| value.to_str().ok());
    let authenticated = state
        .pairing
        .lock()
        .await
        .authenticate_cookie(cookie)
        .is_some();
    if !authenticated {
        return StatusCode::UNAUTHORIZED.into_response();
    }

    match WebSocketUpgrade::from_request_parts(&mut parts, &state).await {
        Ok(ws) => ws.on_upgrade(move |socket| ws_socket(socket, state)),
        Err(_) => StatusCode::BAD_REQUEST.into_response(),
    }
}

async fn ws_socket(socket: WebSocket, state: Arc<AppState>) {
    let (mut sender, mut receiver) = socket.split();
    let mut events = state.events.subscribe();

    let layout = state.layout.read().await.clone();
    for frame in layout_frames(&layout, &BTreeMap::new(), ASSETS_PART_MAX) {
        if sender
            .send(axum::extract::ws::Message::Text(frame.into()))
            .await
            .is_err()
        {
            return;
        }
    }

    loop {
        tokio::select! {
            incoming = receiver.next() => {
                match incoming {
                    Some(Ok(axum::extract::ws::Message::Text(text))) => {
                        handle_client_frame(&state, &text).await;
                    }
                    Some(Ok(axum::extract::ws::Message::Ping(data))) => {
                        let _ = sender.send(axum::extract::ws::Message::Pong(data)).await;
                    }
                    Some(Err(_)) | None => break,
                    _ => {}
                }
            }
            event = events.recv() => {
                match event {
                    Ok(text) => {
                        if sender.send(axum::extract::ws::Message::Text(text.into())).await.is_err() {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(_) => break,
                }
            }
        }
    }
}

async fn handle_client_frame(state: &Arc<AppState>, text: &str) {
    let message: ClientMessage = match serde_json::from_str(text) {
        Ok(message) => message,
        Err(_) => return,
    };

    match message {
        ClientMessage::Ping(_) => {
            let _ = state
                .events
                .send(serde_json::to_string(&ServerMessage::Pong).unwrap_or_default());
        }
        ClientMessage::Action(frame) => {
            let page = state
                .layout
                .read()
                .await
                .pages
                .iter()
                .find(|p| p.id == frame.page_id)
                .cloned();
            if let Some(page) = page {
                if let Some(item) = page.items.iter().find(|item| item.id() == frame.item_id) {
                    if let Some(action) = item.button_action() {
                        state.executed.lock().await.push(ExecutedEvent::Action(
                            serde_json::to_string(action).unwrap_or_default(),
                        ));
                        let runner = state.action_runner.clone();
                        let owned = action.clone();
                        tokio::spawn(async move {
                            let _ = runner.run(&owned, 0).await;
                        });
                    }
                }
            }
        }
        ClientMessage::Control(frame) => {
            let page = state
                .layout
                .read()
                .await
                .pages
                .iter()
                .find(|p| p.id == frame.page_id)
                .cloned();
            if let Some(page) = page {
                let valid = page.items.iter().any(|item| {
                    matches!(item, deck_core::schema::Item::Widget { data } if data.id == frame.item_id && data.widget == deck_core::schema::WidgetKind::Nowplaying)
                });
                if valid {
                    state
                        .executed
                        .lock()
                        .await
                        .push(ExecutedEvent::Control(frame.control.clone()));

                    let platform = state.platform.clone();
                    let control = frame.control.clone();
                    let value = frame.value.unwrap_or(0.0);
                    tokio::spawn(async move {
                        if control == "volume" {
                            let _ = platform
                                .set_volume(VolumeChange::Level(value.clamp(0.0, 100.0) as u32))
                                .await;
                        } else {
                            let _ = platform.media_command(&control).await;
                        }
                    });
                }
            }
        }
        ClientMessage::PluginCardAction(frame) => {
            let page = state
                .layout
                .read()
                .await
                .pages
                .iter()
                .find(|p| p.id == frame.page_id)
                .cloned();
            if let Some(page) = page {
                let target = page
                    .items
                    .iter()
                    .find(|item| {
                        matches!(item, deck_core::schema::Item::Widget { data } if data.id == frame.item_id && data.widget == deck_core::schema::WidgetKind::Plugin)
                    })
                    .cloned();
                if let Some(deck_core::schema::Item::Widget { data }) = target {
                    state
                        .executed
                        .lock()
                        .await
                        .push(ExecutedEvent::PluginCardAction(frame.action.clone()));

                    let runtime = state.plugin_runtime.clone();
                    let plugin_id = data
                        .plugin
                        .as_ref()
                        .map(|reference| reference.id.clone())
                        .unwrap_or_default();
                    let action = frame.action.clone();
                    tokio::spawn(async move {
                        let _ = runtime.run_action(&plugin_id, &action).await;
                    });
                }
            }
        }
        ClientMessage::Processes(frame) => {
            let sort = frame.sort.as_deref().unwrap_or("cpu");
            let processes = state.platform.top_processes(sort).await.unwrap_or_default();
            let _ = state.events.send(
                serde_json::to_string(&ServerMessage::Processes { processes }).unwrap_or_default(),
            );
        }
    }
}

async fn push_value(
    State(state): State<Arc<AppState>>,
    Path(key): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let authorization = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok());
    if !state.webhooks.lock().await.verify(&key, authorization) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let value = body
        .get("value")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let sub = body.get("sub").and_then(Value::as_str);
    let mut store = state.webhooks.lock().await;
    store.set_push(&key, value, sub);
    state.broadcast(ServerMessage::Pushed {
        values: store.pushed_values(),
    });
    StatusCode::OK.into_response()
}

async fn notify(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let key = body.get("key").and_then(Value::as_str).unwrap_or("notify");
    let authorization = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok());
    if !state.webhooks.lock().await.verify(key, authorization) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let title = body
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or("Notification");
    let notification = state.webhooks.lock().await.add_notification(
        title,
        body.get("body").and_then(Value::as_str),
        body.get("level").and_then(Value::as_str),
    );
    state.broadcast(ServerMessage::Notify { notification });
    StatusCode::OK.into_response()
}

async fn get_layout(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if let Some(denied) = state.deny("GET", &headers) {
        return denied;
    }
    Json(state.layout.read().await.clone()).into_response()
}

async fn put_layout(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if let Some(denied) = state.deny("PUT", &headers) {
        return denied;
    }
    let layout = match state.config.save_layout(&body) {
        Ok(layout) => layout,
        Err(error) => return bad_request(&error),
    };
    *state.layout.write().await = layout.clone();
    state.broadcast(ServerMessage::Layout {
        layout,
        assets: None,
        asset_parts: None,
    });
    StatusCode::OK.into_response()
}

async fn undo_layout(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if let Some(denied) = state.deny("POST", &headers) {
        return denied;
    }
    match state.config.undo_layout() {
        Some((layout, remaining)) => {
            *state.layout.write().await = layout.clone();
            state.broadcast(ServerMessage::Layout {
                layout,
                assets: None,
                asset_parts: None,
            });
            Json(json!({"remainingUndoCount": remaining})).into_response()
        }
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn list_devices(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if let Some(denied) = state.deny("GET", &headers) {
        return denied;
    }
    Json(state.pairing.lock().await.list_devices()).into_response()
}

async fn revoke_device(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    if let Some(denied) = state.deny("DELETE", &headers) {
        return denied;
    }
    let removed = state.pairing.lock().await.revoke_device(&id);
    Json(json!({"removed": removed})).into_response()
}

async fn rotate_pin(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if let Some(denied) = state.deny("POST", &headers) {
        return denied;
    }
    let pin = state.pairing.lock().await.rotate_pin();
    Json(json!({"pin": pin})).into_response()
}

async fn list_webhooks(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if let Some(denied) = state.deny("GET", &headers) {
        return denied;
    }
    Json(state.webhooks.lock().await.list()).into_response()
}

async fn create_webhook(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if let Some(denied) = state.deny("POST", &headers) {
        return denied;
    }
    let key = body.get("key").and_then(Value::as_str).unwrap_or_default();
    let label = body.get("label").and_then(Value::as_str).unwrap_or(key);
    match state.webhooks.lock().await.create(key, label) {
        Some(created) => Json(created).into_response(),
        None => bad_request("invalid webhook key"),
    }
}

async fn delete_webhook(
    State(state): State<Arc<AppState>>,
    Path(key): Path<String>,
    headers: HeaderMap,
) -> Response {
    if let Some(denied) = state.deny("DELETE", &headers) {
        return denied;
    }
    let removed = state.webhooks.lock().await.remove(&key);
    Json(json!({"removed": removed})).into_response()
}

async fn list_apps(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if let Some(denied) = state.deny("GET", &headers) {
        return denied;
    }
    Json(state.platform.list_apps().await.unwrap_or_default()).into_response()
}

async fn app_icon(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(query): Query<BTreeMap<String, String>>,
) -> Response {
    if let Some(denied) = state.deny("GET", &headers) {
        return denied;
    }
    let id = match query.get("id") {
        Some(id) => id,
        None => return bad_request("missing id"),
    };
    match state.platform.get_app_icon(id).await {
        Ok(Some(icon)) => Json(json!({"icon": icon})).into_response(),
        _ => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn get_weather(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(query): Query<BTreeMap<String, String>>,
) -> Response {
    if let Some(denied) = state.deny("GET", &headers) {
        return denied;
    }
    let latitude = query
        .get("lat")
        .and_then(|v| v.parse::<f64>().ok())
        .unwrap_or(10.82);
    let longitude = query
        .get("lon")
        .and_then(|v| v.parse::<f64>().ok())
        .unwrap_or(106.63);
    let name = query.get("name").cloned().unwrap_or_else(|| "Home".into());
    let unit = query.get("unit").cloned().unwrap_or_else(|| "c".into());

    match state
        .weather
        .get_weather(latitude, longitude, &name, &unit)
        .await
    {
        Ok(data) => Json(json!({name: data})).into_response(),
        Err(_) => StatusCode::BAD_GATEWAY.into_response(),
    }
}

async fn geocode(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(query): Query<BTreeMap<String, String>>,
) -> Response {
    if let Some(denied) = state.deny("GET", &headers) {
        return denied;
    }
    let q = query.get("q").cloned().unwrap_or_default();
    match state.weather.geocode(&q).await {
        Ok(results) => Json(results).into_response(),
        Err(_) => StatusCode::BAD_GATEWAY.into_response(),
    }
}

pub async fn run_server(state: Arc<AppState>, port: u16) -> anyhow::Result<()> {
    let stats_state = state.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_millis(2000));
        loop {
            interval.tick().await;
            let mut service = stats_state.stats.lock().await;
            service.refresh_cpu().await;
            let sample = service.sample();
            drop(service);
            stats_state.broadcast(ServerMessage::Stats { stats: sample });
        }
    });

    let plugin_state = state.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(5));
        loop {
            interval.tick().await;
            let layout = plugin_state.layout.read().await.clone();
            let items = plugin_state.plugin_runtime.refresh(&layout).await;
            plugin_state.broadcast(ServerMessage::Plugin { items });
        }
    });

    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port))).await?;
    axum::serve(listener, app(state)).await?;
    Ok(())
}
