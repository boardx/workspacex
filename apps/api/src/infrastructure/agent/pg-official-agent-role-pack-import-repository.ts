import { starterAgentDisplayDefaults } from "../../domain/localization/portable-pack";
import { persistPortableImport } from "../localization/pg-portable-import";
import { randomUUID } from "node:crypto";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import type { OfficialAgentRolePackImportRepository, AgentStarterImportResult, ExistingAgentImportOutcome, PersistVerifiedOfficialAgentRolePackOutcome } from "../../application/agent-import/ports";
import { OFFICIAL_AGENT_ROLE_PACK_ID } from "../../domain/agent/official-role-packs";
import { resolveOfficialRoleSkillRefs } from "./resolve-official-role-skill-refs";
import { insertAgentVersionFromDraft } from "./agent-version-insert";
import { catalogMarkPublished } from "../ai-catalog/catalog-publication-ledger";
import { PLATFORM_ORG_ID } from "../../domain/org-id";

/**
 * AG03 · 官方角色包落库。与 `pg-agent-starter-import-repository.ts` 同构（同一张幂等台账表
 * `agent_starter_pack_imports`，同一套 `agents`/`agent_versions`/`capability_listings` 写法），
 * 区别只在于：① `agents` 的 7 个角色列显式写成 pack 条目里的 `role.*`（`catalog_source` 恒
 * `'official'`），不是留给 DB 默认值（那是普通 org 包的路径）；② skillVersions 解析失败的
 * 失败码是 `UNRESOLVED_SKILL_REF`（UC-3 E2），不是 `AGENT_STARTER_SKILL_VERSION_MISSING/MISMATCH`
 * （UC-2 的码，两条导入路径共享同一个校验动作、不共享失败码，因为调用方要能分辨是哪条使用例）。
 */
interface ImportRow { id: string; status: "pending" | "succeeded" | "failed"; payload_digest: string; result_json: AgentStarterImportResult | null; failure_code: string | null; metadata_only: boolean; }
async function findImport(s: TenantSession, orgId: string, key: string): Promise<ImportRow | null> {
  const result = await s.query<ImportRow>("SELECT id,status,payload_digest,result_json,failure_code,metadata_only FROM agent_starter_pack_imports WHERE org_id=$1 AND idempotency_key=$2", [orgId, key]);
  return result.rows[0] ?? null;
}
function existing(row: ImportRow, digest: string): Exclude<ExistingAgentImportOutcome, { kind: "missing" }> {
  if (row.payload_digest !== digest) return { kind: "idempotency-conflict" };
  if (row.status === "succeeded" && row.result_json) return { kind: "replayed", result: row.result_json, ...(row.metadata_only ? { metadataOnly: true } : {}) };
  return { kind: "previous-failure", failureCode: row.failure_code ?? "AGENT_STARTER_PACK_INVALID" };
}

/**
 * 失败不是终局（与 skill 侧 `isRetryableFailure` 同一纪律）：请求体只有 `{packId, packVersion,
 * idempotencyKey}`，失败原因（pack 根目录未配置、包缺失/不合规、名称冲突）都取决于服务端配置与状态；
 * 缓存成终局会让运维修好后同键重试永远重放旧 404。同键同摘要的失败行由重试接管；不同摘要仍是冲突。
 */
function isRetryableFailure(row: ImportRow, digest: string): boolean {
  return row.status === "failed" && row.payload_digest === digest;
}

interface InstalledOfficialRole {
  id: string;
  stable_name: string;
  version_id: string;
  role_ref: string;
}

function isLaterRelease(next: string, previous: string): boolean {
  const release = /^\d+\.\d+\.\d+$/;
  return release.test(next) && release.test(previous)
    && next.localeCompare(previous, "en", { numeric: true }) > 0;
}

export class PgOfficialAgentRolePackImportRepository implements OfficialAgentRolePackImportRepository {
  constructor(private readonly db: DatabasePort) {}

  findExisting(input: Parameters<OfficialAgentRolePackImportRepository["findExisting"]>[0]) {
    return this.db.withTenant(input.orgId, async (s): Promise<ExistingAgentImportOutcome> => {
      const row = await findImport(s, input.orgId, input.idempotencyKey);
      return row ? existing(row, input.payloadDigest) : { kind: "missing" };
    });
  }

  persistVerified(input: Parameters<OfficialAgentRolePackImportRepository["persistVerified"]>[0]) {
    if (input.pack.schemaVersion === 2) return persistPortableImport(this.db, { ...input, kind: "official-agent", pack: input.pack }, (s, createdIds) => this.persistInSession(input, s, createdIds));
    return this.db.withTenant(input.orgId, s => this.persistInSession(input, s));
  }

  private async persistInSession(input: Parameters<OfficialAgentRolePackImportRepository["persistVerified"]>[0], s: TenantSession, createdIds?: Set<string>): Promise<PersistVerifiedOfficialAgentRolePackOutcome> {
      // Set app.current_user_id so agents_tenant / agent_versions_tenant RLS policies
      // (creator_id = app.current_user_id) admit tenant-authored official role pack imports.
      await s.query("SELECT set_config('app.current_user_id', $1, true)", [input.actorId]);
      await s.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 418))", [input.orgId]);
      const prior = await findImport(s, input.orgId, input.idempotencyKey);
      const retrying = prior !== null && isRetryableFailure(prior, input.payloadDigest);
      if (prior && !retrying) return existing(prior, input.payloadDigest);
      const importId = retrying ? prior.id : `agent-import-${randomUUID()}`;
      const importedAt = new Date().toISOString();
      if (retrying) await s.query("UPDATE agent_starter_pack_imports SET status='pending',failure_code=NULL,result_json=NULL,pack_digest=$3,administrator_id=$4,imported_at=$5 WHERE id=$1 AND org_id=$2", [importId, input.orgId, input.pack.packDigest, input.actorId, importedAt]);
      else await s.query(`INSERT INTO agent_starter_pack_imports (id,org_id,pack_id,pack_version,pack_digest,payload_digest,idempotency_key,administrator_id,imported_at,status,result_json,failure_code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',NULL,NULL)`, [importId, input.orgId, input.pack.packId, input.pack.packVersion, input.pack.packDigest, input.payloadDigest, input.idempotencyKey, input.actorId, importedAt]);

      const history = input.pack.packId === OFFICIAL_AGENT_ROLE_PACK_ID ? (await s.query<{ pack_version: string; pack_digest: string; result_json: AgentStarterImportResult }>(
        `SELECT pack_version,pack_digest,result_json FROM agent_starter_pack_imports
         WHERE org_id=$1 AND pack_id=$2 AND status='succeeded'`,
        [input.orgId, input.pack.packId],
      )).rows : [];
      // Upgrade receipts contain only selected roles. Use all successful receipts for provenance.
      const previousIds = [...new Set(history.flatMap((row) => row.result_json.agentIds))];
      const installed = new Map<string, InstalledOfficialRole>();
      if (previousIds.length > 0 && previousIds.length < input.pack.agents.length
          && history.every((row) => isLaterRelease(input.pack.packVersion, row.pack_version)
            || (row.pack_version === input.pack.packVersion && row.pack_digest === input.pack.packDigest))) {
        const rows = await s.query<InstalledOfficialRole>(
          `SELECT a.id,a.stable_name,v.id AS version_id,c.abbr AS role_ref
           FROM agents a
           JOIN agent_versions v ON v.org_id=a.org_id AND v.agent_id=a.id AND v.id=a.published_version_id
           JOIN capability_listings c ON c.org_id=a.org_id AND c.id=a.id AND c.kind='agent'
           WHERE a.org_id=$1 AND a.catalog_source='official' AND v.catalog_source='official'
             AND a.id=ANY($2::text[])
           FOR UPDATE OF a`,
          [input.orgId, previousIds],
        );
        const nextRoleRefs = new Map(input.pack.agents.map((agent) => [agent.stableName, agent.roleRef]));
        // Treat the new release as additive only if every previously imported role still belongs to this pack.
        if (rows.rows.length === previousIds.length
            && rows.rows.every((row) => nextRoleRefs.get(row.stable_name) === row.role_ref)) {
          for (const role of rows.rows) installed.set(role.stable_name, role);
        }
      }
      const newAgents = input.pack.agents.filter((agent) => !installed.has(agent.stableName));

      // UC-3 E2 后半：挂载的 skillVersions 必须在本组织已发布目录里、Skill 为 verified 且摘要一致，否则
      // UNRESOLVED_SKILL_REF，事务回滚、DB 无新增行（下面的 INSERT 都还没跑）。
      const refs = newAgents.flatMap((agent) => agent.skillVersions);
      if (refs.length) {
        // EV05 / ADR-119 #4（work-eval I-8）：官方 Agent 只能绑定目录通道为 verified 的 Skill；
        // 无目录行 / candidate / deprecated 一律视为无法解析（同一失败码 UNRESOLVED_SKILL_REF）。
        const found = await s.query<{ id: string; content_digest: string }>(
          `SELECT sv.id, sv.content_digest FROM skill_versions sv
             JOIN skill_catalog_entries e ON e.org_id = sv.org_id AND e.skill_id = sv.skill_id AND e.channel = 'verified'
            WHERE sv.org_id=$1 AND sv.id=ANY($2::text[]) AND sv.published=true`,
          [input.orgId, refs.map((ref) => ref.versionId)],
        );
        const byId = new Map(found.rows.map((row) => [row.id, row.content_digest]));
        const missingIds = refs.filter((ref) => byId.get(ref.versionId) !== ref.digest).map((ref) => ref.versionId);
        if (missingIds.length > 0) {
          await s.query("UPDATE agent_starter_pack_imports SET status='failed',failure_code='UNRESOLVED_SKILL_REF' WHERE id=$1 AND org_id=$2", [importId, input.orgId]);
          return { kind: "skill-unresolved", missingIds: [...new Set(missingIds)] };
        }
      }

      const stableNames = newAgents.map((agent) => agent.stableName);
      const names = newAgents.map((agent) => agent.name.toLocaleLowerCase());
      const conflicts = await s.query<{ present: boolean }>(`SELECT EXISTS (SELECT 1 FROM agents WHERE org_id=$1 AND (stable_name=ANY($2::text[]) OR lower(name)=ANY($3::text[])) UNION ALL SELECT 1 FROM capability_listings WHERE org_id=$1 AND kind='agent' AND lower(name)=ANY($3::text[])) AS present`, [input.orgId, stableNames, names]);
      if (conflicts.rows[0]?.present || (history.length > 0 && installed.size === 0 && input.pack.schemaVersion === 2)) {
        await s.query("UPDATE agent_starter_pack_imports SET status='failed',failure_code='AGENT_STARTER_PACK_CONFLICT' WHERE id=$1 AND org_id=$2", [importId, input.orgId]);
        return { kind: "name-conflict" };
      }

      const resolvedSkills = await resolveOfficialRoleSkillRefs(s, input.orgId, input.pack);
      const agentIds: string[] = []; const versionIds: string[] = [];
      for (const agent of input.pack.agents) {
        const existingRole = installed.get(agent.stableName);
        if (existingRole) {
          agentIds.push(existingRole.id);
          versionIds.push(existingRole.version_id);
          continue;
        }
        const agentId = `agent-${randomUUID()}`; const versionId = `agent-version-${randomUUID()}`;
        agentIds.push(agentId); versionIds.push(versionId);
        await s.query(
          `INSERT INTO agents (
             id,org_id,stable_name,name,status,creator_id,created_at,updated_at,published_version_id,
             publish_state,visibility,
             role_label,role_label_needs_confirmation,
             avatar,role_category,catalog_source,workflow_allowlist,delegation_policy,escalation_policy,kpi,tags
           ) VALUES ($1,$2,$3,$4,'enabled',$5,$6,$6,NULL,'运行中','全组织可用',$7,false,$8::jsonb,$9,'official',$10::text[],$11::jsonb,$12::jsonb,$13::jsonb,$14::text[])`,
          [
            agentId, input.orgId, agent.stableName, agent.name, input.actorId, importedAt,
            agent.roleLabel,
            agent.role.avatar === null ? null : JSON.stringify(agent.role.avatar),
            agent.role.roleCategory,
            [...agent.role.workflowAllowlist],
            JSON.stringify(agent.role.delegationPolicy),
            JSON.stringify(agent.role.escalationPolicy),
            JSON.stringify(agent.role.kpi),
            [...agent.role.tags],
          ],
        );
        createdIds?.add(agentId);
        await insertAgentVersionFromDraft(s, { versionId, orgId: input.orgId, agentId, semanticLabel: agent.semanticVersion, instructionDigest: agent.instructionDigest, instructions: agent.instructions, skillVersionIds: resolvedSkills.get(agent.stableName)!.pins, pendingSkillBindings: resolvedSkills.get(agent.stableName)!.pending, modelProvider: agent.modelProvider, modelId: agent.modelId, toolPolicy: agent.toolPolicy, creatorId: input.actorId, at: importedAt });
        await s.query("UPDATE agents SET published_version_id=$3,updated_at=$4 WHERE id=$1 AND org_id=$2", [agentId, input.orgId, versionId, importedAt]);
        if (input.orgId !== PLATFORM_ORG_ID) {
          await catalogMarkPublished(s, "agent", agentId, versionId, input.actorId, input.orgId, "internal");
        }
        // toolPolicy 中的分类不产生任何授权（ADR-120 #2，I-6）：这里只写目录行，不触碰任何
        // 授权/凭证表——与普通 starter-pack 导入完全同一条纪律。
        await s.query("INSERT INTO capability_listings (id,org_id,kind,name,scope,owner_team_id,enabled,endpoint,abbr,duty,role_label,role_label_needs_confirmation) VALUES ($1,$2,'agent',$3,'org-wide',NULL,true,NULL,$4,$5,$6,false)", [agentId, input.orgId, agent.name, agent.roleRef, starterAgentDisplayDefaults(agent).duty, agent.roleLabel]);
      }
      const result: AgentStarterImportResult = { importId, packId: input.pack.packId, packVersion: input.pack.packVersion, packDigest: input.pack.packDigest, status: "succeeded", agentIds, versionIds, importedAt };
      await s.query("UPDATE agent_starter_pack_imports SET status='succeeded',result_json=$3::jsonb,failure_code=NULL WHERE id=$1 AND org_id=$2", [importId, input.orgId, JSON.stringify(result)]);
      return { kind: "created", result };
  }

  importedOfficialStableNames(orgId: Parameters<OfficialAgentRolePackImportRepository["importedOfficialStableNames"]>[0]) {
    return this.db.withTenant(orgId, async (s) => {
      const rows = await s.query<{ stable_name: string }>("SELECT stable_name FROM agents WHERE org_id=$1 AND catalog_source='official'", [orgId]);
      return rows.rows.map((r) => r.stable_name);
    });
  }
  recordFailure(input: Parameters<OfficialAgentRolePackImportRepository["recordFailure"]>[0]) {
    return this.db.withTenant(input.orgId, async (s) => {
      await s.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 418))", [input.orgId]);
      const prior = await findImport(s, input.orgId, input.idempotencyKey);
      if (prior && isRetryableFailure(prior, input.payloadDigest)) {
        await s.query("UPDATE agent_starter_pack_imports SET failure_code=$3,pack_digest=$4,administrator_id=$5,imported_at=$6 WHERE id=$1 AND org_id=$2", [prior.id, input.orgId, input.failureCode, input.packDigest, input.actorId, new Date().toISOString()]);
        return { kind: "previous-failure" as const, failureCode: input.failureCode };
      }
      if (prior) return existing(prior, input.payloadDigest);
      await s.query(`INSERT INTO agent_starter_pack_imports (id,org_id,pack_id,pack_version,pack_digest,payload_digest,idempotency_key,administrator_id,imported_at,status,result_json,failure_code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'failed',NULL,$10)`, [`agent-import-${randomUUID()}`, input.orgId, input.packId, input.packVersion, input.packDigest, input.payloadDigest, input.idempotencyKey, input.actorId, new Date().toISOString(), input.failureCode]);
      return { kind: "previous-failure" as const, failureCode: input.failureCode };
    });
  }
}
