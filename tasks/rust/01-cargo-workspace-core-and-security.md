# Rust Task 01: Cargo Workspace, Core Schema, Grid & Security

- **Task ID**: `rust-01`
- **Branch**: `rust-v2` (create from `main`: `git checkout -b rust-v2`)
- **TDD Required**: **Yes** (write unit tests alongside/before implementation in `crates/deck-core`)

---

## Goal

Initialize the Rust Cargo workspace (`Cargo.toml`, `crates/deck-core`, `crates/deck-agent`) and implement all pure core domain, grid, framing, config, pairing, rate-limiting, webhook, and security-guard modules in `deck-core` with exact wire-format parity with `packages/shared` and `apps/agent`.

---

## Files to Create / Modify

- `d:\Deck\Cargo.toml`
- `d:\Deck\crates\deck-core\Cargo.toml`
- `d:\Deck\crates\deck-core\src\lib.rs`
- `d:\Deck\crates\deck-core\src\schema.rs`
- `d:\Deck\crates\deck-core\src\grid.rs`
- `d:\Deck\crates\deck-core\src\ws_frames.rs`
- `d:\Deck\crates\deck-core\src\guard.rs`
- `d:\Deck\crates\deck-core\src\ratelimit.rs`
- `d:\Deck\crates\deck-core\src\pairing.rs`
- `d:\Deck\crates\deck-core\src\config.rs`
- `d:\Deck\crates\deck-core\src\webhooks.rs`
- `d:\Deck\crates\deck-agent\Cargo.toml` (minimal placeholder `fn main() {}`)
- `d:\Deck\.gitignore` (add `/target/`)

---

## Detailed Specification

1. **`schema.rs` (`serde` + `serde_json`)**:
   - Exact JSON serialization parity with `packages/shared/src/schema.ts` (`#[serde(rename_all = "camelCase")]` / `#[serde(tag = "type")]`).
   - `ClientMessage` must use `#[serde(deny_unknown_fields)]` on every variant (`Action { page_id, item_id }`, `Control { page_id, item_id, control, value }`, `Processes { sort }`, `Ping`) so any client-smuggled inline `action` payload fails deserialization immediately.
2. **`grid.rs`**:
   - `rects_overlap`, `fits_in_grid`, `find_first_fit`, `reflow_page`, `validate_layout`, `create_default_layout` (matching `packages/shared/src/grid.ts`).
3. **`ws_frames.rs`**:
   - `ASSETS_PART_MAX = 256 * 1024`; `split_assets` and `layout_frames` measuring serialized UTF-8 byte lengths.
4. **`guard.rs`**:
   - `local_request_error`: loopback `Host` (`localhost`, `127.0.0.1`, `[::1]`) on exact port, `Origin` absent or matching `http://<allowed>:<port>`, and `x-deck: 1` + `application/json` on `POST|PUT|PATCH|DELETE`.
   - `ws_origin_allowed`: `Origin` required, `http://<host>:<port>` matching `Host` and `allowed_phone_names`.
5. **`ratelimit.rs` & `pairing.rs` & `webhooks.rs` & `config.rs`**:
   - `PinRateLimiter` (5/min/IP → `RetryAfter`, 20 global → `rotate_pin = true`).
   - `PairingService`: 6-digit PIN (`rand`), SHA-256 hashed tokens (`sha2`), `subtle::ConstantTimeEq` checks, `HttpOnly; SameSite=Lax` cookie, `devices.json`.
   - `WebhookStore`: SHA-256 hashed Bearer secrets, `webhooks.json`, 50-item notification ring.
   - `ConfigStore`: `~/.deck/layout.json` atomic writes (temp file in same dir + `rename`), 20-snapshot `history/` undo stack.

---

## Verification Commands

```powershell
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

---

## Acceptance Criteria

- [ ] Exact JSON schema compatibility with `apps/deck` and `apps/manage`.
- [ ] Unit tests cover schema rejection of inline actions, 256 KB chunking, grid reflow, CSRF/Host/WS-Origin guards, rate limiter, pairing constant-time checks, and atomic config undo.
- [ ] `cargo fmt --check`, `cargo clippy -- -D warnings`, and `cargo test` pass cleanly.
- [ ] Committed atomically to `rust-v2` and pushed to `origin/rust-v2`.
