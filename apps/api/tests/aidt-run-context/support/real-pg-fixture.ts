import { catalogRecordEnablement } from "../../../src/infrastructure/ai-catalog/catalog-storage";
import { createHash, randomUUID } from "node:crypto";
import type { SaveStageInput, SharedStageValue } from "@repo/contracts/aidt-stages";
import { aidtRoundConfirmation, aidtRoundDigest, aidtRoundPayload } from "@repo/contracts/aidt-workshop/aidt-round-completion";
import { AidtStagesService } from "../../../src/application/aidt-stages/service";
import { importSkillStarterPack } from "../../../src/application/skill-import/import-skill-starter-pack";
import type { PublishedAgentSnapshot } from "../../../src/application/chat/message-command-ports";
import { PLATFORM_ORG_ID, toOrgId } from "../../../src/domain/org-id";
import { PgAidtStageRepository } from "../../../src/infrastructure/aidt-stages/pg-aidt-stage-repository";
import type { DatabasePort } from "../../../src/application/ports/database.port";
import { PgIdentityRepository } from "../../../src/infrastructure/identity/pg-identity-repository";
import { FileSkillStarterPackSource, REPO_SKILL_STARTER_PACK_ROOT } from "../../../src/infrastructure/skill/file-skill-starter-pack-source";
import { PgSkillStarterImportRepository } from "../../../src/infrastructure/skill/pg-skill-starter-import-repository";
import { ensurePlatformOrgSeeded, SERVICE_ACTOR_ID } from "../../../src/infrastructure/skill/ensure-platform-skill-catalog";
import { catalogMarkManaged, catalogMarkPublished } from "../../../src/infrastructure/ai-catalog/catalog-publication-ledger";
import { addChatThread } from "../../support/chat-db";
import { addOrgMember, asApp, asOwner, resetOrgs, seedOrg } from "../../support/db";

/** Real tenant rows and real stage usecase. No provider, HTTP interception or shared grants. */
export async function createBridgePgFixture(db: DatabasePort) {
  await ensurePlatformOrgSeeded();
  const platform = toOrgId(PLATFORM_ORG_ID);
  const prefix = `aidt-context-pg-${randomUUID()}`;
  const orgId = toOrgId(`${prefix}-org`), otherOrgId = toOrgId(`${prefix}-other-org`);
  const projectId = `${prefix}-project`, privateProjectId = `${prefix}-private`, otherProjectId = `${prefix}-other-project`;
  const ownerId = `${prefix}-owner`, studentId = `${prefix}-student`, outsiderId = `${prefix}-outsider`, importerId = `${prefix}-import-admin`;
  const threadId = `${prefix}-thread`, summaryThreadId = `${prefix}-summary-thread`;
  await seedOrg({ orgId, projectId, projectKind: "general", groupNames: [] });
  await seedOrg({ orgId: otherOrgId, projectId: otherProjectId, projectKind: "general", groupNames: [] });
  for (const userId of [ownerId, studentId, outsiderId]) await addOrgMember(orgId, userId, "consultant", null);
  await addOrgMember(orgId, importerId, "admin", null);
  await addOrgMember(otherOrgId, outsiderId, "consultant", null);
  await asApp(orgId, async session => {
    await session.query("INSERT INTO projects(id,org_id,name,kind) VALUES($1,$2,$3,'general')", [privateProjectId, orgId, "Synthetic private group"]);
    await session.query("INSERT INTO general_projects(id,org_id) VALUES($1,$2)", [privateProjectId, orgId]);
    for (const id of [projectId, privateProjectId]) await session.query("INSERT INTO project_tags(org_id,project_id,tag) VALUES($1,$2,'workspacex:aidt')", [orgId, id]);
    for (const [id, userId, role] of [[projectId, ownerId, "owner"], [projectId, studentId, "collaborator"], [privateProjectId, outsiderId, "owner"]]) {
      await session.query("INSERT INTO general_project_members(org_id,project_id,user_id,role) VALUES($1,$2,$3,$4)", [orgId, id, userId, role]);
    }
  });
  await asApp(otherOrgId, async session => {
    await session.query("INSERT INTO project_tags(org_id,project_id,tag) VALUES($1,$2,'workspacex:aidt')", [otherOrgId, otherProjectId]);
    await session.query("INSERT INTO general_project_members(org_id,project_id,user_id,role) VALUES($1,$2,$3,'owner')", [otherOrgId, otherProjectId, outsiderId]);
  });
  for (const id of [threadId, summaryThreadId]) await addChatThread({ orgId, id, projectId, visibilityScope: "plenary", createdBy: studentId });
  const stages = new AidtStagesService(new PgAidtStageRepository(db), () => true);
  const actor = { orgId, projectId, userId: studentId, threadId };
  const owner = { orgId, projectId, userId: ownerId, threadId };
  const markers = { s1: `DB_A_S1_V1_${prefix}`, s2: `DB_A_S2_V1_${prefix}`, next: `DB_A_NEW_HEAD_${prefix}`, private: `DB_B_PRIVATE_${prefix}`, forged: `FORGED_CLIENT_ONLY_${prefix}` };
  async function save(stageId: number, fields: Record<string, string>, sourceStageRevisions: SaveStageInput["sourceStageRevisions"] = []) {
    const { stage } = await stages.get(actor, stageId);
    return (await stages.save(actor, { projectId, stageId, operationId: randomUUID(), expectedRevision: stage?.revision ?? 0,
      content: { schemaVersion: 1, draft: { fields, ideas: [], selectedIdeaId: "" } }, sourceStageRevisions })).stage;
  }
  /** Materialize an already saved pre-rollout fixture with the same owner-only cutover pointer as the migration. */
  async function seedHistoricalStage(stageId: number, content: SharedStageValue["content"], refs: SaveStageInput["sourceStageRevisions"] = []) {
    const result = await asOwner(async session => {
      const row = await session.query<{revision: number}>(`INSERT INTO aidt_stage_revisions
        (org_id,project_id,stage_id,revision,content,source_stage_revisions,updated_by,operation_id,request_key)
        SELECT $1,$2,$3,COALESCE(MAX(revision),0)+1,$4::jsonb,$5::jsonb,$6,$7,'pre-rollout-fixture'
        FROM aidt_stage_revisions WHERE org_id=$1 AND project_id=$2 AND stage_id=$3 RETURNING revision`,
        [orgId,projectId,stageId,JSON.stringify(content),JSON.stringify(refs),actor.userId,randomUUID()]);
      const revision = row.rows[0]!.revision;
      await session.query(`INSERT INTO aidt_guide_legacy_heads VALUES ($1,$2,$3,$4)
        ON CONFLICT(org_id,project_id,stage_id) DO UPDATE SET revision=EXCLUDED.revision`,[orgId,projectId,stageId,revision]);
      return revision;
    });
    return (await stages.getRevision(actor,stageId,result)).stage!;
  }
  async function confirmProblemStage(fields: Record<string, string> = { initial: "午休时如何确认取餐位置？" }) {
    const draft = { fields, ideas: [], selectedIdeaId: "" };
    const digest = await aidtRoundDigest(aidtRoundPayload(projectId, 1, draft, []));
    return seedHistoricalStage(1, { schemaVersion: 1, draft: { ...draft, fields: { ...fields, roundCompletion: aidtRoundConfirmation(projectId, 1, digest, false) } } });
  }
  const s1 = await save(1, { initial: markers.s1, initialSource: "guess", initialBasis: "Synthetic classroom guess, not research." });
  const s2 = await save(2, { guide: markers.s2 }, [{ stageId: 1, revision: s1.revision }]);
  const privateActor = { orgId, projectId: privateProjectId, userId: outsiderId };
  await stages.save(privateActor, { projectId: privateProjectId, stageId: 1, operationId: randomUUID(), expectedRevision: 0,
    content: { schemaVersion: 1, draft: { fields: { initial: markers.private }, ideas: [], selectedIdeaId: "" } }, sourceStageRevisions: [] });
  async function mountApprovedSkill(packId: string, packVersion: string, stableName: string, targetThreadId = threadId) {
    const outcome = await importSkillStarterPack({ identities: new PgIdentityRepository(db), packs: new FileSkillStarterPackSource(REPO_SKILL_STARTER_PACK_ROOT), imports: new PgSkillStarterImportRepository(db) },
      { actorId: SERVICE_ACTOR_ID, orgId: platform, packId, packVersion, idempotencyKey: `aidt-test-platform-${packId}-${packVersion}` });
    const pin = await db.withTenant(platform, async session => {
      const result = await session.query<{ skill_id: string; version_id: string; content_digest: string }>(
        `SELECT s.id AS skill_id,v.id AS version_id,v.content_digest FROM skills s JOIN skill_versions v ON v.skill_id=s.id
         WHERE s.org_id IS NULL AND v.org_id IS NULL AND s.stable_name=$1 AND s.id=ANY($2::text[])
           AND v.published AND v.id=ANY($3::text[])`, [stableName, outcome.result.skillIds, outcome.result.versionIds]);
      const row = result.rows[0];
      if (result.rows.length !== 1 || !row) throw new Error("APPROVED_FIXTURE_SKILL_NOT_IMPORTED");
      await catalogMarkManaged(session, "skill", row.skill_id);
      await catalogMarkPublished(session, "skill", row.skill_id, row.version_id, SERVICE_ACTOR_ID);
      return row;
    });
    await db.withTenant(orgId,s=>catalogRecordEnablement(s,orgId,"skill",pin.skill_id,pin.version_id,pin.skill_id,pin.version_id,importerId,randomUUID()));
    const mountId = `${prefix}-mount-${randomUUID()}`;
    await asApp(orgId, session => session.query("INSERT INTO thread_skill_mounts(mount_id,org_id,thread_id,skill_id,version_id,mounted_at) VALUES($1,$2,$3,$4,$5,now())", [mountId, orgId, targetThreadId, pin.skill_id, pin.version_id]));
    return { skillId: pin.skill_id, versionId: pin.version_id, contentDigest: pin.content_digest, mountId,
      importedPackId: packId, importedPackVersion: packVersion, platformPublishedPackImport: true as const };
  }
  let generalAgentId: string | undefined, agentVersionNumber = 0;
  async function publishAgent(skillVersionIds: readonly string[]): Promise<PublishedAgentSnapshot> {
    const existing = generalAgentId;
    const agentId = existing ?? `${prefix}-agent-${randomUUID()}`, agentVersionId = `${prefix}-agent-version-${randomUUID()}`;
    const semanticLabel = `1.0.${++agentVersionNumber}`;
    const instructions = "Synthetic no-supplier integration agent. Student decisions remain unverified; never invent research.";
    await db.withTenant(platform, async session => {
      if (!existing) await session.query("INSERT INTO agents(id,org_id,stable_name,name,status,creator_id,created_at,updated_at,visibility,publish_state) VALUES($1,NULL,'general','Synthetic general context integration','enabled',$2,now(),now(),'全组织可用','运行中')", [agentId, ownerId]);
      await session.query("INSERT INTO agent_versions(id,org_id,agent_id,semantic_label,instruction_digest,instructions,skill_version_ids,model_provider,model_id,tool_policy,creator_id,created_at,published_at) VALUES($1,NULL,$2,$7,$3,$4,$5::text[],'deep-agent','synthetic-recording-only','[]'::jsonb,$6,now(),now())", [agentVersionId, agentId, createHash("sha256").update(instructions).digest("hex"), instructions, skillVersionIds, ownerId, semanticLabel]);
      await session.query("UPDATE agents SET published_version_id=$1 WHERE org_id IS NULL AND id=$2", [agentVersionId, agentId]);
      await catalogMarkManaged(session, "agent", agentId);
      await catalogMarkPublished(session, "agent", agentId, agentVersionId, ownerId);
    });
    generalAgentId = agentId;
    return { agentId, agentVersionId, instructions, skillVersionIds, skillScope: "general", modelProvider: "deep-agent", modelId: "synthetic-recording-only" };
  }
  /** Negative fixture only: a familiar stableName must not authenticate different bytes. */
  async function mountUntrustedSkill(stableName: string, targetThreadId = threadId) {
    const skillId = `${prefix}-skill-${randomUUID()}`, versionId = `${prefix}-version-${randomUUID()}`, mountId = `${prefix}-mount-${randomUUID()}`;
    const markdown = `# ${stableName}\nSynthetic integration pin; no classroom or provider execution.`;
    const digest = createHash("sha256").update(markdown).digest("hex");
    await db.withTenant(platform, async session => {
      await session.query("INSERT INTO skills(id,org_id,stable_name,name,status,creator_id,created_at,updated_at) VALUES($1,NULL,$2,$2,'enabled',$3,now(),now())", [skillId, stableName, ownerId]);
      await session.query("INSERT INTO skill_versions(id,org_id,skill_id,semantic_label,content_digest,manifest,creator_id,created_at,published) VALUES($1,NULL,$2,'1.0.0',$3,'{}'::jsonb,$4,now(),false)", [versionId, skillId, digest, ownerId]);
      await session.query("INSERT INTO skill_version_files(org_id,version_id,path,content,media_type,digest) VALUES(NULL,$1,'SKILL.md',$2::bytea,'text/markdown',$3)", [versionId, Buffer.from(markdown), digest]);
      await session.query("SELECT wave2_publish_skill_version($1,$2)", [platform, versionId]);
      await catalogMarkManaged(session, "skill", skillId);
      await catalogMarkPublished(session, "skill", skillId, versionId, ownerId);
    });
    await asApp(orgId, session => session.query("INSERT INTO thread_skill_mounts(mount_id,org_id,thread_id,skill_id,version_id,mounted_at) VALUES($1,$2,$3,$4,$5,now())", [mountId, orgId, targetThreadId, skillId, versionId]));
    return { skillId, versionId, mountId };
  }
  return { prefix, orgId, otherOrgId, projectId, privateProjectId, otherProjectId, ownerId, studentId, outsiderId, importerId, threadId, summaryThreadId,
    actor, owner, markers, stages, s1, s2, save, seedHistoricalStage, confirmProblemStage, mountApprovedSkill, mountUntrustedSkill, publishAgent, cleanup: () => resetOrgs(orgId, otherOrgId) };
}
