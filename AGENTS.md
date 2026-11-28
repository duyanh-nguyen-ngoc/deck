# AGENTS.md — OpenCode Operating Playbook for `d:\Deck`

> **Source of Truth**: [PLAN.md](PLAN.md) (architecture & technical blueprint) | [STATUS.md](STATUS.md) (live task ledger) | [`tasks/`](tasks/) (step-by-step task specs)

---

## 1. Session Boot Ritual (Do This First Every Session)

1. Read `STATUS.md` in full to see the current phase, active branch, completed tasks, any logged blockers, and handoff notes.
2. Run `git branch --show-current` and `git status --short`.
3. Identify the current phase branch (`phase-1` .. `phase-6`). If starting a new phase from `main`, create the branch: `git checkout -b phase-N` from `main`.
4. Locate the next `pending` or `in_progress` task in `STATUS.md` and read its full spec in `tasks/<NN>-*.md` **before** editing or creating any code.
5. Set that task's status to `in_progress` in `STATUS.md`.

---

## 2. Git & Phase Checkpoint Protocol

- **One branch per phase**:
  - Phase 1 → `phase-1`
  - Phase 2 → `phase-2`
  - Phase 3 → `phase-3`
  - Phase 4 → `phase-4`
  - Phase 5 → `phase-5`
  - Phase 6 → `phase-6`
  - Phase 7 → `phase-7`
  - Phase 8 → `phase-8`
- **One atomic commit per completed task**:
  - Only commit when the task passes **all** verification gates (`npm run typecheck` + `npm test` + any task-specific build/smoke check).
  - Include the `STATUS.md` update (`done` + short commit note) in the same commit or immediately commit `STATUS.md` with it.
  - Use conventional commit prefixes: `feat(shared): ...`, `feat(agent): ...`, `feat(win32): ...`, `feat(deck): ...`, `feat(manage): ...`, `chore(repo): ...`.
  - Immediately push the active phase branch to GitHub after every completed task commit: `git push -u origin phase-N`.
- **Phase Review Checkpoint (MANDATORY)**:
  - When every task in `phase-N` is marked `done` and the phase's live smoke test passes:
    1. Update `STATUS.md` (`Current Phase`, `Session Handoff Notes`).
    2. Ensure the latest `phase-N` commits are pushed to GitHub (`git push -u origin phase-N`), then **STOP**. Do **not** merge `phase-N` into `main` automatically.
    3. Present a concise summary of all completed tasks, verification outputs, and live smoke test results to the user, and wait for explicit approval to merge `phase-N` into `main`, run `git push origin main`, and start `phase-(N+1)`.

---

## 3. Strict Verification Gate (Per Task)

1. **TDD for Pure Logic & Security Tasks**:
   - Tasks marked `TDD Required: Yes` (`packages/shared`, `guard.ts`, `ratelimit.ts`, `pairing.ts`, `config.ts`, `actions.ts`, `keys.ts`, `stats.ts`, `client.ts`) **must** have failing unit/integration tests written **first**, then implementation until green.
2. **Required Checks Before Every Commit**:
   - `npm run typecheck` (`tsc --noEmit` across all workspaces) — **0 errors**.
   - `npm test` (Vitest) — **all tests passing, 0 skipped, 0 disabled**.
   - For frontend tasks (`apps/deck`, `apps/manage`), `npm run build` must also succeed cleanly.
3. **Live Windows Smoke Tests**:
   - Required at the end of **Phase 2**, **Phase 3**, **Phase 4**, and **Phase 5** as specified in the final task of each phase.

---

## 4. Architecture & Security Invariants (Never Violate)

1. **Node.js v26+ Native TypeScript Compatibility**:
   - Avoid `enum`, `namespace`, and constructor parameter properties (`constructor(private x: number)`) so `apps/agent` `.ts` files can run directly under Node 26 type-stripping as well as `tsc`.
   - Use `import type` for type-only imports.
2. **Never Execute Client-Supplied Actions**:
   - Phone WebSocket `action` frames carry **only references**: `{ type: "action", pageId, itemId }` (or `{ type: "control", pageId, itemId, control, value? }` for built-in widget controls like media/volume).
   - The server **always** resolves `pageId` and `itemId` against its own saved `layout.json`. Reject unknown IDs; never execute an inline action object sent by a client.
3. **Strict Localhost Isolation for Management APIs**:
   - `/api/layout`, `/api/layout/undo`, `/api/devices`, `/api/pair/pin`, `/api/apps`, `/api/apps/icon`, `/api/webhooks`, `/api/hello`, and `/manage/` are **localhost-only**.
   - `guard.ts` must enforce: `Host` in `localhost | 127.0.0.1 | [::1]` on the agent port, `Origin` absent or matching `http://<allowed-host>:<port>`, and on mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) both `x-deck: 1` CSRF header and `Content-Type: application/json`.
4. **Cross-Site WebSocket Hijacking Prevention**:
   - `/ws` upgrade must validate **both** the paired device cookie (`HttpOnly; SameSite=Lax`, verified via `crypto.timingSafeEqual` against SHA-256 hash in `devices.json`) **and** `Origin` matching the request `Host` (e.g., `http://192.168.x.x:7420` or `http://localhost:7420`). Reject missing/foreign `Origin` with `403`.
5. **PIN Brute-Force Protection**:
   - `POST /api/pair` is rate-limited in `ratelimit.ts`: max **5** failed attempts per IP per minute (`429 Too Many Requests`), and auto-rotate the 6-digit PIN after **20** total failed attempts across all IPs. Log failed attempts to console.
6. **Authenticated LAN Webhooks**:
   - `POST /api/push/:key` and `POST /api/notify` are reachable on LAN only with `Authorization: Bearer <secret>`, where secrets are stored SHA-256 hashed at rest and compared with `crypto.timingSafeEqual`.
7. **Old Safari / Mobile Browser Compatibility**:
   - Chunk icon/image asset maps into WebSocket frames of **`<= 256 KB`** (`{ type: "assets", assets }`) before sending `{ type: "layout", layout, assetParts }` (`ws-frames.ts`).
   - `apps/deck` uses Preact + `@vitejs/plugin-legacy` targeting `safari >= 12, chrome >= 60`.
   - Keep-awake (`nosleep.ts`): silent looping `<video>` started on first tap is the **primary** path over HTTP LAN; `navigator.wakeLock` is only used when `window.isSecureContext === true`.
8. **Windows Dual-Helper Architecture**:
   - Never spawn `powershell.exe` per keypress. Maintain **two** persistent PowerShell 5.1 child processes over UTF-8 (no BOM) NDJSON stdio:
     1. **Input helper** (`SendInput`, `KEYEVENTF_UNICODE`, `LockWorkStation`, `GetLastInputInfo`, CoreAudio volume/mute) — fast inline calls.
     2. **Media helper** (GSMTC WinRT `AsTask` with timeouts + artwork cache, Start Menu `.lnk` + PNG icon extraction, top processes, network counters) — uses `RunspacePool` + request `id` correlation so slow WinRT calls never block keypresses.
   - Compile `native.cs` once to `~/.deck/cache/native-<hash>.dll` via `Add-Type -OutputAssembly` and load via `Add-Type -Path` on subsequent starts.
9. **Plugin Isolation & Permission Enforcement**:
   - Zero untrusted HTML or JS ever runs on the phone: plugins only emit structured JSON for the 8 safe renderers (`stat`, `gauge`, `text`, `list`, `chart`, `image`, `status`, `card`) and never use `dangerouslySetInnerHTML`.
   - Installed plugins start with `granted: null` and never run until the user explicitly grants permissions in `/manage/`.
   - The agent enforces `granted.network` (exact/wildcard hostnames + exact WS origins), `granted.shell`, `granted.storage` (scoped to `~/.deck/plugin-data/<id>.json`), and `granted.notify` on every call; code plugins run in isolated child processes over NDJSON stdio RPC.

---

## 5. Safety Guardrails & Blocker Protocol

- **Never weaken tests**: Do NOT comment out, `.skip`, or relax assertions to make a failing check pass.
- **Never run live destructive/OS-mutating calls in unit tests**:
  - Unit tests must **never** invoke real `LockWorkStation()`, `SendInput()`, arbitrary `shell` commands, or mutate system volume. Always inject a mocked `Platform` interface in unit tests.
  - Real Windows calls are reserved for explicit manual/smoke verification scripts.
- **3-Attempt Stop-and-Log Rule**:
  - If a task fails **3 consecutive fix attempts** or encounters an environment/WinRT blocker you cannot resolve cleanly:
    1. Set the task status to `blocked` in `STATUS.md`.
    2. Add an entry under `## Blockers` in `STATUS.md` with: Task ID, root cause, exact error output, and reproduction command.
    3. Update `## Session Handoff Notes` and **pause for the user**.
- **Scope Discipline**: Do not implement tasks from `tasks/optional/` unless the user explicitly asks for them.
