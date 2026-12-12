import { BOOTSTRAP_WRITE_COLUMNS } from "../deploy/bootstrap-write-columns";
import { createHash, randomUUID } from "node:crypto";
import type { DatabasePort } from "../../application/ports/database.port";
import type { OrgId } from "../../domain/org-id";
import { PLATFORM_ORG_ID, toOrgId } from "../../domain/org-id";
import { ensurePlatformOrgSeeded } from "../skill/ensure-platform-skill-catalog";
import { catalogMarkManaged, catalogMarkPublished } from "../ai-catalog/catalog-publication-ledger";
import { catalogLockOrganization, catalogPublicationExists, catalogRecordEnablement, catalogMissingAgentSkills } from "../ai-catalog/catalog-storage";
import { insertAgentVersionFromDraft } from "./agent-version-insert";

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

export function systemAgentId(stableName: string): string {
  return `agent-system-${sha256(stableName)}`;
}

/** Server-authored preset used for the shared catalog definition and its frozen version. */
export interface SystemAgentTemplate {
  readonly stableName: string;
  /** Only presets required by normal chat or the authorized AIDT stage bootstrap. */
  readonly requiredForConsumer?: true;
  readonly name: string;
  /**
   * roster 展示用的缩写与职责（#619 收敛后 `capability_listings` 的
   * `capability_listings_agent_needs_abbr_duty` CHECK 强制 `kind='agent'` 两者非空）。
   *
   * ⚠ 这两列**不是可选装饰**：F110 的 I-17（domain.md）要求"每个 agent 必须有非空
   * duty"。系统预置 agent 与人建的 agent 走同一张目录表、同一条 roster 选择器，
   * 所以它们同样要回答"这个 agent 是干什么的"——不给默认值、不在 SQL 里兜底，
   * 缺了就让模板作者显式补上。
   */
  readonly abbr: string;
  readonly duty: string;
  /**
   * #1705（#728 D-1）—— 简短角色头衔（如「通用助手」）。与 `duty`（一句话职责描述）
   * 是两个不同的展示位，同 `agents.role_label`/`role` 的区分——不给默认值、
   * 不派生自 `duty`，缺了就让模板作者显式补上（同 `abbr`/`duty` 这两列的既有纪律）。
   */
  readonly roleLabel: string;
  readonly instructions: string;
  /** 幂等锁的 key——必须跟 `stableName` 一一对应且互不相同，否则两个模板会互相排队。 */
  readonly lockKey: number;
  readonly skillVersionIds?: readonly string[];
  readonly catalogSource?: "official";
  /** 返回这个 agent 应该 pin 的 model_provider/model_id；不同模板可能读不同的 env。 */
  resolveModel(): { readonly provider: string; readonly modelId: string };
}

export interface EnsureSystemAgentResult {
  readonly agentId: string;
  readonly created: boolean;
}

export async function ensureSystemAgent(
  db: DatabasePort,
  template: SystemAgentTemplate,
  input: { readonly orgId: string; readonly actorId: string; readonly now: Date },
): Promise<EnsureSystemAgentResult> {
  // Only server-authored templates enter this path. Historical tenant definitions can
  // share a stable name, so never adopt or publish an existing row by name.
  const agentId = systemAgentId(template.stableName);
  const author = "system:platform-presets";
  const platform = toOrgId(PLATFORM_ORG_ID);
  const existingPlatform = await db.withTenant(platform, s =>
    s.query("SELECT id FROM organizations WHERE id=$1", [platform]),
  );
  if (existingPlatform.rows.length === 0) await ensurePlatformOrgSeeded();
  const release = await db.withTenant(platform, async (s) => {
    await s.query("SELECT pg_advisory_xact_lock(hashtextextended($1, $2))", [agentId, template.lockKey]);
    const existing = await s.query<{ id: string; published_version_id: string | null }>(
      "SELECT id,published_version_id FROM agents WHERE org_id IS NULL AND id=$1", [agentId],
    );
    if (existing.rows.length) return { versionId: existing.rows[0]!.published_version_id, created: false };

    const versionId = `agent-version-${randomUUID()}`;
    const nowIso = input.now.toISOString();
    const instructionDigest = sha256(template.instructions);
    const { provider, modelId } = template.resolveModel();

    await s.query(
      `INSERT INTO agents (${BOOTSTRAP_WRITE_COLUMNS.agentInsertColumns.join(",")},catalog_source,initials,role,visibility,instructions,model_id,source)
       VALUES ($1,NULL,$2,$3,'enabled',$4,$5,$5,NULL,$6,false,'official',$7,$8,'全组织可用',$9,$10,'self')`,
      [agentId, template.stableName, template.name, author, nowIso, template.roleLabel, template.abbr, template.duty, template.instructions, modelId],
    );
    await insertAgentVersionFromDraft(s, {
      versionId, orgId: PLATFORM_ORG_ID, agentId, semanticLabel: "v1", instructionDigest,
      instructions: template.instructions, skillVersionIds: template.skillVersionIds ?? [], modelProvider: provider, modelId,
      toolPolicy: [], creatorId: author, at: nowIso,
    });
    await s.query(
      "UPDATE agents SET published_version_id=$2, publish_state='运行中' WHERE id=$1 AND org_id IS NULL",
      [agentId, versionId],
    );
    await catalogMarkManaged(s, "agent", agentId);
    await catalogMarkPublished(s, "agent", agentId, versionId, author);
    return { versionId, created: true };
  });
  if (template.requiredForConsumer && input.orgId !== platform && release.versionId) {
    const version = release.versionId;
    await db.withTenant(toOrgId(input.orgId), async session => {
      await catalogLockOrganization(session, input.orgId);
      // A replay must respect an administrator's subsequent disable or upgrade.
      const previous = await session.query(
        "SELECT 1 FROM ai_catalog_enablement_receipts WHERE org_id=$1 AND kind='agent' AND origin_id=$2 LIMIT 1",
        [input.orgId, agentId],
      );
      if (previous.rows.length || !await catalogPublicationExists(session, "agent", agentId, version)) return;
      await catalogRecordEnablement(session,input.orgId,"agent",agentId,version,agentId,version,author,randomUUID());
      if ((await catalogMissingAgentSkills(session, agentId, version)).unsatisfied) {
        throw new Error("CATALOG_DEPENDENCIES_REQUIRE_INSTALLATION");
      }
    });
  }
  return { agentId, created: release.created };
}

/** Re-exported so callers don't need a second import just for the type. */
export type { DatabasePort, OrgId };
