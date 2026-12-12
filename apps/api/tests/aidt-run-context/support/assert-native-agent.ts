import { catalogRecordEnablement } from "../../../src/infrastructure/ai-catalog/catalog-storage";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import type { DatabasePort } from "../../../src/application/ports/database.port";
import { aidtNativeAgentStep } from "../../../src/application/agent/aidt-native-agent";
import { PLATFORM_ORG_ID, toOrgId } from "../../../src/domain/org-id";
import { insertAgentVersionFromDraft } from "../../../src/infrastructure/agent/agent-version-insert";
import { PgAidtNativeAgentRepository } from "../../../src/infrastructure/agent/pg-aidt-native-agent-repository";
import { catalogMarkPublished } from "../../../src/infrastructure/ai-catalog/catalog-publication-ledger";
import { PgEscalationStore } from "../../../src/infrastructure/agent-interrupts/pg-escalation-store";
import { addChatMessage } from "../../support/chat-db";
import { asApp } from "../../support/db";
import { createBridgePgFixture } from "./real-pg-fixture";

export async function assertNativeAgentPins(db: DatabasePort) {
  const f = await createBridgePgFixture(db);
  const repo = new PgAidtNativeAgentRepository(db);
  try {
    assert.equal(await repo.ensure(f.actor, { threadId: f.threadId, stageId: 1 }), undefined);
    const ids = new Set<string>();
    for (const stageId of [1, 2, 3, 4, 5, 6, 7] as const) {
      const pin = await f.mountApprovedSkill(stageId === 7 ? "aidt-project-summary" : "aidt-methods",
        stageId === 7 ? "1.0.4" : "1.4.2", aidtNativeAgentStep(stageId).skill);
      await assert.rejects(repo.ensure(f.actor,{threadId:f.threadId,stageId}),{message:"AIDT_STAGE_UNAVAILABLE"});
      const release=await db.withTenant(toOrgId(PLATFORM_ORG_ID), async s => (await s.query<{id:string;version:string}>(
        "SELECT a.id,v.id AS version FROM agents a JOIN agent_versions v ON v.id=a.published_version_id WHERE a.stable_name LIKE $1 AND v.skill_version_ids=ARRAY[$2]::text[]",
        [`aidt-guide-v1-${stageId}-%`,pin.versionId])).rows[0]!);
      await db.withTenant(toOrgId(f.orgId),s=>catalogRecordEnablement(s,f.orgId,"agent",release.id,release.version,release.id,release.version,f.importerId,randomUUID()));
      const [first, second] = await Promise.all([repo.ensure(f.actor, { threadId: f.threadId, stageId }), repo.ensure(f.actor, { threadId: f.threadId, stageId })]);
      assert.ok(first); assert.equal(second, first); ids.add(first!);
      assert.equal(await repo.accepts(f.orgId, first!), true);
      assert.equal(await repo.accepts(f.otherOrgId, first!), false);
      const version = await asApp(f.orgId, s => s.query<{ id: string; skill_version_ids: string[]; catalog_source: string; publication: string }>(
        `SELECT v.id,v.skill_version_ids,v.catalog_source,p.entity_id AS publication FROM agents a JOIN agent_versions v ON v.id=a.published_version_id
         JOIN ai_catalog_publications p ON p.kind='agent' AND p.entity_id=a.id AND p.version_id=v.id WHERE a.org_id IS NULL AND a.id=$1`, [first]));
      assert.deepEqual(version.rows[0]?.skill_version_ids, [pin.versionId]);
      assert.equal(version.rows[0]?.catalog_source, "official");
      assert.equal(version.rows[0]?.publication, first);
      assert.equal(await repo.accepts(f.orgId, first!, version.rows[0]!.id), true);
      assert.equal(await repo.accepts(f.orgId, first!, "unrelated-version"), false);
      // A queued run attests its immutable version even if publication advances.
      const frozen = version.rows[0]!.id;
      const message = randomUUID();
      await addChatMessage({orgId:f.orgId, id:message, threadId:f.threadId, authorId:f.studentId, body:"Pinned AIDT step"});
      const runId = randomUUID();
      await asApp(f.orgId, s => s.query(
        "INSERT INTO agent_runs(id,org_id,thread_id,input_message_id,agent_id,agent_version_id,skill_version_ids,model_provider,model_id,status) VALUES($1,$2,$3,$4,$5,$6,'[]','deep-agent','test','queued')",
        [runId, f.orgId, f.threadId, message, first, frozen],
      ));
      const platform = toOrgId(PLATFORM_ORG_ID);
      const next = randomUUID();
      // Run temporary publication changes in an uncommitted transaction. Other
      // suites can mount the same immutable official pack while this check runs.
      const rollback = new Error("ROLLBACK_TEST_PUBLICATION");
      await assert.rejects(db.withTenant(platform, async session => {
        const inside: DatabasePort = {
          async withTenant(scope, run) {
            await session.query("SELECT set_config('app.current_org',$1,true)", [scope]);
            try { return await run(session); }
            finally { await session.query("SELECT set_config('app.current_org',$1,true)", [platform]); }
          },
          withoutTenant: () => { throw new Error("Unscoped test query"); }, close: async () => {},
        };
        const staged = new PgAidtNativeAgentRepository(inside);
        await insertAgentVersionFromDraft(session, {
          versionId: next, orgId: platform, agentId: first!, semanticLabel: next, instructionDigest: "0".repeat(64),
          instructions: "Changed guide", skillVersionIds: [], modelProvider: "deep-agent", modelId: "test", toolPolicy: [],
          creatorId: "aidt-fixture", at: new Date().toISOString(),
        });
        await catalogMarkPublished(session, "agent", first!, next, "aidt-fixture");
        await session.query("UPDATE agents SET published_version_id=$2 WHERE id=$1 AND org_id IS NULL", [first, next]);
        assert.equal(await staged.accepts(f.orgId, first!), true);
        assert.equal(await staged.accepts(f.orgId, first!, next), false);
        assert.equal(await staged.accepts(f.orgId, first!, frozen), true);
        if (stageId === 1) {
          const interrupt = randomUUID();
          await inside.withTenant(f.orgId, scoped => scoped.query("UPDATE agent_runs SET status='running',started_at=now() WHERE id=$1", [runId]));
          await inside.withTenant(f.orgId, scoped => scoped.query(
            "UPDATE agent_runs SET status='awaiting_tool_permission',pending_permission_request_id=$2,pending_tool_name='escalate_matter' WHERE id=$1",
            [runId, interrupt],
          ));
          const store = new PgEscalationStore(inside);
          const pending = await store.findPendingByInterruptId(f.orgId, interrupt);
          assert.equal(pending?.runId, runId);
          const expected = await session.query<{ policy: unknown }>("SELECT escalation_policy AS policy FROM agent_versions WHERE id=$1", [frozen]);
          assert.deepEqual(pending?.escalationPolicy, expected.rows[0]!.policy);
          assert.equal(await store.findPendingByInterruptId(f.otherOrgId, interrupt), null);
        }
        await session.query("UPDATE agents SET published_version_id=NULL WHERE id=$1 AND org_id IS NULL", [first]);
        assert.equal(await staged.accepts(f.orgId, first!, frozen), false);
        throw rollback;
      }), error => error === rollback);
    }
    assert.equal(ids.size, 7);
    const ordinary = await f.publishAgent([]);
    assert.equal(await repo.accepts(f.orgId, ordinary.agentId), false);
  } finally { await f.cleanup(); }
}
