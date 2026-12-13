# Historical Artifact Archive Migration Plan (TD-001 – TD-003)

> **Issue**: Refs #8245 (Parent Epic: #8244)
> **Baseline Commit**: `50a85551d763fdc8f12b2f37cde4c27cf83a5e9f` (`origin/develop`)
> **Export Tooling**: `scripts/audit/archive-export.mjs` (dry-run by default, non-destructive, SHA-256 `ARCHIVE-INDEX.json` generator)

## 1. Executive Summary & Exact Footprint Savings

Auditing all historical artifact buckets on `origin/develop` yields **859.84 MiB (901,606,898 bytes / 901.61 MB decimal)** across **11,500 files**. Respecting active harness/runtime gates (keeping active shipped `STANDARD_PLATFORM_PACKS` and `requirements/work-stack-v2/`), the safely archivable footprint is **855.06 MiB (896,593,328 bytes / ~896.59 MB)** across **11,271 files** (subject to the harness reader updates detailed in Section 2).

| Bucket (`archive-export.mjs --bucket`) | Paths | Total Files | Total Bytes | Size (MiB) | Retained In-Repo | Archivable Savings (MiB) | Immediate Blocker Status |
| :--- | :--- | ---: | ---: | ---: | :--- | ---: | :--- |
| `phases-ui-preview` | `phases/*/ui-preview*` | 1,443 | 378,394,608 | 360.87 | 0 files | **360.87** | **HARD BLOCKER** (`lint:ui-material`) |
| `phases-evidence` | `phases/*/evidence/` | 191 | 8,122,855 | 7.75 | 0 files | **7.75** | **HARD BLOCKER** (`phase-readiness-fs.ts` / `doctor`) |
| `phases-sprints` | `phases/*/sprints/` *(incl. `sprints/*/evidence/`)* | 864 | 128,061,186 | 122.13 | 0 files *(or 0.54 MiB non-evidence metadata)* | **122.13** *(121.59 MiB logs)* | **HARD BLOCKER** (`doctor`, `evidence-integration`, `lint-feature-transition`) |
| `evidence` | `evidence/` | 3,921 | 177,958,180 | 169.71 | 0 files | **169.71** | **READY** (no hard harness blockers) |
| `docs-evidence` | `docs/evidence/` | 3,056 | 53,509,956 | 51.03 | 0 files | **51.03** | **READY** (no hard harness blockers) |
| `skills-starter-packs` | `skills/starter-packs/` | 164 | 118,603,536 | 113.11 | 10 active shipped packs (0.70 MiB) + test-pinned `work-*`/`aidt-*` packs | **112.41** *(~100+ MiB immediately)* | **CONDITIONAL** (`lint:shipped-pack-version` + API tests) |
| `docs-design` | `docs/design/` | 1,315 | 30,979,486 | 29.54 | Active proposals as reviewed | **29.54** | **LOW RISK** (review active drafts only) |
| `requirements` | `requirements/` | 545 | 5,977,091 | 5.70 | `requirements/work-stack-v2/` (219 files, 4.08 MiB) | **1.62** (`work-stack-v1/`) | **HARD BLOCKER** on `work-stack-v2/` (`lint:work-stack-graph`) |
| **Total (non-overlapping)** | | **11,500** | **901,606,898** | **859.84** | **229+ files (4.78+ MiB)** | **855.06** | |

> **Overlap Clarification (`phases/*/evidence/` vs `phases/*/sprints/`)**:
> Earlier estimates grouped `phases/*/evidence/` (7.75 MiB, 191 files) together with `phases/*/sprints/*/evidence/` (121.59 MiB, 675 files) as ~129–133 MiB. In the table above, `phases-evidence` counts **only** top-level `phases/*/evidence/`, while `phases-sprints` counts all of `phases/*/sprints/` (121.59 MiB sprint evidence logs + 0.54 MiB sprint metadata files such as `progress.md` and `session-handoff.md`). No bytes are double-counted.

---

## 2. Harness Evidence-Reader & Lint Audit

Every script in `.harness/scripts/`, `.harness/scripts/lib/`, `package.json`, and `apps/api/tests/` that reads or validates the target paths was audited.

### 2.1 Hard Blockers (Must Update Before Archiving Target Bucket)

Deleting files in these buckets without first updating the corresponding reader/lint will immediately fail `pnpm run verify:harness`, `pnpm harness doctor`, or `pnpm run lint:*`:

| Script / Lint (`package.json`) | Affected Bucket(s) | Exact Dependency & Failure Mode | Required Update Before Archiving |
| :--- | :--- | :--- | :--- |
| `.harness/scripts/lint-ui-material.mjs` (`lint:ui-material`, in `verify:harness:raw`) + `.harness/scripts/ui-material-map.json` | `phases-ui-preview` | Scans every `phases/<phase>/contracts/<bundle>/ui.md` and asserts exact bidirectional 1:1 equality against `.png` files on disk in `phases/<phase>/ui-preview/<dir>/`. Fails closed if the directory is missing or contains 0 PNGs. | Teach `lint-ui-material.mjs` to recognize an `archived: true` / `archiveIndex` pointer in `ui-material-map.json` and validate referenced filenames against `ARCHIVE-INDEX.json` entries (with SHA-256 presence) instead of requiring local PNGs on disk. |
| `.harness/scripts/lib/phase-readiness-fs.ts` (invoked by `doctor.ts` and `phase-readiness.ts`) | `phases-evidence` | `safeEvidencePath()` requires every artifact referenced by `phases/<phase>/runtime-readiness.json` to exist as a non-empty regular file inside `phases/<phase>/evidence/`, AND `committedAndClean()` runs `git cat-file -e HEAD:<path>`. | Add `ARCHIVE-INDEX.json` fallback resolution in `loadEvidenceProof()` / `loadReferencedEvidenceProof()` for archived phases: verify the path + SHA-256 exists in the committed `ARCHIVE-INDEX.json` rather than on disk at `HEAD`. |
| `.harness/scripts/doctor.ts` (`checkPassingEvidence`, `checkLegacyEvidence`) | `phases-sprints` (`phases/*/sprints/*/evidence/`) | Reads `phases/<phase>/sprints/sprint-<MM>/evidence/<Fxx>.verify.log` on disk, asserts non-zero size, `[exit 0]` marker, and fingerprint integrity via `lib/evidence-fingerprint.ts`. | Update `checkPassingEvidence()` to accept an archived evidence entry from `ARCHIVE-INDEX.json` (matching path, non-zero byte count, and SHA-256 digest) for closed/archived phases. |
| `.harness/scripts/lib/evidence-integration.ts` (shared by `doctor.ts` & `sync-github.ts`) | `phases-sprints` (`phases/*/sprints/*/evidence/`) | Runs `git log -1 --format=%H -- <rel>` on `phases/<phase>/sprints/sprint-<MM>/evidence/<Fxx>.verify.log` to prove the evidence commit is an ancestor of `origin/main`. Note: a deletion commit will become the latest commit touching `<rel>` if not filtered! | Ensure `evidenceLogCommit()` either uses `--diff-filter=AM` (ignoring archive deletion commits) or reads the recorded `sourceCommit` from `ARCHIVE-INDEX.json` when the log has been archived. |
| `.harness/scripts/lint-feature-transition.ts` (`lint:feature-transition`) | `phases-sprints` | Reads `phases/<phase>/sprints/sprint-<MM>/evidence/<id>.verify.log` when validating feature status transitions to `passing`. | Only checks transitions introduced in the current diff; once historical phases are closed, no new transitions occur, but archive-index awareness should be added to prevent false failures on backfill/re-checks. |
| `.harness/scripts/lint-work-stack-graph.mjs` (`lint:work-stack-graph`, in `verify:harness:raw`) | `requirements` (`requirements/work-stack-v2/`) | Strictly requires `requirements/work-stack-v2/AUTHORING-TASK-MANIFEST.json`, `WORKFLOW-SKILL-MATRIX.md`, `DIGITALHUMAN-COMPOSITION-MATRIX.md`, and entity docs (`S001–S200`, `W001–W060`, `D001–D060`). Fails closed if missing or empty. | **Do NOT archive `requirements/work-stack-v2/`.** Only archive superseded `requirements/work-stack-v1/` (1.62 MiB). `archive-export.mjs` already excludes `work-stack-v2/`. |

### 2.2 Conditional / Scope-Dependent Blockers

These gates stay green **if and only if** the active/referenced subset is kept in-repo:

| Script / Test | Affected Bucket(s) | Exact Dependency | Safe Archiving Rule |
| :--- | :--- | :--- | :--- |
| `.harness/scripts/lint-shipped-pack-version.mjs` (`lint:shipped-pack-version`, in `verify:harness:raw`) | `skills-starter-packs` | Asserts `skills/starter-packs/<packId>/<packVersion>.json` exists on disk for all 10 entries in `STANDARD_PLATFORM_PACKS` (`apps/api/src/infrastructure/skill/ensure-standard-skill-packs.ts`). | Keep all 10 active shipped pack JSONs (0.70 MiB). `archive-export.mjs` parses `STANDARD_PLATFORM_PACKS` dynamically and excludes them automatically. |
| `apps/api/tests/skill/*.test.ts`, `apps/api/tests/agent/*.test.ts`, `apps/api/tests/work-eval/*.test.ts`, `apps/web/e2e/aidt-v2-*.spec.ts` | `skills-starter-packs` | Multiple API and E2E tests load specific `work-*` and `aidt-*` pack versions from `skills/starter-packs/` (e.g., `aidt-methods/1.3.0.json`, `1.3.1.json`, `1.4.2.json`, `aidt-project-summary/*`, `work-research/1.0.0.json`, `work-sales/1.0.0.json`, `1.1.0.json`, plus latest versions for `work-*` packs). `aidt-teaching-boundary-candidates.test.ts` also asserts SHA-256 digests of specific `aidt-methods` JSONs. | Keep the latest version of each `work-*` / `aidt-*` pack plus the small set of test-pinned historical versions (~3–5 MiB total). Archiving the remaining ~120+ superseded intermediate snapshots of `work-product` (50.99 MiB), `work-sales` (28.03 MiB), and `work-research` (19.37 MiB) still reclaims **~100+ MiB** safely. |
| `.harness/scripts/lib/spec-ref.ts` & `.harness/scripts/lib/design-signoff.ts` | `phases/*/requirements/`, `phases/*/contracts/` | Validates `spec_ref` anchors in `phases/<phase>/requirements/*.md#R<n>` and `phases/<phase>/contracts/<bundle>/design-signoff.md`. | **Out of archive scope.** Keep `phases/*/requirements/`, `phases/*/contracts/`, and `phases/*/feature_list*.json` in-repo. |
| `.harness/scripts/realtime-asr-design.test.ts` & `.harness/scripts/wave2-runtime-design.test.ts` | `phases/*/design-deltas/` | Read design-delta packets under `phases/phase-01-run-a-project/design-deltas/`. | **Out of archive scope.** Keep `phases/*/design-deltas/` in-repo. |

### 2.3 Non-Blocking / Indirect References (Verified Safe)

These files mention target path strings in tests, fixtures, comments, or CI scope heuristics, and **do not fail** when historical artifacts are archived:

- `.harness/scripts/lint-nav-reachability.mjs` & `.harness/scripts/nav-reachability.config.json`: Reads bundle keys from `ui-material-map.json` (not PNG files in `ui-preview/`). Stays green as long as `ui-material-map.json` retains its bundle entries.
- `.harness/scripts/lint-third-artifact.mjs`: Scans `phases/*/contracts/<bundle>/` (out of archive scope).
- `.harness/scripts/lint-skill-metadata-source.mjs`: Scans `skills/*/scripts/build.ts` and `skills/*/*/SKILL.md`; explicitly skips `skills/starter-packs/`.
- `.harness/scripts/ci-doc-smoke-scope.test.ts` & `.harness/scripts/ci-targeted-ui.test.ts`: Create isolated temporary git repositories with synthetic `docs/design/` and `evidence/` files; do not read real repo files.
- `.harness/scripts/lib/vitest-config-reachability.ts`: References `docs/design/standard-capabilities/evidence/**` in a comment only.
- `.harness/scripts/lint-spec-gate-coverage.mjs`: Mentions `ui-preview/README` in a header comment only.
- `.harness/scripts/execution-plan.mjs`: Scans `phases/*/plans/*.plan.md` and `.harness/templates/` (out of archive scope).

---

## 3. Traceability Architecture (`ARCHIVE-INDEX.json`)

To preserve full auditability and satisfy `AGENTS.md` ("仓库即唯一事实来源" / "没有证据 = 没有完成") without bloating git clone size:

1. **Archive Destination**:
   - **Primary**: Dedicated git repository `boardx/workspacex-archive` (or immutable object storage bucket `s3://workspacex-archive/<commit>/` / Cloudflare R2).
   - Files are stored at their exact original repo-relative paths (`<dest>/<repo-relative-path>`).
2. **Committed Index (`ARCHIVE-INDEX.json`)**:
   - Generated deterministically by `scripts/audit/archive-export.mjs`.
   - Records `schemaVersion`, `sourceRepo`, `sourceCommit`, per-bucket `exportedAt`, `fileCount`, `totalBytes`, `excludedPaths`, and per-file `{ path, bytes, sha256 }`.
   - A compact summary index (`docs/tech-debt/ARCHIVE-INDEX.json` or `.harness/state/archive-index.json`) is committed in `workspacex` so harness readers (`lint-ui-material.mjs`, `doctor.ts`, `phase-readiness-fs.ts`) can verify historical evidence existence and SHA-256 integrity offline in milliseconds.
3. **Non-Destructive Two-Phase Cutover**:
   - **Step A (Export & Verify)**: Run `archive-export.mjs --bucket <name> --apply --dest <archive-dir>`, commit/upload to `workspacex-archive` or object storage, and verify SHA-256 digests match.
   - **Step B (Prune & Gate)**: Only after Step A is verified and pushed, commit the archive index pointer + remove the exported files in a dedicated PR targeting `develop`, gated by `pnpm run verify:harness` and `turbo run test`.

---

## 4. Step-by-Step Migration Execution Plan

Execute in waves from **lowest risk (zero blockers)** to **highest harness coupling**:

### Wave 1 — Zero-Blocker Buckets (TD-002: ~220.74 MiB immediate savings)
1. **Export `evidence` (169.71 MiB, 3,921 files)** and **`docs-evidence` (51.03 MiB, 3,056 files)**:
   ```bash
   node scripts/audit/archive-export.mjs --bucket evidence --apply --dest ../workspacex-archive
   node scripts/audit/archive-export.mjs --bucket docs-evidence --apply --dest ../workspacex-archive
   ```
2. Push `../workspacex-archive` (or upload to object storage) and copy the generated `ARCHIVE-INDEX.json` summary into `workspacex`.
3. Remove exported files from `evidence/` and `docs/evidence/` (optionally keeping a `README.md` pointing to `workspacex-archive`).
4. Verify: `pnpm run verify:harness` + `pnpm harness doctor`.

### Wave 2 — Historical Starter-Pack Snapshots (TD-003: ~100–112 MiB savings)
1. Run dry-run audit:
   ```bash
   node scripts/audit/archive-export.mjs --bucket skills-starter-packs
   ```
2. Cross-check the file list against test-pinned versions in `apps/api/tests/` (`aidt-methods/1.3.0.json`, `1.3.1.json`, `work-sales/1.0.0.json`, `1.1.0.json`, `work-research/1.0.0.json`, plus latest version of each `work-*` and `aidt-*` pack).
3. Export historical snapshots via `--apply --dest ../workspacex-archive`, push archive, then prune only superseded intermediate snapshots.
4. Verify: `pnpm run lint:shipped-pack-version`, `pnpm run verify:harness`, and `pnpm --filter @repo/api test`.

### Wave 3 — Superseded Design Drafts & Requirements (TD-004: ~31.16 MiB savings)
1. Export `requirements` (`requirements/work-stack-v1/` only — `work-stack-v2/` is automatically excluded):
   ```bash
   node scripts/audit/archive-export.mjs --bucket requirements --apply --dest ../workspacex-archive
   ```
2. Review `docs/design/` (29.54 MiB, led by `docs/design/standard-capabilities/` at 17.18 MiB) to confirm no active proposals are pruned, then export via `--bucket docs-design --apply --dest ../workspacex-archive`.
3. Verify: `pnpm run lint:work-stack-graph` + `pnpm run verify:harness`.

### Wave 4 — Harness Reader Updates (Prerequisite for TD-001)
Before pruning any files under `phases/`:
1. Update `.harness/scripts/lint-ui-material.mjs` to support `archived` bundles verified via `ARCHIVE-INDEX.json`.
2. Update `.harness/scripts/lib/phase-readiness-fs.ts` to resolve archived `phases/*/evidence/` artifacts via `ARCHIVE-INDEX.json`.
3. Update `.harness/scripts/doctor.ts` (`checkPassingEvidence`) and `.harness/scripts/lib/evidence-integration.ts` (`evidenceLogCommit` with `--diff-filter=AM` / archive-index fallback) to accept archived sprint verify logs.
4. Add unit tests for every updated reader (both positive archived hit and negative tampered/missing digest fail-closed cases).
5. Verify: `pnpm run verify:harness` + `pnpm harness doctor`.

### Wave 5 — Phase UI Previews, Evidence & Sprints (TD-001: ~490.75 MiB savings)
1. Export `phases-ui-preview` (360.87 MiB), `phases-evidence` (7.75 MiB), and `phases-sprints-evidence` / `phases-sprints` (121.59–122.13 MiB):
   ```bash
   node scripts/audit/archive-export.mjs --bucket phases-ui-preview --apply --dest ../workspacex-archive
   node scripts/audit/archive-export.mjs --bucket phases-evidence --apply --dest ../workspacex-archive
   node scripts/audit/archive-export.mjs --bucket phases-sprints-evidence --apply --dest ../workspacex-archive
   ```
2. Commit `ARCHIVE-INDEX.json` updates in `workspacex`, mark closed phases as archived in `ui-material-map.json`, and remove the exported binary/log files.
3. Verify: `pnpm run verify:harness`, `pnpm harness doctor`, `turbo run typecheck`, and affected test suites.

---

## 5. Rollback & Recovery Procedure

Because `archive-export.mjs` never mutates git history and preserves exact repo-relative paths + SHA-256 digests:
- **Short-term rollback**: `git revert <prune-commit>` restores all files immediately.
- **Selective restore from archive**: Copy any file from `workspacex-archive/<path>` back into `workspacex/<path>` and verify `shasum -a 256 <path>` matches the entry in `ARCHIVE-INDEX.json`.
