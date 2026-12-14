/**
 * One-time (but idempotent, safe to run every deploy) backfill for #662.
 *
 * `ensureDefaultAgent` only runs at the moment an org is CREATED (`/auth/bootstrap` and,
 * as of this same change, `/auth/register`). Every org that already existed before #662
 * landed has no default agent and never will on its own -- there is no cron, no lazy
 * "first chat" trigger, nothing. This script is that missing one-time pass: for every
 * existing org without a default agent, run the exact same `ensureDefaultAgent` use case
 * a fresh bootstrap would have run, using that org's oldest admin as the actor.
 *
 * Wired into `deploy.sh` (after migrations, before restart) so it self-heals on every
 * deploy without a human ever having to SSH in and run it by hand -- the same reasoning
 * as "migrations run before every deploy, idempotently" one step up in that file.
 *
 * Uses the OWNER connection only to enumerate orgs/admins (that requires reading across
 * every tenant, which RLS deliberately blocks for the application role -- see
 * `pg-config.ts`'s table). The actual write goes through `PgDatabase` + `ensureDefaultAgent`
 * exactly as production traffic would, so this script cannot drift from the real write path.
 *
 * ## Second pass: repair a stale `model_provider`
 *
 * 2026-08-07 devapp incident: this script ran on devapp BEFORE `KERNEL_MODEL_PROVIDER`/
 * `KERNEL_MODEL_BASE_URL`/`KERNEL_MODEL_API_KEY` were ever set on that deployment (a
 * separate, pre-existing gap -- this deployment had never had a real model provider
 * configured at all). `readModelProviderConfig()` returned `provider: ""` when unset, and
 * the default-agent repository baked that value into the new row's
 * `agent_versions.model_provider` at creation time. Once the env was fixed, those
 * already-created rows still carried `""` forever -- the first-pass `NOT EXISTS` check
 * skips them because the row already exists, and nothing else ever revisits
 * `model_provider` after creation. This second pass finds exactly that shape (a
 * default-agent row whose stored provider doesn't match the live target) and re-points it
 * -- NOT by `UPDATE`ing the stale `agent_versions` row. `agent_versions` is deliberately
 * append-only for the application role (`GRANT SELECT,INSERT ON agent_versions TO app_rw`
 * -- no `UPDATE`, see `wave2_agent_starter_import.sql`): versions are immutable once
 * published, the same invariant every other publish path in this codebase respects. So
 * this INSERTs a fresh version (bumped `semantic_label`) carrying the live provider and
 * re-points `agents.published_version_id` at it -- exactly the same two statements
 * `PgDefaultAgentRepository.ensure()` already runs to create the FIRST version, just run a
 * second time for a corrected one.
 *
 * ## 2026-08-08 (#740) -- the "live target" is now a constant, and this pass IS the migration
 *
 * `pg-default-agent-repository.ts`'s `resolveModel()` no longer reads `KERNEL_MODEL_PROVIDER`
 * at all -- the default agent's `model_provider` is now the hardcoded constant
 * `DEEP_AGENT_PROVIDER_NAME` (`"deep-agent"`, see that file's own header for the full
 * decision). That makes the original "stale because env drifted" failure mode structurally
 * impossible for anything CREATED after this change (the target can no longer be unset or
 * wrong at creation time -- it is not read from anywhere). But this pass's SQL shape (find
 * a published default-agent version whose `model_provider` doesn't match the target,
 * republish one that does) is exactly the one-time migration every org that predates #740
 * needs: their stored `model_provider` is whatever `KERNEL_MODEL_PROVIDER` happened to be
 * at THEIR creation time (e.g. `"dashscope"`), not `"deep-agent"`. Reusing this pass rather
 * than writing a second copy of "find stale default-agent versions, republish" is the same
 * "one fact, one place" discipline AGENTS.md names by number (five prior drifts) --
 * `repairStaleModelProvider` below no longer reads `readModelProviderConfig()` at all; its
 * target is `DEEP_AGENT_PROVIDER_NAME`, unconditionally, every run.
 */
import { isCliEntry } from "./cli-entry";
import { randomUUID, createHash } from "node:crypto";
import pg from "pg";
import { migrationConfig, appConfig } from "../src/infrastructure/db/pg-config";
import { PgDatabase } from "../src/infrastructure/db/pg-database";
import { PLATFORM_ORG_ID } from "../src/domain/org-id";
import { PgDefaultAgentRepository } from "../src/infrastructure/agent/pg-default-agent-repository";
import { systemAgentId } from "../src/infrastructure/agent/pg-system-agent-repository";
import { catalogMarkPublished } from "../src/infrastructure/ai-catalog/catalog-publication-ledger";
import {
  ensureDefaultAgent,
  DEFAULT_AGENT_STABLE_NAME,
  DEFAULT_AGENT_INSTRUCTIONS,
} from "../src/application/agent/ensure-default-agent";
import { DEEP_AGENT_PROVIDER_NAME } from "../src/infrastructure/agent-run/deep-agent-model-provider";
import { toOrgId } from "../src/domain/org-id";

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

export interface BackfillReport {
  readonly candidateCount: number;
  readonly skippedNoAdmin: number;
  readonly created: number;
  readonly alreadyExisted: number;
  readonly providerRepaired: number;
}

/**
 * Exported (rather than inlined into a bare top-level `await`) so
 * `tests/agent-runtime/default-agent-backfill.test.ts` can run this exact function against
 * a real, isolated test database instead of re-implementing its SQL as a second copy.
 */
export async function backfillDefaultAgents(): Promise<BackfillReport> {
  const owner = new pg.Pool({ ...migrationConfig(), max: 2 });
  let candidates: { orgId: string; actorId: string }[];
  let skippedNoAdmin = 0;
  const defaultSystemAgentId = systemAgentId(DEFAULT_AGENT_STABLE_NAME);
  try {
    const { rows } = await owner.query<{ org_id: string; actor_id: string | null }>(
      `SELECT o.id AS org_id,
              (SELECT m.user_id FROM org_memberships m
                WHERE m.org_id = o.id AND m.org_role = 'admin'
                ORDER BY m.user_id ASC LIMIT 1) AS actor_id
         FROM organizations o
        -- 2026-09-12 bug 复盘：平台组织 org-platform 的唯一成员
        -- svc-platform-templates 是 org_role='admin'（见
        -- ensure-platform-skill-catalog.ts），所以在这条候选查询没有排除它的
        -- 版本里，它被当成"缺默认 agent 的普通组织"也种了一份——能力选择器
        -- 里因此对每个真实 org 都多出一条同名重复（pg-capability-repository.ts
        -- 会把平台组织的行 OR 进结果）。平台组织不该拥有 agent 副本，排除它。
        WHERE o.id <> $2
          AND NOT EXISTS (
                SELECT 1 FROM ai_catalog_enablement_receipts r
                 WHERE r.org_id = o.id AND r.kind = 'agent' AND r.origin_id = $3
              )
          AND NOT EXISTS (
                SELECT 1 FROM ai_catalog_enablements e
                 WHERE e.org_id = o.id AND e.kind = 'agent' AND e.origin_id = $3
              )
          AND NOT EXISTS (
                SELECT 1 FROM agents a
                 WHERE a.org_id = o.id AND a.stable_name = $1
                   AND a.status = 'enabled'
                   AND a.published_version_id IS NOT NULL
                   AND (
                     EXISTS (SELECT 1 FROM capability_listings cl WHERE cl.org_id = o.id AND cl.kind = 'agent' AND cl.id = a.id AND cl.enabled)
                     OR EXISTS (SELECT 1 FROM ai_catalog_publications p WHERE p.kind = 'agent' AND p.entity_id = a.id AND p.version_id = a.published_version_id AND p.publisher_org_id = o.id)
                   )
              )
          AND NOT EXISTS (
                SELECT 1 FROM ai_catalog_legacy_access g
                  JOIN agents a ON a.id = g.entity_id AND a.org_id IS NULL
                  JOIN capability_listings cl ON cl.org_id = o.id AND cl.kind = 'agent' AND cl.id = a.id AND cl.enabled
                 WHERE g.org_id = o.id AND g.kind = 'agent' AND g.version_id IS NULL
                   AND a.stable_name = $1 AND a.status = 'enabled' AND a.published_version_id IS NOT NULL
              )`,
      [DEFAULT_AGENT_STABLE_NAME, PLATFORM_ORG_ID, defaultSystemAgentId],
    );
    candidates = rows
      .filter((r): r is { org_id: string; actor_id: string } => r.actor_id !== null)
      .map((r) => ({ orgId: r.org_id, actorId: r.actor_id }));
    skippedNoAdmin = rows.length - candidates.length;
    if (skippedNoAdmin > 0) {
      console.log(`[backfill-default-agents] skipping ${skippedNoAdmin} org(s) with no admin member yet`);
    }
  } finally {
    await owner.end();
  }

  const db = new PgDatabase(appConfig());
  try {
    const repo = new PgDefaultAgentRepository(db);
    let created = 0;
    for (const { orgId, actorId } of candidates) {
      const r = await ensureDefaultAgent({ repo }, { orgId, actorId });
      if (r.created) created += 1;
      console.log(`[backfill-default-agents] org=${orgId} actor=${actorId} agentId=${r.agentId} created=${r.created}`);
    }
    const alreadyExisted = candidates.length - created;
    if (candidates.length > 0) {
      console.log(`[backfill-default-agents] done: ${created} created, ${alreadyExisted} already existed`);
    } else {
      console.log("[backfill-default-agents] nothing to create -- every org already has a default agent");
    }

    const providerRepaired = await repairStaleModelProvider(db);

    return { candidateCount: candidates.length, skippedNoAdmin, created, alreadyExisted, providerRepaired };
  } finally {
    await db.close();
  }
}

/**
 * See the "Second pass" header comment above. Owner connection again -- finding every
 * default-agent row with a stale provider is a cross-tenant read, same as the first pass.
 */
async function repairStaleModelProvider(db: PgDatabase): Promise<number> {
  // #740: the target is now a hardcoded constant, never empty -- there is no "env unset,
  // skip the pass" branch anymore (see this file's own header, "2026-08-08 (#740)" section).
  const provider = DEEP_AGENT_PROVIDER_NAME;
  const modelId = (process.env.KERNEL_DEFAULT_AGENT_MODEL_ID ?? "").trim() || "default";

  const owner = new pg.Pool({ ...migrationConfig(), max: 2 });
  let stale: { agentId: string; orgId: string | null; creatorId: string; versionCount: number }[];
  try {
    const { rows } = await owner.query<{ agent_id: string; org_id: string | null; creator_id: string; version_count: string }>(
      `SELECT av.agent_id, av.org_id, a.creator_id,
              (SELECT count(*) FROM agent_versions v WHERE v.agent_id = av.agent_id) AS version_count
         FROM agent_versions av
         JOIN agents a ON a.id = av.agent_id AND a.published_version_id = av.id
        WHERE a.stable_name = $1 AND av.model_provider <> $2`,
      [DEFAULT_AGENT_STABLE_NAME, provider],
    );
    stale = rows.map((r) => ({
      agentId: r.agent_id, orgId: r.org_id, creatorId: r.creator_id, versionCount: Number(r.version_count),
    }));
  } finally {
    await owner.end();
  }

  const instructions = DEFAULT_AGENT_INSTRUCTIONS;
  const instructionDigest = sha256(instructions);
  for (const { agentId, orgId, creatorId, versionCount } of stale) {
    const versionId = `agent-version-${randomUUID()}`;
    const nowIso = new Date().toISOString();
    const semanticLabel = `v${versionCount + 1}`;
    const tenantOrgId = orgId ?? PLATFORM_ORG_ID;
    // `withTenant` already runs its callback inside one transaction (see `PgDatabase.inTx`)
    // -- the INSERT and the `published_version_id` UPDATE below commit or roll back together
    // without a second, nested transaction wrapper.
    await db.withTenant(toOrgId(tenantOrgId), async (s) => {
      if (orgId !== null) {
        await s.query("SELECT set_config('app.current_user_id', $1, true)", [creatorId]);
      }
      await s.query(
        `INSERT INTO agent_versions (id,org_id,agent_id,semantic_label,instruction_digest,instructions,skill_version_ids,model_provider,model_id,tool_policy,creator_id,created_at,published_at)
         VALUES ($1,NULLIF($2::text,'org-platform'),$3,$4,$5,$6,'{}'::text[],$7,$8,'[]'::jsonb,$9,$10,$10)`,
        [versionId, tenantOrgId, agentId, semanticLabel, instructionDigest, instructions, provider, modelId, creatorId, nowIso],
      );
      await s.query(
        "UPDATE agents SET published_version_id=$3, updated_at=$4 WHERE id=$1 AND org_id IS NOT DISTINCT FROM NULLIF($2::text,'org-platform')",
        [agentId, tenantOrgId, versionId, nowIso],
      );
      if (orgId === null) {
        await catalogMarkPublished(s, "agent", agentId, versionId, creatorId);
      }
    });
    console.log(`[backfill-default-agents] repaired stale provider: org=${tenantOrgId} agent=${agentId} -> provider=${provider} (published ${semanticLabel})`);
  }
  return stale.length;
}

// Only run as a CLI entry point -- `import.meta.url === entry script` guards against this
// firing a second time when the test file imports `backfillDefaultAgents` directly.
if (isCliEntry(import.meta.url)) {
  await backfillDefaultAgents();
}
