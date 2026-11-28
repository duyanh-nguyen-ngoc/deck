# Rust Task 02: Axum HTTP/WS Server, Webhooks & Embedded Frontends

- **Task ID**: `rust-02`
- **Branch**: `rust-v2`
- **Dependencies**: `rust-01`
- **TDD Required**: **Yes** (async `tokio::test` integration suite)

---

## Goal

Build the `tokio` + `axum` HTTP/WebSocket server in `crates/deck-agent` embedding `apps/deck/dist` (`/`) and `apps/manage/dist` (`/manage/`) via `rust-embed`, with full REST/WS parity, LAN discovery + terminal QR, and Open-Meteo weather polling.

---

## Files to Create / Modify

- `d:\Deck\crates\deck-agent\Cargo.toml` (`tokio`, `axum` with `ws`, `rust-embed`, `mime_guess`, `reqwest`, `qrcode`, `local-ip-address` / interface enumeration, `tower-http`)
- `d:\Deck\crates\deck-agent\src\main.rs`
- `d:\Deck\crates\deck-agent\src\net.rs`
- `d:\Deck\crates\deck-agent\src\weather.rs`
- `d:\Deck\crates\deck-agent\src\server.rs`
- `d:\Deck\crates\deck-agent\tests\server_test.rs`

---

## Detailed Specification

1. **Embedded Frontends (`rust-embed`)**:
   - `#[derive(RustEmbed)] #[folder = "../../apps/deck/dist"] struct DeckAssets;`
   - `#[derive(RustEmbed)] #[folder = "../../apps/manage/dist"] struct ManageAssets;`
   - Note: ensure `npm run build` has populated `apps/deck/dist` and `apps/manage/dist` (document in `RUST_PLAN.md` / `build.rs` check).
   - Serve `/` and static assets from `DeckAssets` (fallback to `index.html` for `/`), and `/manage/` (stripping `/manage` prefix, localhost-only via `guard::local_request_error`) from `ManageAssets`.
2. **REST & WebSocket Routes**:
   - `POST /api/pair` (rate-limited, sets `Set-Cookie: deck_token=...; HttpOnly; SameSite=Lax; Path=/; Max-Age=7776000`, returns device summary only).
   - `GET /ws` upgrade: validates `ws_origin_allowed` (`403`) and `PairingService::authenticate_cookie` (`401`). On connect, sends `layout_frames(&layout, &assets)` plus cached `stats`, `media`, `weather`, `pushed`.
   - `POST /api/push/:key` & `POST /api/notify`: LAN-reachable with `Authorization: Bearer <secret>`.
   - Localhost-only management routes: `GET /api/hello`, `GET/PUT /api/layout`, `POST /api/layout/undo`, `GET/DELETE /api/devices`, `POST /api/pair/pin`, `GET/POST/DELETE /api/webhooks`, `GET /api/apps`, `GET /api/apps/icon`, `GET /api/weather`, `GET /api/weather/geocode`.
   - WS message handling: `ping` → `pong`, `action` → server-side lookup by `pageId`/`itemId`, `control` → validate `nowplaying` widget, `processes` → query platform.
3. **`weather.rs`**:
   - `reqwest` Open-Meteo forecast + geocoding client with 15-minute `tokio::sync::RwLock` cache.

---

## Verification Commands

```powershell
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

---

## Acceptance Criteria

- [ ] `server_test.rs` verifies: `/ws` without cookie (`401`), `/ws` foreign `Origin` (`403`), `/api/pair` + `/ws` success, 6th bad PIN (`429`), LAN `Host` on `/api/layout` (`403`), `PUT /api/layout` without `x-deck: 1` (`403`), webhook Bearer auth, and unknown/inline `action` rejection.
- [ ] `cargo fmt --check`, `cargo clippy -- -D warnings`, and `cargo test` pass cleanly.
- [ ] Committed atomically to `rust-v2` and pushed to `origin/rust-v2`.
