# TD-009: Frontend Preview/Mock Isolation & Overlapping Module Consolidation Plan

> **Tracking Issue**: [#8247](https://github.com/boardx/workspacex/issues/8247) (Parent Epic: [#8244](https://github.com/boardx/workspacex/issues/8244))
> **Audit Baseline**: `origin/develop` @ `386a957cb`
> **Scope**:
> 1. Static route, guard, and import-graph audit of `apps/web/app/preview/`, `apps/web/app/dev/`, `apps/web/app/kitchen-sink/`, and `apps/web/lib/mock/`.
> 2. Responsibility & cross-import audit of the 7 overlapping frontend module pairs.
> 3. Phased extraction/consolidation plan and verified Batch 1 dead-code cleanup.

---

## 1. Executive Summary

| Surface | Files | Routes (`page.tsx`) | Total LOC | Production Guard Status | Key Finding |
|---|---:|---:|---:|---|---|
| `apps/web/app/preview/` | 42 | 37 | 2,434 | **2/37 guarded** (35 unguarded) | Publicly built and reachable in production; heavily referenced by `.harness/scripts/ui-wiring-manifest.json` (71 route entries) and Playwright/design-loop tests. |
| `apps/web/app/dev/` | 2 | 1 | 21 | **1/1 guarded** (`NODE_ENV !== "development" \|\| WSX_HOME_FIXTURE !== "1"`) | Properly gated fixture route (`/dev/org-home-fixture`). |
| `apps/web/app/kitchen-sink/` | 1 | 1 | 174 | **0/1 guarded** | Unguarded in production; referenced by 10 e2e/test files and 4 harness/script files. |
| `apps/web/lib/mock/` | 44 | 0 | 13,942 | N/A (imported directly) | **181 runtime imports + 4 type-only imports** from production `apps/web` code across 35 distinct mock modules (domain types & fallback fixtures are co-located with mock data). |

**Critical Security / Packaging Finding**:
- `apps/web/middleware.ts` only matches `["/"]` and does **not** gate `/preview/*`, `/dev/*`, or `/kitchen-sink`.
- `apps/web/next.config.mjs` has no production redirect/block for `/preview/*` or `/kitchen-sink`.
- Out of **39 total preview/dev/kitchen-sink routes**, **36 routes (92.3%) have zero production guards** and are compiled into and served by the production Next.js build.

**Module Deduplication Finding**:
- Of the 7 candidate pairs, only **1 is a true dead duplicate** (`components/interview/` vs `components/itv/` — 8 files / 2,197 LOC with 0 external importers), **2 are preview-only prototypes masquerading as sibling modules** (`components/research/` and `components/ai-capability-studio/` + `components/agent-runtime/`), **1 is a small naming split** (`project` / `projects`), and **2 are genuinely distinct complementary product domains** (`chat` / `workspace-messaging`, `canvas` / `whiteboard`) that must **not** be merged.

---

## 2. Preview, Dev, Kitchen-Sink & Mock Surface Audit

### 2.1 Route Inventory & Production Guard Status (39 Routes)

Only **3 of 39** routes enforce a production `notFound()` guard:
- `apps/web/app/dev/org-home-fixture/page.tsx` — `NODE_ENV !== "development" || WSX_HOME_FIXTURE !== "1"`
- `apps/web/app/preview/whiteboard/page.tsx` — `NODE_ENV === "production"`
- `apps/web/app/preview/platform-configuration/page.tsx` — `NODE_ENV === "production"`

The remaining **36 routes** have **no production guard**:

| Route Group | Routes | LOC | E2E / Test Refs | Harness / Script Refs | Notes |
|---|---:|---:|---:|---:|---|
| `/kitchen-sink` | 1 | 174 | 10 | 4 | Design system component showcase; referenced by e2e visual checks. |
| `/preview/ai-capability-studio/*` (`adapt`, `connections`, `governance`, `import`, `source`, `uploads`, `workbench`) | 7 | 32 | 7 | 7 | Thin route wrappers over `components/ai-capability-studio/` (16 files, 981 LOC total). |
| `/preview/agent-*` (`interrupts`, `kernel`, `runtime`, `tool-chain`) | 4 | 420 | 3 | 10 | `/preview/agent-runtime` is the sole consumer of `components/agent-runtime/` (7 files, 1,379 LOC). |
| `/preview/board-*` (`authoring`, `fabric-v01`, `object-authoring`, `workspace`, `whiteboard`) | 5 | 56 | 1 | 5 | Only `/preview/whiteboard` is guarded. |
| `/preview/chat-*` (`attach-modal`, `create-project`, `diagram-fabric`, `file-upload`, `knowledge-graph`, `viz`) | 6 | 746 | 4 | 13 | `/preview/chat-knowledge-graph` includes 4 sibling scene files; `/preview/chat-viz` loads `lib/mock/chat-viz-md/*.md` via `fs.readFileSync`. |
| `/preview/canvas-*` (`streaming`, `template-gallery`) | 2 | 217 | 1 | 3 | Referenced by `ui-wiring-manifest.json` & e2e. |
| `/preview/feedback-*` (`design-loop`, `loop`) | 2 | 239 | 12 | 5 | Heavily used by feedback/design-loop e2e specs and `shot-feedback-*.mjs`. |
| `/preview/plan-control*` (`plan-control`, `plan-control-live`) | 2 | 72 | 2 | 4 | Used by plan-control e2e and `shot-plan-control.mjs`. |
| Other `/preview/*` (`billing`, `context-pack`, `desktop-collaboration`, `live-collab-orchestration`, `platform-configuration`, `pricing`, `tasks`, `work-stack`, `workspace-messaging`) | 9 | 479 | 6 | 12 | `/preview/context-pack` is the sole consumer of `components/research/` (4 files). |
| `/dev/org-home-fixture` | 1 | 8 (+13 helper) | 1 | 1 | Properly guarded (`NODE_ENV` + `WSX_HOME_FIXTURE`). |

**Harness & Script Coupling to `/preview/*`**:
- `.harness/scripts/ui-wiring-manifest.json` references 71 `/preview/*` paths (including historical/sub-path entries).
- `.harness/scripts/nav-reachability.config.json` references 7 `/preview/*` paths.
- `apps/web/scripts/motion-legacy-allowlist.txt` pins 6 preview paths.
- `apps/web/scripts/shot-*.mjs` (9 screenshot scripts) and `apps/web/scripts/lib/design-loop-fixtures.mjs` target specific `/preview/*` pages.

### 2.2 `apps/web/lib/mock/` Coupling Audit (44 Files, 13,942 LOC)

Every single file in `apps/web/lib/mock/` is currently referenced — **zero** files in `apps/web/lib/mock/` are dead today:
- **35 of 44** mock modules are imported directly by production `apps/web` code (**181 runtime imports** + **4 `import type` imports**).
- Top production-coupled mock files:
  - `@/lib/mock/files` (13 runtime imports)
  - `@/lib/mock/tpl` (12 runtime imports)
  - `@/lib/mock/rec` (12 runtime imports)
  - `@/lib/mock/chat` (12 runtime imports)
  - `@/lib/mock/skill` (11 runtime imports)
  - `@/lib/mock/entry` (11 runtime imports)
  - `@/lib/mock/itv` (10 runtime + 1 type import)
  - `@/lib/mock/org-admin` (9 runtime imports)
  - `@/lib/mock/agent-runtime` (8 runtime imports)
- The 3 markdown fixtures (`apps/web/lib/mock/chat-viz-md/{error,flowchart,markdown}.md`) have zero static imports because `apps/web/lib/mock/chat-viz.ts` loads them dynamically via `fs.readFileSync(join(MD_DIR, SCENE_FILE[scene]), "utf8")`.
- `apps/web/lib/generated/*.mock.ts` (`artifact.mock.ts`, `auth.mock.ts`, `context-pack.mock.ts`, `provenance.mock.ts`, `identity.mock.ts`) are mechanically generated from `packages/contracts` and enforced by `.harness/scripts/lint-contract-source.mjs` — they must **not** be manually deleted without updating the contract generator.

**Why `lib/mock/` cannot be moved in a single PR**: Production components import both **TypeScript interfaces/types** and **UI fallback/demo constants** from `apps/web/lib/mock/*`. Extraction must first split pure domain types into `apps/web/lib/types/` (or `@repo/contracts`), then replace runtime fallback values with empty/loading states or test-only fixtures.

---

## 3. Overlapping Module Pair Audit (7 Candidate Pairs)

All counts below are measured on `apps/web` TypeScript/TSX source files (excluding `node_modules/` and `.next/`).

| # | Pair | Module A Footprint | Module B Footprint | Cross-Imports | Classification | Recommended Action |
|---|---|---|---|---|---|---|
| 1 | `chat` vs `workspace-messaging` | `app/chat` + `components/chat`: **157 files**, 37,675 LOC, 9 routes, 42 prod / 11 preview / 254 test importers | `components/workspace-messaging` + `lib/workspace-messaging`: **28 TS/TSX files** (+1 JS), 10,676 LOC, 0 routes (mounted at `/workspace/messages`), 7 prod / 1 preview / 6 test importers | `chat -> workspace-messaging`: **1** (`audio-cues.ts`) | **Distinct complementary domains** (AI conversation workbench vs 3D spatial office / WebRTC huddle / Yjs team messaging) | **Keep separate.** Optionally extract `audio-cues.ts` to shared `lib/`. Separately track retirement of legacy sub-routes inside `app/chat/{legacy,live,copilotkit-preview}`. |
| 2 | `canvas` vs `whiteboard` | `app/canvas` + `components/canvas`: **26 files**, 9,832 LOC, 2 routes, 5 prod / 1 preview / 20 test importers | `components/whiteboard`: **139 files**, 13,873 LOC, 0 routes (mounted at `/studio/board/*` & `/share/board/*`), 15 prod / 4 preview / 139 test importers | **0** | **Distinct complementary layers** (structured business/template canvas vs Fabric.js + Yjs freeform collaborative whiteboard) | **Keep separate.** Isolate `components/board-workspace-preview/` alongside `/preview/board-*`. |
| 3 | `project` vs `projects` | `app/project` + `components/project`: **65 files**, 12,305 LOC, 3 routes (`/project`, `/project/new`, `/project/live`), 31 prod / 45 test importers | `app/projects` + `components/projects`: **8 files**, 924 LOC, 5 routes (`/projects`, `/projects/[projectId]/*`, `/projects/join`), 0 prod / 6 test importers | `projects -> project`: **4** (`app/projects/*` imports `components/project/*`) | **Naming split + historical route remnant** (`/project` already redirects to `/projects`; `/project/live` is a legacy F122 smoke page; `components/projects/` only has 3 files) | **Consolidate.** Move the 2 active files in `components/projects/` into `components/project/`, delete unused `project-more-menu.tsx` (after updating `motion-legacy-allowlist.txt`), and retire `/project/live` once smoke tests migrate. |
| 4 | `research` vs `research-studio` | `app/research` + `components/research`: **7 files**, 379 LOC, 3 routes (`/research`, `/research/new`, `/research/[sessionId]/[stage]`) | `components/research-studio`: **47 files**, 5,401 LOC, 26 prod / 56 test importers | `app/research -> research-studio`: **6**; `components/research` prod importers: **0** (only `/preview/context-pack`) | **Active production module (`research-studio`) vs preview-only remnant (`components/research`)** | **Isolate/retire `components/research/` (4 files)** into preview namespace or delete once UC-0.2 Context Pack IA decision closes and `motion-legacy-allowlist.txt` is updated. Keep `app/research` + `components/research-studio`. |
| 5 | `agent` vs `agent-runtime` vs `agent-kernel` (+ `agent-interrupts`) | `app/agent` + `components/agent`: **6 files**, 938 LOC, 2 routes, 2 prod importers | `agent-runtime`: **7 files**, 1,379 LOC (0 prod, 1 preview, 0 test); `agent-kernel`: **4 files**, 924 LOC (1 prod, 1 preview, 9 test); `agent-interrupts`: **4 files**, 667 LOC (1 prod, 1 preview, 4 test) | **0** | **3 distinct active layers** (`agent` directory, `agent-kernel` approval cards, `agent-interrupts` forms) **+ 1 preview-only module (`agent-runtime`)** | **Keep `agent`, `agent-kernel`, `agent-interrupts` separate.** Gate/retire `components/agent-runtime/` (7 files) together with `/preview/agent-runtime`. |
| 6 | `studio` vs `ai-capability-studio` | `app/studio` + `components/studio`: **26 files**, 747 LOC, 22 routes (board, survey, design-workbench, feedback-drafts, plus redirects), 7 prod / 6 test importers | `components/ai-capability-studio` + `app/preview/ai-capability-studio`: **23 files**, 981 LOC, 7 preview routes, **0 prod** / 9 test importers | **0** | **Production multi-domain studio hub vs 100% preview-only prototype** | **Keep `app/studio/` as production hub.** Isolate `ai-capability-studio` behind preview guard; remove unused `components/studio/prototype-screen.tsx` once allowlist is updated. |
| 7 | `interview` vs `itv` | `components/interview`: **8 files**, 2,197 LOC, **0 prod / 0 preview / 0 test importers** (7/8 pinned in `motion-legacy-allowlist.txt`) | `app/itv` + `components/itv`: **64 files** (pre-Batch 1), 6,338 LOC, 7 routes, 5 prod / 44 test importers | **0** | **Genuine dead duplicate (`components/interview/` retired 2026-07-30 via `/studio/interview` redirect)** + 5 orphaned sub-views inside `components/itv/` from deleted `itv-workspace.tsx` | **Batch 1 (done in this PR):** Deleted 5 zero-ref files in `components/itv/` (848 LOC). **Batch 2:** Remove all 8 files of `components/interview/` (2,197 LOC) together with their `motion-legacy-allowlist.txt` entries. |

---

## 4. Phased Execution & Consolidation Plan

### Phase A (Batch 1 — Completed in This PR)
- **Zero-risk dead-code removal** (strictly 0 references across `apps/`, `packages/`, `scripts/`, `.harness/`, `tests/`, `e2e/`, and not present in `apps/web/scripts/motion-legacy-allowlist.txt`):
  - Deleted 5 orphaned sub-views of the previously removed `itv-workspace.tsx` (848 LOC total):
    1. `apps/web/components/itv/insight-report.tsx` (291 LOC)
    2. `apps/web/components/itv/interview-list.tsx` (136 LOC)
    3. `apps/web/components/itv/itv-view-switcher.tsx` (49 LOC)
    4. `apps/web/components/itv/live-record.tsx` (152 LOC)
    5. `apps/web/components/itv/virtual-persona.tsx` (220 LOC)

### Phase B (Batch 2 — Production Route Guarding for Preview & Kitchen-Sink)
- **Objective**: Close the 36 unguarded `/preview/*` and `/kitchen-sink` production routes without breaking Playwright e2e or local design-loop workflows.
- **Implementation**:
  1. Add a shared guard in `apps/web/middleware.ts` (or a root `apps/web/app/preview/layout.tsx` + `apps/web/app/kitchen-sink/page.tsx`) returning `404` (`notFound()`) when `process.env.NODE_ENV === "production" && process.env.WSX_ENABLE_PREVIEW_ROUTES !== "1"`.
  2. Set `WSX_ENABLE_PREVIEW_ROUTES=1` only in CI preview/design-loop Playwright jobs that explicitly test `/preview/*` or `/kitchen-sink`.
  3. Verify `verify:fullstack-smoke` and production Docker build reject `/preview/*` and `/kitchen-sink` with 404 by default.

### Phase C (Batch 3 — Dead Legacy Island & Allowlist Cleanup)
- **Objective**: Remove verified dead components currently blocked only by `apps/web/scripts/motion-legacy-allowlist.txt` or `.harness/scripts/lint-user-facing-error-text.mjs`.
- **Targets** (~3,100+ LOC):
  1. Delete entire `apps/web/components/interview/` legacy island (8 files, 2,197 LOC) and prune its 7 entries from `apps/web/scripts/motion-legacy-allowlist.txt`.
  2. Delete remaining orphaned `components/itv/` files (`itv-chain-nav.tsx`, `new-interview-wizard.tsx`, `digital-interview-create.tsx`) and prune their allowlist entries.
  3. Merge `apps/web/components/projects/` (2 active files) into `apps/web/components/project/` and delete unused `project-more-menu.tsx`.
  4. Delete unused `apps/web/components/studio/prototype-screen.tsx` and `apps/web/components/survey/{survey-evidence,survey-list}.tsx` alongside allowlist updates.

### Phase D (Batch 4 — Preview Component Isolation & `lib/mock/` Type/Data Split)
- **Objective**: Stop bundling preview-only components and mock fixtures into production client chunks.
- **Steps**:
  1. Move preview-only component trees (`components/research/`, `components/agent-runtime/`, `components/ai-capability-studio/`, `components/board-workspace-preview/`) under a dedicated `apps/web/components/_preview/` namespace (or archive obsolete signoff prototypes once removed from `ui-wiring-manifest.json`).
  2. Split domain types out of the top 10 production-imported `apps/web/lib/mock/*.ts` files (`files`, `tpl`, `rec`, `chat`, `skill`, `entry`, `itv`, `org-admin`, `agent-runtime`, `interview`) into `apps/web/lib/types/` or `@repo/contracts`.
  3. Add an ESLint `no-restricted-imports` ratchet rule banning new production imports from `@/lib/mock/*` outside `app/preview/**`, `app/dev/**`, `app/kitchen-sink/**`, and `tests/**`/`e2e/**`.

---

## 5. Verification Guardrails

Every PR executing Phases A–D must pass:
- `pnpm --filter web typecheck`
- `pnpm --filter web lint`
- `pnpm run audit:unused-files` (candidate count strictly decreases or stays flat)
- `node .harness/scripts/lint-contract-source.mjs` (generated contract mocks stay untouched)
- For Phase B+: Playwright preview/design-loop specs with `WSX_ENABLE_PREVIEW_ROUTES=1` and production 404 check with flag unset.
