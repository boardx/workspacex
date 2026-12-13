# GitHub Actions Workflow Convergence Plan (TD-010)

- **Tracking Issue**: Refs #8247 (Parent Epic #8244)
- **Audit Date**: 2026-12-13
- **Baseline Ref**: `origin/develop` (`4d4badf81`)
- **Scope**: All **82** `.github/workflows/*.yml` files (excluding non-workflow docs `CLOUD-BUILD-ONLY.md`, `RELEASE-DRAFT.md`, and `examples/`)

## 1. Executive Summary

The repository currently carries **82 GitHub Actions workflows** totaling **11,112 lines of YAML**. Over 35% (29/82) are CN release/packaging/transfer/MVP/diagnostic variants accumulated during the Oct–Nov 2026 CN release rollout, and another 26% (21/82) are fragmented regression/evidence lanes.

Converging these into **13 primary entrypoints** (within the 10–15 target) delivers an **84% reduction** in top-level workflow surface area while preserving 100% of required checks, deployment guards, and active manual release paths:

| Disposition | Count | Share | Summary |
|---|---:|---:|---|
| **KEEP** (Target Entrypoint) | 13 | 15% | Primary entrypoints across `ci`, `security`, `regression`, `build`, `release`, `deploy`, `self-host`, `desktop`, `maintenance` |
| **MERGE** (Consolidate / Parameterize) | 43 | 52% | Fold into target entrypoints via `workflow_dispatch` inputs, matrix/path filters, or internal `workflow_call` modules |
| **DELETE** (Archive / Remove) | 26 | 31% | 2 removed in Batch 1 (0-ref/0-run orphans); 24 queued in Batches 2–4 with co-deleted tests/scripts |
| **Total** | **82** | **100%** | Every workflow mapped with trigger, check, caller, and cross-reference evidence |

### Top Consolidation Wins

1. **CN Release & Packaging Cluster (29 → 2 entrypoints, −93%)**: Consolidate 14 active CN build/archive/HK-transfer/promote workflows into `release-cn.yml` + `promote-cn-production.yml`, and retire 15 obsolete CN workflows (disabled `prepare-cn-release.yml`, incident-specific `f0eb` pair, Oct 2026 CN MVP experiments, one-off diagnostics, and micro PR test files).
2. **Regression & Evidence Lanes (21 → 3 entrypoints, −86%)**: Keep `harness-acceptance.yml` + `hourly-regression-report.yml` + `real-model-chat-evidence.yml`; collapse 3 board acceptance files into 1 parameterized lane, inline 6 tiny (`30–55L`) `workflow_call`-only wrappers, and unify 4 manual DevApp/real-model evidence workflows behind a `suite` dispatch input.
3. **Cloud/Edge & DevApp Deployments (11 → 2 entrypoints, −82%)**: Unify `deploy-devportal.yml`, `deploy-home.yml`, and `deploy-coord-gateway.yml` (identical validate+deploy structure) into one parameterized `deploy-cloud-surfaces.yml`, and unify the 4 manual `devapp-*` operator workflows.
4. **Self-Host & Desktop Packaging (7 → 2 entrypoints, −71%)**: Merge `minimal-docker-release-test.yml`, `unified-release-tests.yml`, and `web-only-release-tests.yml` into `self-host-upgrade-drill.yml`; merge `publish-desktop-oss.yml` into `desktop-tauri.yml`.

## 2. Branch Protection, Rulesets & Required Checks Audit

Legacy Branch Protection API (`branches/{develop,main}/protection`) returns `404 Branch not protected` because `boardx/workspacex` (default branch: **`develop`**) enforces protections exclusively via **GitHub Repository Rulesets** (5 active rulesets audited via `gh api repos/boardx/workspacex/rulesets`):

| Ruleset ID | Name | Target | Enforcement | Required Gate / Guard | Providing Workflow(s) |
|---:|---|---|---|---|---|
| `19965430` | `main` | `~DEFAULT_BRANCH` (`develop`) | `active` | **6 Required Status Checks**: `verify-control-plane`, `verify-affected`, `verify-full-compile`, `merge-gate`, `backend-required`, `queue-ready` | **`harness-verify.yml`** (sole provider of all 6 checks) |
| `26262460` | `develop-merge-queue` | `refs/heads/develop` | `active` | GitHub Merge Queue (`ALLGREEN`, 90m timeout) | **`harness-verify.yml`** (`merge_group` trigger) |
| `24331972` | `cn-main-cn-promotion-guard` | `refs/heads/main-cn` | `active` | Required deployment environment: **`production-cn-promotion`** | **`promote-cn-production.yml`** (primary); also referenced by `release-cn-fixed.yml`, `release-cn-continuation.yml`, `cn-release-mvp-{approved-preparation,bridge}.yml`, `cn-single-host-readonly-diagnostic.yml`, `devapp-probe.yml` |
| `24331664` | `cn-prepared-immutable` | `refs/tags/cn-prepared-*` | `active` | Tag update/deletion blocked | Native GitHub ruleset (supersedes `cn-release-tag-proof.yml`) |
| `24316662` | `cn-release-proof-immutable` | `refs/tags/cn-release-proof-*` | `active` | Tag update/deletion blocked | Native GitHub ruleset (supersedes `cn-release-tag-proof.yml`) |

### Policy v5 Guardrails (`.harness/scripts/ci-lightweight-graph.mjs`)

Every PR/merge-queue run executes `node .harness/scripts/ci-lightweight-graph.mjs` inside `harness-verify.yml#verify-control-plane`, which mechanically enforces:
- `harness-verify.yml` MUST admit both `pull_request` and `merge_group` on `develop` and define all 6 required job IDs from `.harness/config/ci-check-policy.json` without custom `name:` overrides or `continue-on-error`.
- No `pull_request` / `merge_group` workflow targeting `develop` may introduce job matrices or heavy commands (`playwright`, `docker build/compose`, `verify:harness`, `self-host-upgrade-drill`, etc.).
- No `workflow_run` (`in_progress`) supervisor may attach to `harness-verify`, `backend-gates`, or `harness-acceptance`.

## 3. Proposed Target Architecture (13 Primary Entrypoints)

| # | Domain | Target Entrypoint | Triggers | Role & Absorbed Workflows |
|---:|---|---|---|---|
| 1 | `ci` | `harness-verify.yml` | `pull_request`, `merge_group` | Sole merge-queue & required-check gate (all 6 required checks). Absorbs path-filtered PR checks from `web-runtime-contracts.yml` and `deep-agent-tests.yml` (fast unit lane). |
| 2 | `ci` | `pr-auto-merge.yml` | `pull_request_target` | Isolated auto-merge enabler (kept separate for `pull_request_target` security boundary). |
| 3 | `security` | `dco.yml` | `pull_request` | External contributor DCO sign-off check (Decision D20); future anchor for security/governance gates. |
| 4 | `regression` | `harness-acceptance.yml` | `schedule` (hourly), `workflow_dispatch` | Full-regression orchestrator. Consolidates `backend-gates`, 3 `board-*` lanes, `billing-cashier-glue`, `skill-files-e2e`, `whiteboard-outbox-browser`, `native-cwd-probe`, `home-gates`, `cn-content-sync-tests`, `cn-release-simulation`, `archive-bridge-tests`. |
| 5 | `regression` | `hourly-regression-report.yml` | `workflow_run` | Failure reporter for `harness-acceptance` completion (must stay separate for `workflow_run`). |
| 6 | `regression` | `real-model-chat-evidence.yml` | `workflow_dispatch` | Unified trusted real-model / DevApp evidence & probe entrypoint (`suite` input absorbs `aidt-devapp-acceptance`, `live-evidence`, `s013`, `s016`, `devapp-probe`). |
| 7 | `build` | `image-release.yml` | `workflow_call`, `workflow_dispatch` | Unified container image build/manifest/alias/push pipeline (absorbs `shared-release-images.yml`, `image-tag-alias.yml`). |
| 8 | `release` | `release-cn.yml` | `workflow_dispatch` | Unified CN release preparation, packaging, archive export & HK transfer orchestrator (absorbs `build-cn-release-artifacts`, `build-cn-image-candidates`, `export-cn-image-archives`, `transfer-cn-candidates-via-hongkong`, `cloud-build-only`, `cn-linux-runtime-package`, `cn-package-runtime`, `refresh-cn-candidate-proof`). |
| 9 | `deploy` | `promote-cn-production.yml` | `workflow_dispatch` | Protected CN production promotion & deploy (`production-cn-promotion` + `production-cn` envs; absorbs `deploy-cn-production`, `release-cn-fixed`, `release-cn-continuation`). |
| 10 | `deploy` | `deploy-devportal.yml` → `deploy-cloud-surfaces.yml` | `pull_request`, `workflow_dispatch` | Parameterized cloud/edge surface validate + deploy (`target: devportal | home | coord-gateway | devapp`; absorbs `deploy-home`, `deploy-coord-gateway`, and 4 `devapp-*` operator workflows). |
| 11 | `self-host` | `self-host-upgrade-drill.yml` | `workflow_dispatch`, `workflow_call` | Unified self-host upgrade & Docker release verification (absorbs `minimal-docker-release-test`, `unified-release-tests`, `web-only-release-tests`). |
| 12 | `desktop` | `desktop-tauri.yml` | `push`, `pull_request`, `workflow_dispatch` | Cross-platform Tauri/Rust desktop build, verification & OSS publish (absorbs `publish-desktop-oss`, `local-windows`). |
| 13 | `maintenance` | `home-live.yml` | `schedule` (daily), `workflow_dispatch` | Scheduled synthetic live-site health & maintenance monitor. |

## 4. Phased Execution Batches & Risk Controls

### Batch 1 — Safe Zero-Ref / Zero-Run Orphan Removal (Executed in this PR)
- **`batch-integration-pilot.yml`**: 0 repo references (filename or stem), 0 GitHub Actions runs ever, `workflow_dispatch`-only pilot superseded by native `develop-merge-queue` ruleset `#26262460`.
- **`office-editing-real-model-evidence.yml`**: 0 repo references (filename or stem), 0 GitHub Actions runs ever, `workflow_dispatch`-only stale probe from 2026-09-08.
- **Verification**: `node .harness/scripts/ci-lightweight-graph.mjs`, `pnpm run lint:root-router`, `pnpm run lint:oss-secret-scan`.

### Batch 2 — Retired Stubs, Disabled Legacy & Incident One-Offs (13 workflows)
Requires co-deleting/updating unit tests that assert the YAML files exist:
- Retired CI stubs: `ci-fail-fast.yml` (update `.harness/scripts/ci-fail-fast.{mjs,test.ts}`), `ci-pr-queue-plan.yml` (update `.harness/scripts/lib/pr-queue.test.ts`).
- Disabled legacy release: `prepare-cn-release.yml` (already `disabled_manually` in GitHub Actions; update 7 `.harness/scripts/vm/*.test.ts` + `.github/scripts/cn-auto-release*.mjs` + `tests/test_prepare_manual_gate.py`).
- Hardcoded `f0eb` incident one-offs: `cn-exact-f0eb-preflight.yml`, `preserve-cn-f0eb-originals.yml` (co-delete `tests/test_cn_exact_f0eb_github.py`, `tests/test_preserve_cn_f0eb_originals.py`, update `.harness/scripts/ci-branch-routing.test.ts`).
- One-off probes/backports/diagnostics: `build-directory-web.yml`, `cn-release-tag-proof.yml`, `cn-single-host-readonly-diagnostic.yml`, `cn-single-host-readonly-tests.yml`, `diagnose-cn-agent-postbuild.yml`, `diagnose-cn-image-candidate.yml`, `devapp-sandbox-cjk-pdf-probe.yml`, `mirror-minio-controlled-registry.yml`.

### Batch 3 — Consolidate Micro-PR Tests, Reusable Regression & Cloud Surface Deploys (25 workflows)
- Merge `deploy-home.yml` & `deploy-coord-gateway.yml` into parameterized `deploy-cloud-surfaces.yml`.
- Merge `publish-desktop-oss.yml` & `local-windows.yml` into `desktop-tauri.yml`.
- Merge `minimal-docker-release-test.yml`, `unified-release-tests.yml`, `web-only-release-tests.yml` into `self-host-upgrade-drill.yml`.
- Inline/merge `billing-cashier-glue.yml`, `skill-files-e2e.yml`, `whiteboard-outbox-browser.yml`, `native-cwd-probe.yml`, `board-manual-acceptance.yml`, `board-native-acceptance.yml`, `home-gates.yml`, `deep-agent-tests.yml`, `web-runtime-contracts.yml` into `harness-acceptance.yml` / `harness-verify.yml`.
- Fold 7 micro PR contract test workflows (`cn-complete-runtime-{bootstrap,carrier,installer}.yml`, `cn-release-mvp-private-input.yml`, `hk-transfer-performance-tests.yml`, `maintenance-release-identity.yml`, `proof-refresh-tests.yml`) into unified release-contract test runner.

### Batch 4 — Consolidate CN Release Pipeline, CN MVP & DevApp Ops (29 workflows)
- Unify CN release preparation/packaging/HK transfer (`build-cn-release-artifacts`, `build-cn-image-candidates`, `export-cn-image-archives`, `transfer-cn-candidates-via-hongkong`, `cloud-build-only`, `cn-linux-runtime-package`, `cn-package-runtime`, `refresh-cn-candidate-proof`, `shared-release-images`, `image-tag-alias`) under `release-cn.yml` + `image-release.yml`.
- Unify CN production promotion (`deploy-cn-production`, `release-cn-fixed`, `release-cn-continuation`) into `promote-cn-production.yml` while preserving `production-cn-promotion` deployment env for ruleset `#24331972`.
- Retire the 4 remaining Oct 2026 CN MVP workflows (`cn-release-mvp*.yml`) after updating `tests/test_cn_mvp_installation_closure.py` and MVP scripts.
- Unify DevApp ops (`devapp-configure-billing`, `devapp-install-trusted-scripts`, `devapp-exact-source`, `devapp-exact-executor`) and real-model evidence suites (`aidt-devapp-acceptance`, `live-evidence`, `s013`, `s016`, `devapp-probe`).

## 5. Complete 82-Workflow Audit & Disposition Matrix

| # | Workflow | Lines | Triggers | Jobs | Required Check / Env | Callers (`workflow_call`) | Repo Refs | GH State | Disposition | Batch | Target Entrypoint | Rationale |
|---:|---|---:|---|---:|---|---|---:|---|---|---|---|---|
| 1 | `aidt-devapp-acceptance.yml` | 360 | `workflow_dispatch` | 3 | env: `aidt-devapp-qa` | — | 2 | `active` | **MERGE** | Batch 4 | `real-model-chat-evidence.yml` | Manual `aidt-devapp-qa` acceptance lane; fold as `suite=aidt-devapp` in unified real-model/devapp evidence entrypoint. |
| 2 | `archive-bridge-tests.yml` | 294 | `pull_request`, `workflow_dispatch`, `workflow_call` | 2 | — | `harness-acceptance.yml` | 9 | `active` | **MERGE** | Batch 4 | `harness-acceptance.yml` | CN archive-bridge contract & browser tests (`pull_request` + `workflow_call` from `harness-acceptance`); fold PR contracts into `harness-verify` and browser into `harness-acceptance`. |
| 3 | `backend-gates.yml` | 558 | `workflow_dispatch`, `workflow_call` | 10 | — | `harness-acceptance.yml` | 100 | `active` | **MERGE** | Batch 3 | `harness-acceptance.yml (reusable)` | Reusable (`workflow_call`) called by `harness-acceptance.yml`; keep as internal reusable module or consolidate under regression suite. |
| 4 | `batch-integration-pilot.yml` | 54 | `workflow_dispatch` | 1 | — | — | 0 | `active` | **DELETE** | Batch 1 (Removed) | `N/A (orphan)` | 0 repo refs, 0 GitHub Actions runs ever, `workflow_dispatch`-only pilot superseded by native `develop-merge-queue` ruleset #26262460. |
| 5 | `billing-cashier-glue.yml` | 55 | `workflow_dispatch`, `workflow_call` | 2 | — | `harness-acceptance.yml` | 6 | `active` | **MERGE** | Batch 3 | `harness-acceptance.yml` | 55-line `workflow_call` called only by `harness-acceptance.yml`; inline job or fold into `backend-gates` reusable. |
| 6 | `board-acceptance.yml` | 187 | `workflow_dispatch`, `workflow_call` | 7 | — | `harness-acceptance.yml` | 53 | `active` | **MERGE** | Batch 3 | `harness-acceptance.yml (reusable)` | Reusable (`workflow_call`) called by `harness-acceptance.yml`; merge with `board-manual-acceptance` & `board-native-acceptance` via `lane` input. |
| 7 | `board-manual-acceptance.yml` | 130 | `workflow_dispatch` | 4 | — | — | 32 | `active` | **MERGE** | Batch 3 | `harness-acceptance.yml (reusable)` | Manual-only board visual/perf/collab lanes; fold into parameterized `board-acceptance` reusable/dispatch lane. |
| 8 | `board-native-acceptance.yml` | 456 | `workflow_dispatch` | 7 | — | — | 52 | `active` | **MERGE** | Batch 3 | `harness-acceptance.yml (reusable)` | Manual-only heavy native VM board suites; fold into parameterized `board-acceptance` dispatch lane. |
| 9 | `build-cn-image-candidates.yml` | 248 | `workflow_dispatch` | 3 | — | — | 15 | `active` | **MERGE** | Batch 4 | `release-cn.yml` | CN candidate image exporter; consolidate into `release-cn.yml` + `image-release.yml`. |
| 10 | `build-cn-release-artifacts.yml` | 600 | `workflow_call`, `workflow_dispatch` | 8 | env: `production-cn-build` | `release-cn.yml`, `shared-release-images.yml` | 16 | `active` | **MERGE** | Batch 4 | `release-cn.yml (reusable)` | 600-line artifact builder called by `release-cn.yml` & `shared-release-images.yml`; merge into `release-cn.yml` / `image-release.yml`. |
| 11 | `build-directory-web.yml` | 102 | `workflow_dispatch` | 3 | env: `production-cn-build` | — | 36 | `active` | **DELETE** | Batch 2 | `N/A (backport one-off)` | One-off CN directory web backport workflow (2026-10-15); superseded by unified `release-cn.yml`. |
| 12 | `ci-fail-fast.yml` | 11 | `workflow_dispatch` | 1 | — | — | 2 | `active` | **DELETE** | Batch 2 | `N/A (retired)` | 11-line retired stub (`echo "Per-run long-lived supervision retired..."`). Co-delete with `.harness/scripts/ci-fail-fast.mjs` & `.test.ts`. |
| 13 | `ci-pr-queue-plan.yml` | 14 | `workflow_dispatch` | 1 | — | — | 1 | `active` | **DELETE** | Batch 2 | `N/A (diagnostic)` | 14-line stub that only runs `cat .harness/config/ci-check-policy.json`. Co-delete after updating `.harness/scripts/lib/pr-queue.test.ts`. |
| 14 | `cloud-build-only.yml` | 95 | `workflow_dispatch` | 2 | — | — | 4 | `active` | **MERGE** | Batch 4 | `release-cn.yml` | 95-line manual cloud-build-only stage; fold as `mode=cloud-build-only` in `release-cn.yml`. |
| 15 | `cn-complete-runtime-bootstrap.yml` | 22 | `pull_request` | 1 | — | — | 0 | `active` | **DELETE** | Batch 3 | `N/A (micro-test)` | 22-line PR micro-workflow (0 refs); consolidate contract test into `archive-bridge-tests` / `harness-verify` and delete. |
| 16 | `cn-complete-runtime-carrier.yml` | 22 | `pull_request` | 1 | — | — | 0 | `active` | **DELETE** | Batch 3 | `N/A (micro-test)` | 22-line PR micro-workflow (0 refs); consolidate contract test into `archive-bridge-tests` / `harness-verify` and delete. |
| 17 | `cn-complete-runtime-installer.yml` | 23 | `pull_request` | 1 | — | — | 0 | `active` | **DELETE** | Batch 3 | `N/A (micro-test)` | 23-line PR micro-workflow (0 refs); consolidate contract test into `archive-bridge-tests` / `harness-verify` and delete. |
| 18 | `cn-content-sync-tests.yml` | 51 | `workflow_dispatch`, `workflow_call` | 1 | — | `harness-acceptance.yml` | 1 | `active` | **MERGE** | Batch 4 | `harness-acceptance.yml` | 51-line CN content-sync test (`workflow_call` from `harness-acceptance.yml`); inline into release-contract suite. |
| 19 | `cn-exact-f0eb-preflight.yml` | 60 | `pull_request` | 1 | — | — | 6 | `active` | **DELETE** | Batch 2 | `N/A (incident one-off)` | Hardcoded to commit `f0eb`, label `cn-exact-f0eb-preflight-38251278777`, and branch `worker/codex-cn-autonomous-release`. Co-delete with `tests/test_cn_exact_f0eb_github.py` & `ci-branch-routing.test.ts`. |
| 20 | `cn-linux-runtime-package.yml` | 66 | `workflow_dispatch`, `pull_request` | 1 | — | — | 4 | `active` | **MERGE** | Batch 4 | `release-cn.yml` | Linux runtime packager (`pull_request` + `workflow_dispatch`); consolidate with `cn-package-runtime.yml` into `release-cn.yml`. |
| 21 | `cn-package-runtime.yml` | 89 | `workflow_dispatch`, `pull_request` | 1 | — | — | 1 | `active` | **MERGE** | Batch 4 | `release-cn.yml` | Deterministic Linux repo packager (`pull_request` + `workflow_dispatch`); merge with `cn-linux-runtime-package.yml`. |
| 22 | `cn-release-mvp-approved-preparation.yml` | 42 | `workflow_dispatch` | 1 | env: `production-cn-promotion` | — | 1 | `active` | **DELETE** | Batch 4 | `N/A (MVP experiment)` | Oct 2026 CN MVP preparation (`production-cn-promotion`); superseded by `promote-cn-production.yml`. |
| 23 | `cn-release-mvp-bridge.yml` | 42 | `workflow_dispatch` | 1 | env: `production-cn-promotion` | — | 1 | `active` | **DELETE** | Batch 4 | `N/A (MVP experiment)` | Oct 2026 CN MVP evidence bridge (`production-cn-promotion`); superseded by `promote-cn-production.yml`. |
| 24 | `cn-release-mvp-host-capability.yml` | 23 | `workflow_dispatch` | 1 | — | — | 0 | `active` | **DELETE** | Batch 4 | `N/A (MVP experiment)` | 23-line CN MVP host inspector (referenced by `tests/test_cn_mvp_installation_closure.py`); co-delete with MVP suite. |
| 25 | `cn-release-mvp-private-input.yml` | 22 | `pull_request` | 1 | — | — | 0 | `active` | **DELETE** | Batch 3 | `N/A (MVP micro-test)` | 22-line PR micro-workflow (0 refs); merge test into `harness-verify` or delete with CN MVP suite. |
| 26 | `cn-release-mvp.yml` | 38 | `workflow_dispatch` | 1 | — | — | 1 | `active` | **DELETE** | Batch 4 | `N/A (MVP experiment)` | Oct 2026 CN MVP coordinator superseded by `release-cn.yml`; co-delete with MVP scripts/tests. |
| 27 | `cn-release-simulation.yml` | 233 | `workflow_dispatch`, `workflow_call` | 3 | — | `harness-acceptance.yml` | 59 | `active` | **MERGE** | Batch 4 | `harness-acceptance.yml` | CN release simulation (`workflow_call` from `harness-acceptance.yml`); consolidate into release-contract test suite. |
| 28 | `cn-release-tag-proof.yml` | 117 | `workflow_dispatch` | 1 | — | — | 1 | `active` | **DELETE** | Batch 2 | `N/A (one-off proof)` | One-off tag immutability proof workflow (2026-10-02); rulesets #24331664 & #24316662 now enforce tag immutability natively. |
| 29 | `cn-single-host-readonly-diagnostic.yml` | 51 | `workflow_dispatch` | 2 | env: `production-cn-promotion` | — | 2 | `active` | **DELETE** | Batch 2 | `N/A (one-off diagnostic)` | Header states: `One user-approved invocation; future runs require fresh approval.` Archive/delete with its offline test. |
| 30 | `cn-single-host-readonly-tests.yml` | 22 | `pull_request` | 1 | — | — | 0 | `active` | **DELETE** | Batch 2 | `N/A (micro-test)` | 22-line PR test for `cn-single-host-readonly-diagnostic.yml` (0 refs); co-delete with parent diagnostic. |
| 31 | `dco.yml` | 31 | `pull_request` | 1 | — | — | 5 | `active` | **KEEP** | Keep | `dco.yml` | Lightweight fork-PR DCO sign-off gate (Decision D20); can later co-locate with future security/governance checks. |
| 32 | `deep-agent-tests.yml` | 72 | `push`, `pull_request`, `workflow_dispatch` | 1 | — | — | 4 | `active` | **MERGE** | Batch 3 | `harness-verify.yml / harness-acceptance.yml` | 72-line pytest gate (`apps/deep-agent-service/**`); fold path-filtered PR check into `harness-verify` affected lane or `backend-gates`. |
| 33 | `deploy-cn-production.yml` | 68 | `workflow_dispatch` | 1 | env: `production-cn` | — | 9 | `active` | **MERGE** | Batch 4 | `promote-cn-production.yml` | 68-line manual `production-cn` deploy; merge as final stage/mode of `promote-cn-production.yml`. |
| 34 | `deploy-coord-gateway.yml` | 139 | `pull_request`, `workflow_dispatch` | 2 | — | — | 8 | `active` | **MERGE** | Batch 3 | `deploy-devportal.yml (→ deploy-cloud-surfaces.yml)` | 139-line identical validate+deploy pattern for `coord-gateway`; parameterize into unified cloud-surface deploy workflow. |
| 35 | `deploy-devportal.yml` | 125 | `pull_request`, `workflow_dispatch` | 2 | — | — | 55 | `active` | **KEEP** | Keep | `deploy-devportal.yml (→ deploy-cloud-surfaces.yml)` | Cloudflare Pages deploy for `develop.boardx.us`; target parameterized cloud-surface deploy entrypoint (absorbs `deploy-home` & `deploy-coord-gateway`). |
| 36 | `deploy-home.yml` | 72 | `pull_request`, `workflow_dispatch` | 2 | — | — | 3 | `active` | **MERGE** | Batch 3 | `deploy-devportal.yml (→ deploy-cloud-surfaces.yml)` | 72-line identical validate+deploy pattern for `apps/home`; parameterize into unified cloud-surface deploy workflow. |
| 37 | `desktop-tauri.yml` | 75 | `workflow_dispatch`, `push`, `pull_request` | 2 | — | — | 0 | `active` | **KEEP** | Keep | `desktop-tauri.yml` | Primary macOS + Windows Tauri/Rust desktop build workflow; target desktop entrypoint. |
| 38 | `devapp-configure-billing.yml` | 69 | `workflow_dispatch` | 1 | env: `devapp-trusted-scripts` | — | 2 | `active` | **MERGE** | Batch 4 | `deploy-cloud-surfaces.yml (devapp ops)` | Manual `devapp-trusted-scripts` billing config; fold into parameterized devapp admin/ops action. |
| 39 | `devapp-exact-executor.yml` | 82 | `workflow_dispatch` | 1 | — | — | 2 | `active` | **MERGE** | Batch 4 | `deploy-cloud-surfaces.yml (devapp ops)` | Manual devapp exact-executor; fold into parameterized devapp deploy action. |
| 40 | `devapp-exact-source.yml` | 60 | `workflow_dispatch` | 1 | — | — | 4 | `active` | **MERGE** | Batch 4 | `deploy-cloud-surfaces.yml (devapp ops)` | Manual devapp exact-source deploy; fold into parameterized devapp deploy action. |
| 41 | `devapp-install-trusted-scripts.yml` | 91 | `workflow_dispatch` | 1 | env: `devapp-trusted-scripts` | — | 7 | `active` | **MERGE** | Batch 4 | `deploy-cloud-surfaces.yml (devapp ops)` | Manual `devapp-trusted-scripts` installer; fold into parameterized devapp admin/ops action. |
| 42 | `devapp-probe.yml` | 200 | `pull_request`, `workflow_dispatch` | 5 | env: `production-cn-promotion` | — | 3 | `active` | **MERGE** | Batch 4 | `real-model-chat-evidence.yml / devapp-ops` | Read-only devapp capability & ASR accounting probe; consolidate with devapp ops/diagnostics. |
| 43 | `devapp-sandbox-cjk-pdf-probe.yml` | 168 | `workflow_dispatch` | 1 | — | — | 3 | `active` | **DELETE** | Batch 2 | `N/A (one-off probe)` | Stale one-off CJK PDF sandbox probe (2026-09-07); only referenced in 3 `.harness/instructions/*.md` docs. |
| 44 | `diagnose-cn-agent-postbuild.yml` | 63 | `workflow_dispatch` | 1 | — | — | 3 | `active` | **DELETE** | Batch 2 | `N/A (one-off diagnostic)` | 63-line Oct 2026 postbuild diagnostic; archive after removing `archive-bridge-tests.yml` reference. |
| 45 | `diagnose-cn-image-candidate.yml` | 63 | `workflow_dispatch` | 1 | — | — | 3 | `active` | **DELETE** | Batch 2 | `N/A (one-off diagnostic)` | 63-line Oct 2026 image-candidate diagnostic; archive after removing `archive-bridge-tests.yml` reference. |
| 46 | `export-cn-image-archives.yml` | 206 | `workflow_dispatch` | 3 | — | — | 7 | `active` | **MERGE** | Batch 4 | `release-cn.yml` | CN image archive exporter; consolidate into `release-cn.yml`. |
| 47 | `harness-acceptance.yml` | 1421 | `workflow_dispatch`, `schedule` | 42 | — | — | 74 | `active` | **KEEP** | Keep | `harness-acceptance.yml` | Primary hourly (`cron: 17 * * * *`) & manual full-regression orchestrator (42 jobs, calls 15 reusable workflows). |
| 48 | `harness-verify.yml` | 156 | `pull_request`, `merge_group` | 6 | **6 req checks** | — | 104 | `active` | **KEEP** | Keep | `harness-verify.yml` | Sole provider of all 6 required status checks on `develop` (`~DEFAULT_BRANCH` ruleset #19965430); guarded by Policy v5 (`ci-lightweight-graph.mjs`). |
| 49 | `hk-transfer-performance-tests.yml` | 28 | `pull_request` | 1 | — | — | 1 | `active` | **DELETE** | Batch 3 | `N/A (micro-test)` | 28-line PR micro-workflow testing `transfer-cn-candidates-via-hongkong.yml`; fold into unified release contract tests. |
| 50 | `home-gates.yml` | 139 | `pull_request`, `push`, `workflow_dispatch`, `workflow_call` | 2 | — | `harness-acceptance.yml` | 3 | `active` | **MERGE** | Batch 3 | `harness-acceptance.yml / deploy-cloud-surfaces.yml` | `apps/home/**` static + browser gate, already called by `harness-acceptance.yml`; merge static check into `deploy-cloud-surfaces` validate job. |
| 51 | `home-live.yml` | 30 | `schedule`, `workflow_dispatch` | 1 | — | — | 3 | `active` | **KEEP** | Keep | `home-live.yml` | Daily scheduled (`17 3 * * *`) synthetic live-site health probe; target entrypoint for scheduled maintenance/synthetic monitors. |
| 52 | `hourly-regression-report.yml` | 30 | `workflow_run` | 1 | — | — | 1 | `active` | **KEEP** | Keep | `hourly-regression-report.yml` | `workflow_run` subscriber on `harness-acceptance` completion; must remain separate due to GitHub Actions trigger semantics. |
| 53 | `image-release.yml` | 309 | `workflow_call`, `workflow_dispatch` | 4 | env: `${{ needs.plan.outputs.environment }}` | `build-cn-release-artifacts.yml` | 27 | `active` | **KEEP** | Keep | `image-release.yml` | Unified container image build/manifest/deploy pipeline (`workflow_call` + `workflow_dispatch`); target build entrypoint. |
| 54 | `image-tag-alias.yml` | 43 | `workflow_dispatch` | 1 | — | — | 0 | `active` | **MERGE** | Batch 4 | `image-release.yml` | 43-line manual image tag aliaser (0 refs, last run 2026-10-25); fold as `mode=alias` in `image-release.yml`. |
| 55 | `live-evidence.yml` | 29 | `workflow_dispatch` | 1 | — | — | 3 | `active` | **MERGE** | Batch 4 | `real-model-chat-evidence.yml` | 29-line manual VM evidence collector; fold as `suite=deep-agent-live` in unified evidence entrypoint. |
| 56 | `local-windows.yml` | 199 | `workflow_dispatch`, `workflow_call` | 2 | — | `harness-acceptance.yml` | 1 | `active` | **MERGE** | Batch 3 | `desktop-tauri.yml / self-host-upgrade-drill.yml` | Windows portable/core-stack verification (`workflow_call` from `harness-acceptance`); keep as reusable or fold into `desktop-tauri.yml`. |
| 57 | `maintenance-release-identity.yml` | 53 | `pull_request` | 1 | — | — | 0 | `active` | **DELETE** | Batch 3 | `N/A (micro-test)` | 53-line PR micro-workflow (0 refs); fold contract test into `harness-verify` / release-contract suite. |
| 58 | `minimal-docker-release-test.yml` | 44 | `workflow_dispatch`, `workflow_call` | 1 | — | `harness-acceptance.yml` | 1 | `active` | **MERGE** | Batch 3 | `self-host-upgrade-drill.yml` | 44-line real-Docker release check called only by `harness-acceptance.yml`; fold into `self-host-upgrade-drill.yml`. |
| 59 | `mirror-minio-controlled-registry.yml` | 225 | `workflow_dispatch` | 2 | env: `minio-registry-promotion` | — | 3 | `active` | **DELETE** | Batch 2 | `N/A (one-off infra)` | One-off MinIO image mirror utility (2026-09-25); archive once MinIO controlled registry mirror is complete. |
| 60 | `native-cwd-probe.yml` | 36 | `workflow_dispatch`, `workflow_call` | 1 | — | `harness-acceptance.yml` | 1 | `active` | **MERGE** | Batch 3 | `harness-acceptance.yml` | 36-line `workflow_call` called only by `harness-acceptance.yml`; inline into `harness-acceptance`. |
| 61 | `office-editing-real-model-evidence.yml` | 73 | `workflow_dispatch` | 1 | — | — | 0 | `active` | **DELETE** | Batch 1 (Removed) | `N/A (orphan)` | 0 repo refs (filename or stem), 0 GitHub Actions runs ever, `workflow_dispatch`-only stale probe from 2026-09-08. |
| 62 | `pr-auto-merge.yml` | 28 | `pull_request_target` | 1 | — | — | 0 | `active` | **KEEP** | Keep | `pr-auto-merge.yml` | Uses `pull_request_target`; must stay isolated from `pull_request` workflows for token-permission security. |
| 63 | `prepare-cn-release.yml` | 325 | `workflow_dispatch` | 4 | env: `production-cn-build` | — | 16 | `disabled_manually` | **DELETE** | Batch 2 | `N/A (disabled legacy)` | Already `disabled_manually` in GitHub Actions! Superseded by `release-cn.yml`. Co-delete after updating 7 `.harness` & `.github/scripts` tests. |
| 64 | `preserve-cn-f0eb-originals.yml` | 103 | `workflow_dispatch`, `pull_request` | 3 | — | — | 3 | `active` | **DELETE** | Batch 2 | `N/A (incident one-off)` | Hardcoded to commit `f0eb`, label `cn-preserve-f0eb-38146134231`, and branch `worker/codex-cn-autonomous-release`. Co-delete with `tests/test_preserve_cn_f0eb_originals.py` & `ci-branch-routing.test.ts`. |
| 65 | `promote-cn-production.yml` | 413 | `workflow_dispatch` | 3 | env: `production-cn-promotion` | — | 16 | `active` | **KEEP** | Keep | `promote-cn-production.yml` | Holds `production-cn-promotion` deployment env required by ruleset #24331972 (`cn-main-cn-promotion-guard` on `main-cn`); target CN promote/deploy entrypoint. |
| 66 | `proof-refresh-tests.yml` | 26 | `pull_request` | 1 | — | — | 0 | `active` | **DELETE** | Batch 3 | `N/A (micro-test)` | 26-line PR micro-workflow (0 refs) testing `refresh-cn-candidate-proof.yml`; fold into unified release contract tests. |
| 67 | `publish-desktop-oss.yml` | 143 | `workflow_dispatch` | 1 | — | — | 0 | `active` | **MERGE** | Batch 3 | `desktop-tauri.yml` | Manual Windows desktop OSS publish (0 refs); fold into `desktop-tauri.yml` via `publish_oss` dispatch flag. |
| 68 | `real-model-chat-evidence.yml` | 441 | `workflow_dispatch` | 3 | env: `aidt-devapp-qa` | — | 69 | `active` | **KEEP** | Keep | `real-model-chat-evidence.yml` | Target entrypoint for manual trusted devapp / real-model evidence suites (parameterized by `suite` input). |
| 69 | `refresh-cn-candidate-proof.yml` | 59 | `workflow_dispatch` | 1 | — | — | 3 | `active` | **MERGE** | Batch 4 | `release-cn.yml` | 59-line candidate proof refresher; fold into `release-cn.yml`. |
| 70 | `release-cn-continuation.yml` | 45 | `workflow_dispatch` | 1 | env: `production-cn-promotion` | — | 2 | `active` | **MERGE** | Batch 4 | `promote-cn-production.yml` | 45-line `production-cn-promotion` continuation wrapper; merge into `promote-cn-production.yml`. |
| 71 | `release-cn-fixed.yml` | 66 | `workflow_dispatch` | 1 | env: `production-cn-promotion` | — | 9 | `active` | **MERGE** | Batch 4 | `promote-cn-production.yml` | 66-line `production-cn-promotion` wrapper; merge into `promote-cn-production.yml`. |
| 72 | `release-cn.yml` | 309 | `workflow_dispatch` | 5 | env: `production-cn-build` | — | 5 | `active` | **KEEP** | Keep | `release-cn.yml` | Target unified CN release orchestrator (`workflow_dispatch`); consolidates CN build/package/transfer/prepare stages. |
| 73 | `s013-real-model-evidence.yml` | 95 | `workflow_dispatch` | 1 | — | — | 2 | `active` | **MERGE** | Batch 4 | `real-model-chat-evidence.yml` | Manual trusted DevApp evidence lane for Issue #2958; fold as `suite=s013` (or archive once issue evidence closed). |
| 74 | `s016-asr-real-evidence.yml` | 79 | `workflow_dispatch` | 1 | — | — | 2 | `active` | **MERGE** | Batch 4 | `real-model-chat-evidence.yml` | Manual trusted DevApp ASR evidence lane for Issue #2932; fold as `suite=s016-asr` (update `lint-vitest-config-reachability.test.ts`). |
| 75 | `self-host-upgrade-drill.yml` | 83 | `workflow_dispatch`, `workflow_call` | 1 | — | `harness-acceptance.yml` | 3 | `active` | **KEEP** | Keep | `self-host-upgrade-drill.yml` | Target entrypoint for self-host upgrade & Docker release verification (called by `harness-acceptance.yml`). |
| 76 | `shared-release-images.yml` | 47 | `workflow_dispatch` | 2 | — | — | 1 | `active` | **MERGE** | Batch 4 | `image-release.yml` | 47-line thin wrapper dispatching `build-cn-release-artifacts.yml`; fold into `image-release.yml` dispatch inputs. |
| 77 | `skill-files-e2e.yml` | 55 | `workflow_dispatch`, `workflow_call` | 2 | — | `harness-acceptance.yml` | 54 | `active` | **MERGE** | Batch 3 | `harness-acceptance.yml` | 55-line `workflow_call` called only by `harness-acceptance.yml`; inline job or fold into `backend-gates` reusable. |
| 78 | `transfer-cn-candidates-via-hongkong.yml` | 173 | `workflow_dispatch` | 1 | env: `production-cn-build` | — | 13 | `active` | **MERGE** | Batch 4 | `release-cn.yml` | HK relay transfer stage; consolidate as optional stage in `release-cn.yml`. |
| 79 | `unified-release-tests.yml` | 30 | `workflow_dispatch`, `workflow_call` | 1 | — | `harness-acceptance.yml` | 1 | `active` | **MERGE** | Batch 3 | `self-host-upgrade-drill.yml` | 30-line release contract check called only by `harness-acceptance.yml`; fold into `self-host-upgrade-drill.yml`. |
| 80 | `web-only-release-tests.yml` | 43 | `workflow_dispatch`, `workflow_call` | 3 | — | `harness-acceptance.yml` | 1 | `active` | **MERGE** | Batch 3 | `self-host-upgrade-drill.yml` | 43-line web-only release contract/compose test called only by `harness-acceptance.yml`; fold into `self-host-upgrade-drill.yml`. |
| 81 | `web-runtime-contracts.yml` | 32 | `pull_request` | 1 | — | — | 0 | `active` | **MERGE** | Batch 3 | `harness-verify.yml` | 32-line path-filtered PR contract check (0 refs); fold into `harness-verify.yml` `verify-affected`. |
| 82 | `whiteboard-outbox-browser.yml` | 31 | `workflow_dispatch`, `workflow_call` | 1 | — | `harness-acceptance.yml` | 1 | `active` | **MERGE** | Batch 3 | `harness-acceptance.yml` | 31-line `workflow_call` called only by `harness-acceptance.yml`; inline into `board-acceptance` or `harness-acceptance`. |

## 6. Verification Checklist for Follow-Up PRs

Before deleting or merging any workflow in Batches 2–4:
1. Verify no GitHub Ruleset (`gh api repos/boardx/workspacex/rulesets`) depends on a removed job name or deployment environment.
2. Run `git grep -F <workflow-stem>` and update/co-delete any `.harness/` or `tests/` contract tests referencing the workflow.
3. Run `node .harness/scripts/ci-lightweight-graph.mjs` to confirm Policy v5 compliance.
4. For manual release workflows (`release-cn.yml`, `promote-cn-production.yml`, `image-release.yml`, `desktop-tauri.yml`), dry-run `workflow_dispatch` inputs before removing the legacy wrapper.
