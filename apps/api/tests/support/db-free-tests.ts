/**
 * DB-free test files: pure filesystem / pure-function tests that never touch PostgreSQL.
 *
 * Single source for which test files may run without the DB-backed globalSetup. When the
 * vitest CLI is given ONLY file filters that fall under these prefixes, `db-global-setup.ts`
 * skips the isolation/docker/capacity dance entirely, so e.g.
 * `pnpm --filter api exec vitest run tests/work-eval/gates-g0-g4.test.ts` runs on a machine
 * without Docker (EV03 review). A mixed selection (or no filter = full suite) keeps the full
 * DB setup — nothing is skipped silently for DB tests.
 *
 * Guard: a listed file that imports the DB fixtures (`support/db`, `pg`, `createApp`) makes
 * the setup THROW instead of skipping — being on this list is a checked claim, not a hope.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

// Explicit work-eval files, not the whole `tests/work-eval/` directory: EV04's gate-status write-back
// test lives there too and needs PostgreSQL. An entry ending in `/` is a directory prefix, otherwise a file.
export const DB_FREE_TEST_PREFIXES = [
  "tests/agent-run/gateway-forwarding.test.ts",
  // Meeting transport uses in-memory registries and stubbed database ports.
  // Keep meeting-admission.test.ts on the full PostgreSQL fixture.
  "tests/workspace-messaging/meeting-guests.test.ts",
  "tests/workspace-messaging/spatial-3d-gateway-multiplayer.test.ts",
  "tests/workspace-messaging/meeting-ice.test.ts",
  "tests/workspace-messaging/presence-and-huddle.test.ts",
  "tests/asset/pg-asset-file-repo-guard.test.ts",
  "tests/agent/agent-directory-repo-guard.test.ts",
  "tests/agent-runtime/create-agent-repo-guard.test.ts",
  "tests/agent/published-capability-graph-pins.test.ts",
  "tests/auth/create-organization-repository.test.ts",
  "tests/aidt-stages/problem-skill-draft.test.ts",
  "tests/aidt-stages/interview-skill-draft.test.ts",
  // Pure create-profile orchestration/schema/fingerprint checks; PG atomicity has its own DB-backed file.
  "tests/project/create-project-aidt-profile.test.ts",
  "tests/project/list-projects-repo-shape.test.ts",
  "tests/project/tags-repo-guard.test.ts",
  // HTTP-query pipes and controller with a stub service, no database fixture or app bootstrap.
  "tests/ai-catalog/query-validation.test.ts",
  // Express transport only; no Nest app, tenant/database fixture or PostgreSQL.
  "tests/ai-catalog/body-limit.test.ts",
  "tests/localization/authored-display-update-usecase.test.ts",
  "tests/localization/authored-display-fields.test.ts",
  "tests/localization/authored-display-metadata.test.ts",
  "tests/localization/portable-import-usecase.test.ts",
  "tests/localization/portable-source-definition.test.ts",
  "tests/localization/portable-pack-integrity.test.ts",
  // Architecture counterproofs only execute filesystem linters against fixture trees.
  "tests/arch-gate.test.ts",
  "tests/localization/entity-localization-usecase.test.ts",
  "tests/localization/entity-localization-controller.test.ts",
  "tests/localization/entity-display-projection.test.ts",
  "tests/itv/interview-analysis-generation.test.ts",
  "tests/itv/generate-studio-report.test.ts",
  "tests/itv/generate-studio-answer.test.ts",
  "tests/itv/suggest-interview-names.test.ts",
  "tests/work-eval/machine-schema-vocabulary.test.ts",
  "tests/agent/pending-skill-display-name.test.ts",
  "tests/work-skill/manifest-frontmatter-lint.test.ts",
  "tests/agent-runtime/deep-agent-resume-forwards-skills.test.ts",
  "tests/agent-runtime/workbench-skill-activity.test.ts",
  "tests/agent-runtime/skill-script-idempotent-retry.test.ts",

  "tests/work-eval/eval-all-skills-execution-error.test.ts",
  "tests/agent-runtime/execute-run-progress.test.ts",
  "tests/agent-runtime/workbench-message-queue.test.ts",
  "tests/chat/agent-default-skill-loading.test.ts",
  "tests/agent-run/runtime-profile-continuation.test.ts",
  "tests/support/fixture-ownership.test.ts",
  "tests/research/firecrawl-local-reader.test.ts",
  "tests/research/google-guided-search.test.ts",
  "tests/research/guided-runtime-diagnostics.test.ts",
  "tests/workflow/effect-projection.test.ts",
  "tests/work-content/pinned-method-files.test.ts",
  "tests/contract-single-source.test.ts",
  "tests/agent-runtime/starter-import-org-scope.test.ts",
  "tests/agent/agent-directory-controller-http.test.ts",
  "tests/asset/pg-asset-file-repo-guard.test.ts",
  "tests/agent/agent-directory-repo-guard.test.ts",
  "tests/agent/list-agent-directory.test.ts",
  "tests/agent/official-role-authorship.test.ts",
  "tests/agent/official-role-binding-refresh.test.ts",
  "tests/agent-run/execute-run-thin-gateway.test.ts",
  "tests/agent/official-role-skill-resolver-guard.test.ts",
  "tests/agent/role-draft-repo-guard.test.ts",
  "tests/agent/role-fields-tolerant-read.test.ts",
  "tests/work-eval/eval-report-baseline.test.ts",
  "tests/work-eval/eval-runner.test.ts",
  "tests/work-eval/gates-counterproof.test.ts",
  "tests/work-eval/gates-fixture.ts",
  "tests/work-eval/gates-g0-g4.test.ts",
  "tests/work-eval/s003-suite-shape.test.ts",
  "tests/work-eval/s010-risk.test.ts",
  "tests/work-eval/s011-rca.test.ts",
  "tests/work-eval/s012-decision-brief.test.ts",
  "tests/work-eval/s013-scenario.test.ts",
  "tests/work-eval/s015-response-drafting.test.ts",
  "tests/work-eval/s016-knowledge-capture.test.ts",
  "tests/work-eval/s020-executive-briefing.test.ts",
  "tests/work-eval/s021-customer-intelligence.test.ts",
  "tests/work-eval/s022-account-tiering.test.ts",
  "tests/work-eval/s023-account-planning.test.ts",
  "tests/work-eval/s024-prospecting.test.ts",
  "tests/work-eval/s025-lead-triage.test.ts",
  "tests/work-eval/s026-outreach.test.ts",
  "tests/work-eval/s028-sales-call-contract.test.ts",
  "tests/work-eval/s029-opportunity-update.test.ts",
  "tests/work-eval/s030-pipeline-review.test.ts",
  "tests/work-eval/s031-forecasting.test.ts",
  "tests/work-eval/s032-close-plan.test.ts",
  "tests/work-eval/s033-renewal-radar.test.ts",
  "tests/work-eval/s034-crm-hygiene.test.ts",
  "tests/work-eval/s035-customer-health.test.ts",
  "tests/work-eval/s036-proposal-builder.test.ts",
  "tests/work-eval/s061-criteria-digest.test.ts",
  "tests/work-eval/s064-framing-contract.test.ts",
  "tests/work-eval/s065-map-contract.test.ts",
  "tests/work-eval/s066-brainstorm-contract.test.ts",
  "tests/work-eval/s067-prd-contract.test.ts",
  "tests/work-eval/s068-prioritization-contract.test.ts",
  "tests/work-eval/s069-roadmap-contract.test.ts",
  "tests/work-eval/s071-experiment-contract.test.ts",
  "tests/work-eval/s072-metrics-contract.test.ts",
  "tests/work-eval/s073-launch-contract.test.ts",
  "tests/work-eval/s074-activation-contract.test.ts",
  "tests/work-eval/s075-critique-contract.test.ts",
  "tests/work-eval/s076-handoff-contract.test.ts",
  "tests/work-eval/s158-derivation.test.ts",
  "tests/work-eval/s160-loopback.test.ts",
  "tests/work-eval/s162-loopback.test.ts",
  "tests/work-eval/s167-market.test.ts",
  "tests/work-eval/s168-trend.test.ts",
  "tests/work-eval/s177-incident-contract.test.ts",
  "tests/work-eval/s187-support-triage-contract.test.ts",
  "tests/work-eval/s188-support-reply-contract.test.ts",
  "tests/work-eval/s189-customer-escalation-contract.test.ts",
  "tests/work-eval/s190-kb-article-contract.test.ts",
  "tests/work-eval/s191-qbr-contract.test.ts",
  "tests/work-eval/s192-renewal-save-contract.test.ts",
  "tests/work-eval/s193-voc-contract.test.ts",
  "tests/work-eval/s194-support-ops-contract.test.ts",
  "tests/work-eval/s195-strategy-review-contract.test.ts",
  "tests/work-eval/s196-board-preparation-contract.test.ts",
  "tests/work-eval/s197-decision-logging-contract.test.ts",
  "tests/work-eval/s198-okr-alignment-contract.test.ts",
  "tests/work-eval/s199-business-model-contract.test.ts",
  "tests/work-content/",
] as const;

/**
 * Journey e2e files under a DB-free prefix are DB-backed by definition (CT03/CT06/CT09 run the real
 * Workflow Runtime on PostgreSQL, UC-WC-I5). They are carved out by name: selecting one keeps the full
 * DB setup, and the DB-import guard does not apply to them. Everything else under the prefix stays checked.
 */
export const DB_BACKED_UNDER_FREE_PREFIX = /-e2e\.test\.ts$/;

const DB_IMPORT = /from\s+["'](?:[^"']*support\/db(?:-[^"']*)?|pg)["']|\bcreateApp\s*\(/;

function positionalFilters(argv: readonly string[]): string[] {
  const i = argv.findIndex(a => a === "run" || a === "watch" || a === "related");
  const rest = i >= 0 ? argv.slice(i + 1) : [];
  const out: string[] = [];
  for (let k = 0; k < rest.length; k++) {
    const a = rest[k]!;
    if (a.startsWith("-")) {
      // `--config x` / `--project x` style options take a value; boolean flags don't matter here.
      if (!a.includes("=") && /^--(config|project|root|dir|reporter|outputFile|shard|testNamePattern)$|^-[ct]$/.test(a)) k++;
      continue;
    }
    out.push(a);
  }
  return out;
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** True when every CLI file filter targets a DB-free prefix (and the prefix files are verified DB-free). */
export function selectionIsDbFree(apiDir: string, argv: readonly string[] = process.argv, cwd = process.cwd()): boolean {
  const filters = positionalFilters(argv).map(f => relative(apiDir, join(cwd, f)).split(sep).join("/"));
  if (filters.length === 0) return false;
  if (!filters.every(f => DB_FREE_TEST_PREFIXES.some(p => f.startsWith(p)) && !DB_BACKED_UNDER_FREE_PREFIX.test(f))) return false;
  for (const prefix of DB_FREE_TEST_PREFIXES) {
    const files = (prefix.endsWith("/") ? walk(join(apiDir, prefix)) : [join(apiDir, prefix)]).filter(f => f.endsWith(".ts"));
    // A directory-style filter (e.g. `tests/work-content/`) also selects the DB-backed journeys under it.
    const dbBacked = files.filter(f => DB_BACKED_UNDER_FREE_PREFIX.test(f)).map(f => relative(apiDir, f).split(sep).join("/"));
    if (dbBacked.some(f => filters.some(q => f.startsWith(q)))) return false;
    for (const file of files.filter(f => !DB_BACKED_UNDER_FREE_PREFIX.test(f))) {
      if (DB_IMPORT.test(readFileSync(file, "utf8"))) {
        throw new Error(`${relative(apiDir, file)} is under DB-free prefix ${prefix} but imports DB fixtures; move it or drop the prefix from tests/support/db-free-tests.ts`);
      }
    }
  }
  return true;
}
