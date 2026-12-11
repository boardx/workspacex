import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import type { DatabasePort } from "../../../src/application/ports/database.port";
import { aidtNativeAgentStep } from "../../../src/application/agent/aidt-native-agent";
import { PLATFORM_ORG_ID, toOrgId } from "../../../src/domain/org-id";
import { insertAgentVersionFromDraft } from "../../../src/infrastructure/agent/agent-version-insert";
import { PgAidtNativeAgentRepository } from "../../../src/infrastructure/agent/pg-aidt-native-agent-repository";
import { catalogMarkPublished } from "../../../src/infrastructure/ai-catalog/catalog-publication-ledger";
import { addChatMessage } from "../../support/chat-db";
import { asApp } from "../../support/db";
import { createBridgePgFixture } from "./real-pg-fixture";

export async function assertNativeAgentPins(db: DatabasePort) {
  const f = await createBridgePgFixture(db);
  const repo = new PgAidtNativeAgentRepository(db);
  try {
    expect(await repo.ensure(f.actor, { threadId: f.threadId, stageId: 1 })).toBeUndefined();
    const ids = new Set<string>();
    for (const stageId of [1, 2, 3, 4, 5, 6, 7] as const) {
      const pin = await f.mountApprovedSkill(stageId === 7 ? "aidt-project-summary" : "aidt-methods",
        stageId === 7 ? "1.0.4" : "1.4.2", aidtNativeAgentStep(stageId).skill);
      const [first, second] = await Promise.all([repo.ensure(f.actor, { threadId: f.threadId, stageId }), repo.ensure(f.actor, { threadId: f.threadId, stageId })]);
      expect(first).toBeTruthy(); expect(second).toBe(first); ids.add(first!);
      expect(await repo.accepts(f.orgId, first!)).toBe(true);
      expect(await repo.accepts(f.otherOrgId, first!)).toBe(false);
      const version = await asApp(f.orgId, s => s.query<{ id: string; skill_version_ids: string[]; catalog_source: string; publication: string }>(
        `SELECT v.id,v.skill_version_ids,v.catalog_source,p.entity_id AS publication FROM agents a JOIN agent_versions v ON v.id=a.published_version_id
         JOIN ai_catalog_publications p ON p.kind='agent' AND p.entity_id=a.id AND p.version_id=v.id WHERE a.org_id IS NULL AND a.id=$1`, [first]));
      expect(version.rows[0]).toMatchObject({ skill_version_ids: [pin.versionId], catalog_source: "official", publication: first });
      expect(await repo.accepts(f.orgId, first!, version.rows[0]!.id)).toBe(true);
      expect(await repo.accepts(f.orgId, first!, "unrelated-version")).toBe(false);
      // A queued run attests its immutable version even if publication advances.
      const frozen = version.rows[0]!.id;
      const message = randomUUID();
      await addChatMessage({orgId:f.orgId, id:message, threadId:f.threadId, authorId:f.studentId, body:"Pinned AIDT step"});
      await asApp(f.orgId, s => s.query(
        "INSERT INTO agent_runs(id,org_id,thread_id,input_message_id,agent_id,agent_version_id,skill_version_ids,model_provider,model_id,status) VALUES($1,$2,$3,$4,$5,$6,'[]','deep-agent','test','queued')",
        [randomUUID(), f.orgId, f.threadId, message, first, frozen],
      ));
      const platform = toOrgId(PLATFORM_ORG_ID);
      const next = randomUUID();
      try {
        await db.withTenant(platform, async session => {
          await insertAgentVersionFromDraft(session, {
            versionId: next, orgId:platform, agentId:first!, semanticLabel:next, instructionDigest:"0".repeat(64),
            instructions:"Changed guide", skillVersionIds:[], modelProvider:"deep-agent", modelId:"test", toolPolicy:[],
            creatorId:"aidt-fixture", at:new Date().toISOString(),
          });
          await catalogMarkPublished(session,"agent",first!,next,"aidt-fixture");
          await session.query("UPDATE agents SET published_version_id=$2 WHERE id=$1 AND org_id IS NULL", [first,next]);
        });
        expect(await repo.accepts(f.orgId, first!)).toBe(false);
        expect(await repo.accepts(f.orgId, first!, frozen)).toBe(true);
        await db.withTenant(platform, s => s.query("UPDATE agents SET published_version_id=NULL WHERE id=$1 AND org_id IS NULL", [first]));
        expect(await repo.accepts(f.orgId, first!, frozen)).toBe(false);
      } finally {
        await db.withTenant(platform, s => s.query("UPDATE agents SET published_version_id=$2 WHERE id=$1 AND org_id IS NULL", [first,frozen]));
      }
    }
    expect(ids.size).toBe(7);
    const ordinary = await f.publishAgent([]);
    expect(await repo.accepts(f.orgId, ordinary.agentId)).toBe(false);
  } finally { await f.cleanup(); }
}
