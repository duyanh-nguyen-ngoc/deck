use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use deck_agent::platform::NullPlatform;
use deck_agent::server::{app, AppState, ExecutedEvent};
use futures_util::{SinkExt, StreamExt};
use reqwest::Client;
use tokio::net::TcpListener;
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;

static TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

struct TestServer {
    port: u16,
    state: Arc<AppState>,
    dir: PathBuf,
    handle: tokio::task::JoinHandle<()>,
}

impl TestServer {
    async fn start() -> Self {
        let listener = TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0)))
            .await
            .unwrap();
        let port = listener.local_addr().unwrap().port();
        let dir = std::env::temp_dir().join(format!(
            "deck-rust-server-{}-{}",
            std::process::id(),
            TEST_COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();

        let state = Arc::new(AppState::new_with_platform(
            dir.clone(),
            port,
            Arc::new(NullPlatform),
        ));
        let router = app(state.clone());
        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });
        Self {
            port,
            state,
            dir,
            handle,
        }
    }

    fn url(&self, path: &str) -> String {
        format!("http://127.0.0.1:{}{}", self.port, path)
    }

    fn host(&self) -> String {
        format!("127.0.0.1:{}", self.port)
    }

    async fn pin(&self) -> String {
        self.state.pairing.lock().await.get_pin().to_string()
    }

    async fn pair(&self, pin: &str) -> reqwest::Response {
        Client::new()
            .post(self.url("/api/pair"))
            .header("host", self.host())
            .json(&serde_json::json!({"pin": pin, "name": "Test Phone"}))
            .send()
            .await
            .unwrap()
    }

    #[allow(clippy::result_large_err)]
    async fn websocket(
        &self,
        cookie: Option<&str>,
        origin: &str,
    ) -> Result<
        tokio_tungstenite::WebSocketStream<
            tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
        >,
        tokio_tungstenite::tungstenite::Error,
    > {
        let mut request = format!("ws://127.0.0.1:{}/ws", self.port)
            .into_client_request()
            .unwrap();
        request
            .headers_mut()
            .insert("origin", HeaderValue::from_str(origin).unwrap());
        if let Some(cookie) = cookie {
            request
                .headers_mut()
                .insert("cookie", HeaderValue::from_str(cookie).unwrap());
        }
        let (socket, _) = connect_async(request).await?;
        Ok(socket)
    }

    fn cleanup(self) {
        self.handle.abort();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[tokio::test]
async fn ws_rejects_missing_cookie_and_foreign_origin() {
    let server = TestServer::start().await;
    let origin = format!("http://127.0.0.1:{}", server.port);

    let missing = Client::new()
        .get(server.url("/ws"))
        .header("host", server.host())
        .header("origin", &origin)
        .send()
        .await
        .unwrap();
    assert_eq!(missing.status(), reqwest::StatusCode::UNAUTHORIZED);

    let foreign = Client::new()
        .get(server.url("/ws"))
        .header("host", server.host())
        .header("origin", "http://evil.com")
        .send()
        .await
        .unwrap();
    assert_eq!(foreign.status(), reqwest::StatusCode::FORBIDDEN);

    server.cleanup();
}

#[tokio::test]
async fn pairing_then_websocket_receives_layout() {
    let server = TestServer::start().await;
    let pin = server.pin().await;
    let response = server.pair(&pin).await;
    assert_eq!(response.status(), reqwest::StatusCode::OK);

    let cookie = response
        .headers()
        .get(reqwest::header::SET_COOKIE)
        .unwrap()
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_string();
    assert!(cookie.contains("deck_token="));
    assert!(!response.text().await.unwrap().contains("token"));

    let origin = format!("http://127.0.0.1:{}", server.port);
    let mut socket = server.websocket(Some(&cookie), &origin).await.unwrap();
    let frame = tokio::time::timeout(Duration::from_secs(3), socket.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    match frame {
        Message::Text(text) => assert!(text.contains("\"type\":\"layout\"")),
        other => panic!("unexpected frame: {:?}", other),
    }

    server.cleanup();
}

#[tokio::test]
async fn sixth_bad_pin_is_rate_limited() {
    let server = TestServer::start().await;
    for _ in 0..5 {
        assert_eq!(
            server.pair("000000").await.status(),
            reqwest::StatusCode::UNAUTHORIZED
        );
    }
    let limited = server.pair("000000").await;
    assert_eq!(limited.status(), reqwest::StatusCode::TOO_MANY_REQUESTS);
    assert!(limited.headers().contains_key(reqwest::header::RETRY_AFTER));
    server.cleanup();
}

#[tokio::test]
async fn management_routes_reject_lan_host_and_missing_csrf() {
    let server = TestServer::start().await;

    let lan = Client::new()
        .get(server.url("/api/layout"))
        .header("host", "192.168.1.50:7420")
        .send()
        .await
        .unwrap();
    assert_eq!(lan.status(), reqwest::StatusCode::FORBIDDEN);

    let no_csrf = Client::new()
        .put(server.url("/api/layout"))
        .header("host", server.host())
        .header("content-type", "application/json")
        .json(&serde_json::json!({}))
        .send()
        .await
        .unwrap();
    assert_eq!(no_csrf.status(), reqwest::StatusCode::FORBIDDEN);

    server.cleanup();
}

#[tokio::test]
async fn webhook_bearer_is_required() {
    let server = TestServer::start().await;

    let created: serde_json::Value = Client::new()
        .post(server.url("/api/webhooks"))
        .header("host", server.host())
        .header("x-deck", "1")
        .header("content-type", "application/json")
        .json(&serde_json::json!({"key":"temp","label":"Temp"}))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let secret = created["secret"].as_str().unwrap();

    let denied = Client::new()
        .post(server.url("/api/push/temp"))
        .json(&serde_json::json!({"value":"42"}))
        .send()
        .await
        .unwrap();
    assert_eq!(denied.status(), reqwest::StatusCode::UNAUTHORIZED);

    let accepted = Client::new()
        .post(server.url("/api/push/temp"))
        .bearer_auth(secret)
        .json(&serde_json::json!({"value":"42"}))
        .send()
        .await
        .unwrap();
    assert_eq!(accepted.status(), reqwest::StatusCode::OK);

    server.cleanup();
}

#[tokio::test]
async fn inline_action_is_never_executed() {
    let server = TestServer::start().await;
    let pin = server.pin().await;
    let response = server.pair(&pin).await;
    let cookie = response
        .headers()
        .get(reqwest::header::SET_COOKIE)
        .unwrap()
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_string();

    let origin = format!("http://127.0.0.1:{}", server.port);
    let mut socket = server.websocket(Some(&cookie), &origin).await.unwrap();
    // Drain the initial layout frame.
    let _ = tokio::time::timeout(Duration::from_secs(3), socket.next())
        .await
        .unwrap();

    socket
        .send(Message::Text(
            r#"{"type":"action","pageId":"home","itemId":"lock","action":{"type":"shell","command":"calc"}}"#.into(),
        ))
        .await
        .unwrap();
    socket
        .send(Message::Text(
            r#"{"type":"action","pageId":"bad","itemId":"bad"}"#.into(),
        ))
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(150)).await;

    assert!(server.state.executed.lock().await.is_empty());
    assert!(serde_json::from_str::<deck_core::schema::ClientMessage>(
        r#"{"type":"action","pageId":"home","itemId":"lock","action":{"type":"shell"}}"#
    )
    .is_err());

    server.cleanup();
}

#[tokio::test]
async fn valid_action_reference_is_resolved_from_saved_layout() {
    let server = TestServer::start().await;
    let pin = server.pin().await;
    let response = server.pair(&pin).await;
    let cookie = response
        .headers()
        .get(reqwest::header::SET_COOKIE)
        .unwrap()
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_string();
    let origin = format!("http://127.0.0.1:{}", server.port);
    let mut socket = server.websocket(Some(&cookie), &origin).await.unwrap();
    let _ = tokio::time::timeout(Duration::from_secs(3), socket.next())
        .await
        .unwrap();

    socket
        .send(Message::Text(
            r#"{"type":"action","pageId":"home","itemId":"lock"}"#.into(),
        ))
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(150)).await;

    let executed = server.state.executed.lock().await.clone();
    assert_eq!(executed.len(), 1);
    assert!(matches!(&executed[0], ExecutedEvent::Action(json) if json.contains("lock")));

    server.cleanup();
}
