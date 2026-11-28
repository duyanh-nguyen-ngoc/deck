# Rust Task 05: Plugin System Port (`deck.json` / `nookdeck.json`)

- **Task ID**: `rust-05`
- **Branch**: `rust-v2`
- **Dependencies**: `rust-02`, `rust-03`
- **TDD Required**: **Yes** (manifest validator, permission allowlist, store, runtime)

---

## Goal

Port the Phase 7 Nookdeck-compatible plugin system into `deck-core` and `deck-agent` so `deck.exe` supports installing plugins from local folders or GitHub URLs, enforcing permissions, running no-code `http`/`command` pollers, and hosting code plugins over NDJSON stdio RPC.

---

## Files to Create / Modify

- `d:\Deck\crates\deck-core\src\plugins\mod.rs`
- `d:\Deck\crates\deck-core\src\plugins\manifest.rs` (parse `deck.json` & `nookdeck.json`, enforce reverse-DNS ID, relative `main` without `..`, 8 safe renderers)
- `d:\Deck\crates\deck-core\src\plugins\permissions.rs` (host allowlist `exact` + `*.domain.com` + `ws://host:port`)
- `d:\Deck\crates\deck-core\src\plugins\store.rs` (`~/.deck/plugins/`, `~/.deck/plugins.json`, `granted: null` on install)
- `d:\Deck\crates\deck-agent\src\plugins\runtime.rs` (no-code `http`/`command` pollers + actions)
- `d:\Deck\crates\deck-agent\src\plugins\host.rs` (isolated child-process NDJSON RPC host + bounded logs)
- `d:\Deck\crates\deck-agent\src\server.rs` (wire `/api/plugins*` routes and `plugin-card-action` WS handler)

---

## Verification Commands

```powershell
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo build --release -p deck-agent
```

---

## Acceptance Criteria

- [ ] Full parity with `apps/manage` Plugins tab and `apps/deck` `PluginWidget` (all 8 safe renderers + `plugin-card-action`).
- [ ] `granted: null` enforced on install; ungranted network/shell/storage/notify calls rejected.
- [ ] `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test`, and `cargo build --release` pass cleanly.
- [ ] Committed atomically to `rust-v2` and pushed to `origin/rust-v2`.
- [ ] **Rust Rewrite Review Checkpoint**: Present summary & `deck.exe` binary size/smoke results to user for approval.
