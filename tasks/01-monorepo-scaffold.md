# Task 01: Monorepo Scaffold & Tooling

- **Task ID**: `01`
- **Phase**: `Phase 1 — Monorepo Scaffold & Shared Core`
- **Branch**: `phase-1` (create from `main`: `git checkout -b phase-1`)
- **Dependencies**: None
- **TDD Required**: No

---

## Goal

Initialize the `d:\Deck` npm workspaces monorepo with TypeScript configuration, Vitest test runner, workspace skeleton packages (`packages/shared`, `apps/agent`, `apps/deck`, `apps/manage`), and MIT attribution files (`LICENSE`, `THIRD_PARTY_NOTICES.md`) referencing `howznguyen/nookdeck`.

---

## Files to Create / Modify

- `d:\Deck\package.json`
- `d:\Deck\tsconfig.base.json`
- `d:\Deck\vitest.config.ts`
- `d:\Deck\LICENSE`
- `d:\Deck\THIRD_PARTY_NOTICES.md`
- `d:\Deck\packages\shared\package.json`
- `d:\Deck\packages\shared\tsconfig.json`
- `d:\Deck\packages\shared\src\index.ts`
- `d:\Deck\apps\agent\package.json`
- `d:\Deck\apps\agent\tsconfig.json`
- `d:\Deck\apps\agent\src\index.ts`
- `d:\Deck\test\sanity.test.ts` (minimal smoke test verifying Vitest + TS workspace imports work)

---

## Detailed Specification

1. **Root `package.json`**:
   - `"private": true`, `"type": "module"`, `"workspaces": ["packages/*", "apps/*"]`.
   - Root scripts:
     - `"typecheck"`: runs `tsc --noEmit` across `packages/shared`, `apps/agent` (and later `apps/deck`, `apps/manage` once scaffolded in Phases 4–5).
     - `"test"`: `vitest run`
     - `"test:watch"`: `vitest`
     - `"build"`: `npm run build -w @deck/shared && npm run build -w @deck/agent` (extended in Phases 4–5).
     - `"dev"`: `node apps/agent/src/index.ts`
   - Root `devDependencies`: `typescript`, `vitest`, `@types/node`.
2. **`tsconfig.base.json`**:
   - `"target": "ES2023"`, `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`, `"strict": true`, `"noUncheckedIndexedAccess": true`, `"skipLibCheck": true`, `"isolatedModules": true`, `"verbatimModuleSyntax": true`, `"erasableSyntaxOnly": true` (enforces Node 26 type-stripping compatibility: no `enum`, no `namespace`, no parameter properties).
3. **Workspace Packages**:
   - `@deck/shared` (`packages/shared`): `"main": "./src/index.ts"`, `"types": "./src/index.ts"`, exports `.` pointing to `./src/index.ts`.
   - `@deck/agent` (`apps/agent`): depends on `@deck/shared: "*"`.
   - Note: `apps/deck` and `apps/manage` will be scaffolded in Phases 4 and 5, or stubbed minimally now only if needed for workspace resolution.
4. **MIT Attribution**:
   - `LICENSE`: MIT license.
   - `THIRD_PARTY_NOTICES.md`: Credit `howznguyen/nookdeck` (MIT) as the architectural inspiration and note any third-party icon/UI libraries used.
5. Run `npm install` to generate `package-lock.json` and verify workspace linking.

---

## Required Tests

- `test/sanity.test.ts`:
  - Imports a constant/helper from `@deck/shared` and asserts it resolves cleanly under Vitest.

---

## Verification Commands

```powershell
npm install
npm run typecheck
npm test
node apps/agent/src/index.ts --help
```

---

## Acceptance Criteria

- [ ] `package-lock.json` generated cleanly with `npm install`.
- [ ] `erasableSyntaxOnly: true` enabled in `tsconfig.base.json`.
- [ ] `npm run typecheck` passes with 0 errors.
- [ ] `npm test` runs Vitest and passes `test/sanity.test.ts`.
- [ ] `node apps/agent/src/index.ts --help` executes directly under Node 26 without a separate compile step.
- [ ] `STATUS.md` updated and committed atomically to `phase-1`.

---

## Pitfalls to Avoid

- Do **not** use `enum`, `namespace`, or `constructor(private x: T)` anywhere; `erasableSyntaxOnly: true` and Node 26 type-stripping will reject them.
- Do **not** add `node_modules/` or `dist/` to git (already in `.gitignore`, keep `package-lock.json` tracked).
