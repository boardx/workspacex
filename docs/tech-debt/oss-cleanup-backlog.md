# WorkSpaceX Open-Source & Production Readiness Cleanup Backlog

> Single source of truth for the repository slimming, dead-code removal, English comment
> migration, and open-source boundary separation program.
>
> - **GitHub Epic**: [#8244](https://github.com/boardx/workspacex/issues/8244)
> - **Tracking Issues**: Phase 1 Archive & Dead Code [#8245](https://github.com/boardx/workspacex/issues/8245) · Phase 2A English Comments [#8246](https://github.com/boardx/workspacex/issues/8246) · Phase 2B Workflows/Harness/Preview [#8247](https://github.com/boardx/workspacex/issues/8247) · Phase 3 Stubs/Architecture/Ops Split [#8248](https://github.com/boardx/workspacex/issues/8248)
> - **Machine-readable live inventory**: [`asset-inventory.json`](./asset-inventory.json) (regenerated via `pnpm run audit:inventory`)
> - **Chinese comment ratchet baseline**: [`chinese-comments-baseline.json`](./chinese-comments-baseline.json) (enforced via `pnpm run audit:chinese-comments:check`)
> - **Control-plane harness slimming details**: [`.harness/state/harness-slim-backlog.md`](../../.harness/state/harness-slim-backlog.md)

## 1. Live Baseline Metrics (`origin/develop` @ `4d4badf81` vs Round 1)

| Metric | Baseline (Pre-Round 1) | After Round 1 | Target |
|---|---:|---:|---|
| Git tracked files | 29,869 | 29,868 (net: -8 dead files, +7 audit/backlog files) | -30% to -50% |
| Logical repository size | 1,101.72 MB (~1.16 GB) | ~1,101.6 MB | -60% or more |
| Historical artifacts (`phases/`, `evidence/`, `docs/evidence/`, `docs/design/`, `requirements/`, `skills/starter-packs/`) | 908.7 MB (13,112 files) | Tracked in Phase 1 Archive Epic | Archived to `workspacex-archive` / artifact storage |
| `.harness/scripts/` files | 873 | 873 (tracked in Phase 2) | Converge duplicate gates & scripts |
| GitHub Actions workflows | 82 (40 manual-only, 39 deploy) | 82 (tracked in Phase 2) | 10-15 primary entrypoints |
| API core assembly (`apps/api/src/kernel.module.ts`) | 3,916 lines | 3,916 lines (tracked in Phase 3) | Split by domain (< 2,000 lines/file) |
| Core runtime files with Chinese comments | 2,523 files / 27,098 blocks | 2,509 files / 26,972 blocks (**4 OSS packages at 0**) | 0 in all OSS runtime packages |
| Unreferenced source file candidates | 97 | 90 (-7 verified dead code files) | 0 verified dead files |

## 2. Classification Matrix (Delete / Archive / Split / Keep)

- **Delete**: No runtime, test, or historical retention value; verified zero references.
- **Archive**: Historical value only; move out of the daily development tree with traceability index preserved.
- **Split**: Active value belonging to an optional extension, internal cloud/ops plane, or standalone tooling repo.
- **Replace-then-Delete**: Currently wired in production/runtime; must be replaced by durable implementation before removal.
- **Keep**: Core open-source product runtime, contracts, database migrations, self-host tooling, security & verification gates.

### Round 1 Completed Actions

1. **Automated Audit Suite & Gates (`scripts/audit/`)**
   - `pnpm run audit:repository-size` — directory footprint, archive buckets, and >2000-line file check.
   - `pnpm run audit:unused-files` — static import-graph detector for unreferenced source files.
   - `pnpm run audit:obsolete-workflows` — GitHub Actions trigger & consolidation lane classifier.
   - `pnpm run audit:chinese-comments` and `pnpm run audit:chinese-comments:check` — lexical CJK comment scanner with ratchet baseline and clean-package enforcement (ignores UI strings/i18n).
   - `pnpm run audit:inventory` — regenerates `docs/tech-debt/asset-inventory.json`.
2. **Verified Dead Code Removal (8 files)**
   - `apps/api/src/infrastructure/artifacts-steering/system-artifact-clock.ts`
   - `apps/api/src/infrastructure/recording/in-memory-asr-usage-meter.ts`
   - `apps/web/components/interview/interview-view-switcher.tsx`
   - `apps/web/components/itv/itv-workspace.tsx`
   - `apps/web/components/project/workspace-communication-actions.tsx`
   - `apps/web/components/survey/survey-view-switcher.tsx`
   - `apps/web/components/whiteboard/whiteboard-renderer.tsx`
   - `canonical-control.review.provenance.json`
3. **English Comment Migration — Batch 1 (4 Core Packages at 0 Chinese Comments)**
   - `packages/whiteboard-core/src/` (0)
   - `packages/fabric-markdown/src/` (12 files, 120 blocks -> 0)
   - `packages/dev-mode-accounts/src/` (1 file, 5 blocks -> 0)
   - `packages/cloud-deploy/src/` (1 file, 1 block -> 0)
   - Enforced in `docs/tech-debt/chinese-comments-baseline.json` (`cleanEnforcedPrefixes`).

## 3. Prioritized Technical Debt Backlog

### Phase 1 — Clear Historical Burden & Low-Risk Redundancy (Weeks 1-2)

| ID | Category | Priority | Scope & Measured Footprint | Risk | Verification / Exit Criteria |
|---|---|---|---|---|---|
| `TD-001` | Archive | P0 | Historical phase evidence & UI previews: `phases/*/ui-preview*` (1,457 files, 363.76 MB), `phases/*/evidence/` (1,227 files, 133.17 MB), `phases/*/sprints/` (864 files, 122.13 MB) | Medium | Update harness evidence index reader first; archive to `workspacex-archive`; `pnpm run verify:harness` green |
| `TD-002` | Archive | P0 | Root `evidence/` (3,921 files, 169.71 MB) and `docs/evidence/` (3,056 files, 51.03 MB) | Medium | Retain summary index & representative samples; confirm no active test/lint reads archived paths |
| `TD-003` | Archive | P1 | Historical starter-pack snapshots in `skills/starter-packs/` (164 files, 113.11 MB) | Medium | Audit `lint:shipped-pack-version` & runtime loader; keep active release versions only; `pnpm run lint:shipped-pack-version` green |
| `TD-004` | Archive | P1 | Superseded `docs/design/` drafts (1,315 files, 29.54 MB), implemented `requirements/` (545 files, 5.70 MB), and `reference/` (1.20 MB) | Low | Preserve ADRs, active specs, and index links; `pnpm run verify:harness` green |
| `TD-005` | Delete | P1 | Remaining 90 unreferenced source candidates in `apps/api/src`, `apps/web/components`, `apps/web/lib` (including legacy mock/prototype components & unwired use cases) | Medium | Cross-check symbol refs, dynamic imports, `contract-route-coverage-allowlist.json`, and `motion-legacy-allowlist.txt`; full typecheck + unit + e2e smoke green |

### Phase 2 — Eliminate Code Redundancy, Converge CI & Migrate Comments (Weeks 3-5)

| ID | Category | Priority | Scope & Measured Footprint | Risk | Verification / Exit Criteria |
|---|---|---|---|---|---|
| `TD-006` | English Comments | P1 | Batch 2: `packages/local-runtime/src/` (26 files, 337 blocks) and `packages/contracts/src/` (88 files, 4,281 blocks) | Low | Add both packages to `cleanEnforcedPrefixes`; `pnpm run audit:chinese-comments:check` + `turbo run typecheck test` green |
| `TD-007` | English Comments | P1 | Batch 3: `apps/api/src/` (1,451 files, 12,272 blocks) — domain by domain (`identity`, `project`, `chat`, `agent`, `canvas`, `whiteboard`, `files`, `research`, `interview`, `survey`) | Low | Per-domain PRs; ratchet baseline strictly decreases each PR; `apps/api` typecheck + tests green |
| `TD-008` | English Comments | P1 | Batch 4: `apps/web/{app,components,lib}/` (926 files, 9,540 blocks) — comments only, preserving Chinese UI copy & i18n dictionaries | Low | Per-domain PRs; `apps/web` typecheck + UI tests green; zero UI copy regressions |
| `TD-009` | Split / Dedupe | P1 | Frontend preview/dev/mock isolation & overlapping module audit: `apps/web/app/{preview,dev,kitchen-sink}`, `apps/web/lib/mock/`, and module pairs (`chat`/`workspace-messaging`, `canvas`/`whiteboard`, `project`/`projects`, `studio`, `interview`/`itv`) | Medium | Dependency graph verified; keep/redirect active routes; `verify:fullstack-smoke` green |
| `TD-010` | DevOps | P1 | Converge 82 GitHub Actions workflows (39 deploy, 18 maintenance, 7 ci, 7 release, 5 regression) into 10-15 reusable entrypoints | Medium | Migrate required checks & external callers before removing legacy workflows; dry-run dispatch verified |
| `TD-011` | Harness | P2 | Converge `.harness/scripts/` (873 files) per `.harness/state/harness-slim-backlog.md` and remove derived state files from git | Medium | Mutation probe (`H-00`) parity before and after consolidation |

### Phase 3 — Production Hardening & Open-Source Boundary Separation (Weeks 6-8)

| ID | Category | Priority | Scope & Measured Footprint | Risk | Verification / Exit Criteria |
|---|---|---|---|---|---|
| `TD-012` | Replace-then-Delete | P0 | Replace production-wired asset governance stubs (`in-memory-asset-governance-repository.ts`, `in-memory-review-clock-repository.ts`, `always-active-asset-owner-status.ts`, `always-passing-asset-gate-status.ts`) with persistent PG implementations | High | Integration & RLS tests pass; migration idempotency green; stubs moved to tests or removed |
| `TD-013` | Replace-then-Delete | P1 | Audit and replace remaining active `in-memory-*` stores in `apps/api/src/infrastructure/` (session, candidate, consent-token, withdrawal, mcp-tool, rate-limiter) where multi-instance durability is required | High | Multi-instance/restart persistence tests pass |
| `TD-014` | Architecture | P1 | Split `apps/api/src/kernel.module.ts` (3,916 lines) and oversized contract files (`agent-runtime.ts`, `interview.ts`, `org-admin.ts`) into domain modules under the 2,000-line ceiling | High | `apps/api` full test suite, contract route coverage, and `verify:fullstack-smoke` green |
| `TD-015` | Split | P1 | Extract internal operations plane (`apps/coord-gateway`, `apps/devportal`, `apps/ops-console`, `apps/ops-telemetry`, `packages/coord-*`) into standalone build / `workspacex-cloud` repo | Medium | `pnpm run lint:production-not-on-ops` + standalone build of core OSS workspace without ops packages green |

## 4. Mandatory Safety & Verification Guardrails

Every cleanup PR MUST verify:
1. **Core product builds and passes tests**: `turbo run typecheck` and affected package test suites pass.
2. **Harness and OSS boundaries stay green**: `pnpm run lint:production-not-on-ops`, `pnpm run lint:contracts-no-workspace-deps`, `pnpm run lint:ee-boundary`, `pnpm run lint:oss-secret-scan`, `pnpm run lint:self-host-compose`.
3. **Comment migration ratchet never regresses**: `pnpm run audit:chinese-comments:check` passes.
4. **Database migrations remain intact**: never delete historical SQL migrations; upgrade path from previous releases stays testable.
5. **No silent history rewrite**: removing files from `develop` is reversible via git; any future git history rewrite (`git filter-repo`) requires a dedicated ADR and human sign-off.
