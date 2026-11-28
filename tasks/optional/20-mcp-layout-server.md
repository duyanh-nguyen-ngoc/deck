# Optional Task 20: MCP Layout Server (`deck mcp`) (Deferred)

- **Task ID**: `20`
- **Phase**: `Optional / v2`
- **Status**: `deferred` (do not execute unless explicitly requested by user)
- **Dependencies**: `07`

---

## Goal

Expose a stdio **Model Context Protocol (MCP)** server (`node apps/agent/src/index.ts mcp`) that talks to the running localhost agent so AI assistants (OpenCode, Claude Code, etc.) can inspect and edit the deck layout in plain language.

---

## Scope Outline

1. Implement stdio JSON-RPC MCP server in `apps/agent/src/mcp/server.ts`.
2. Tools: `get_layout`, `add_page`, `add_item`, `update_item`, `move_item`, `resize_item`, `remove_item`, `set_theme`, `list_apps`, `undo`.
3. Route all mutations through the localhost agent's `/api/layout` (with `x-deck: 1`) so validation, undo snapshots, and live WebSocket broadcasts to phones work identically to `/manage/`.
