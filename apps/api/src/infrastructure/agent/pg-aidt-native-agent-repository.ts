import { createHash } from "node:crypto";
import { toOrgId } from "../../domain/org-id";
import type { DatabasePort } from "../../application/ports/database.port";
import { aidtNativeAgentInstructions, aidtNativeAgentStep, type AidtNativeAgents } from "../../application/agent/aidt-native-agent";
import type { AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import { AidtStageError } from "../../domain/aidt-stages/errors";
import { ACTIVE_AGENT_VERSION, PUBLISHED_AGENT_ENABLED, PUBLISHED_AGENT_IN_SCOPE } from "./published-agent-sql";
import { DEFAULT_AGENT_TEMPLATE } from "./pg-default-agent-repository";
import { ensureSystemAgent } from "./pg-system-agent-repository";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const stableName = (stage: AidtGuideStage, version: string) => `aidt-guide-v1-${stage}-${digest(version).slice(0, 24)}`;
type Identity = { stable_name: string; catalog_source: string; instruction_digest: string; skill_version_ids: string[] };

/** Bootstrap only after the caller has authorized the actual project/entity thread. */
export class PgAidtNativeAgentRepository implements AidtNativeAgents {
  constructor(private readonly db: DatabasePort) {}
  async ensure(actor: { orgId: string; userId: string }, input: { threadId: string; stageId: AidtGuideStage }): Promise<string | undefined> {
    const step = aidtNativeAgentStep(input.stageId);
    const versions = await this.db.withTenant(toOrgId(actor.orgId), async s => {
      const result = await s.query<{ version_id: string }>(
        `SELECT m.version_id FROM thread_skill_mounts m
         JOIN skill_versions v ON v.id=m.version_id AND v.org_id IS NULL AND v.published
         JOIN skills sk ON sk.id=v.skill_id AND sk.org_id IS NULL AND sk.id=m.skill_id
         JOIN ai_catalog_publications pub ON pub.kind='skill' AND pub.entity_id=sk.id AND pub.version_id=v.id
         WHERE sk.status='enabled' AND m.org_id=$1 AND m.thread_id=$2 AND m.removed_at IS NULL AND sk.stable_name=$3`,
        [actor.orgId, input.threadId, step.skill]);
      return result.rows;
    });
    if (!versions.length) return undefined; // The new thread's explicit Skill mount has not finished yet.
    if (versions.length !== 1) throw new AidtStageError("AIDT_STAGE_INVALID");
    const versionId = versions[0]!.version_id;
    const result = await ensureSystemAgent(this.db, {
      stableName: stableName(input.stageId, versionId), name: `AIDT · ${step.title}`, abbr: "AIDT",
      duty: `引导完成${step.title}，由步骤状态图保留信息与收轮决定`, roleLabel: "设计思维引导师",
      instructions: aidtNativeAgentInstructions(input.stageId), lockKey: 727000 + input.stageId,
      requiredForConsumer: true, skillVersionIds: [versionId], catalogSource: "official", resolveModel: DEFAULT_AGENT_TEMPLATE.resolveModel,
    }, { orgId: actor.orgId, actorId: actor.userId, now: new Date() });
    if (!await this.accepts(actor.orgId, result.agentId)) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
    return result.agentId;
  }
  async accepts(orgId: string, agentId: string, agentVersionId?: string): Promise<boolean> {
    return this.db.withTenant(toOrgId(orgId), async s => {
      const result = await s.query<Identity>(
        `SELECT a.stable_name,v.catalog_source,v.instruction_digest,v.skill_version_ids FROM agents a
         JOIN agent_versions v ON v.agent_id=a.id AND v.org_id IS NOT DISTINCT FROM a.org_id
         WHERE ${PUBLISHED_AGENT_IN_SCOPE} AND a.id=$2 AND ${PUBLISHED_AGENT_ENABLED}
           AND a.published_version_id IS NOT NULL AND v.id=COALESCE($3,${ACTIVE_AGENT_VERSION}) AND v.published_at IS NOT NULL
           AND EXISTS (SELECT 1 FROM thread_skill_mounts m WHERE m.org_id=$1 AND m.removed_at IS NULL
                       AND m.version_id = ANY(v.skill_version_ids))`, [orgId, agentId, agentVersionId ?? null]);
      const row = result.rows[0];
      const stage = Number(row?.stable_name.match(/^aidt-guide-v1-([1-7])-/u)?.[1]) as AidtGuideStage;
      return !!row && stage >= 1 && stage <= 7 && row.catalog_source === "official"
        && row.skill_version_ids.length === 1 && row.stable_name === stableName(stage, row.skill_version_ids[0]!)
        && row.instruction_digest === digest(aidtNativeAgentInstructions(stage));
    });
  }
}
