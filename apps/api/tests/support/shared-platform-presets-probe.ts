// @global-scope-fixture table:auth_bootstrap_state: The calling PGlite test destroys its private database after the probe.
// @global-scope-fixture table:credentials: the migration test removes its disposable PGlite directory in finally.
import { PgPublishedAgentReader } from "../../src/infrastructure/chat/pg-chat-message-command-repository";
import { verifyCatalogAuthoring } from "./catalog-authoring-probe";
import { assertSharedSkillFiles } from "./shared-skill-files-probe";
import { assertNativeAgentPins } from "../aidt-run-context/support/assert-native-agent";
import { verifyWorkflowSkillCoordinates } from "./workflow-platform-skills-probe";
import { verifyCatalogConsumerReads } from "./catalog-consumer-reads-probe";
import assert from "node:assert/strict";
import * as storage from "../../src/infrastructure/ai-catalog/catalog-storage";
import pg from "pg";
import bcrypt from "bcryptjs";
import { probeBootstrapCompatibility } from "../../src/infrastructure/deploy/bootstrap-compatibility";
import { randomUUID } from "node:crypto";
import { toOrgId } from "../../src/domain/org-id";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { migrationConfig } from "../../src/infrastructure/db/pg-config";
import type { DatabasePort } from "../../src/application/ports/database.port";
import { PgOrganizationCreationRepository, organizationCreationId } from "../../src/infrastructure/auth/pg-organization-creation-repository";
import { PgWorkflowAccess } from "../../src/infrastructure/workflow/pg-workflow-access";
import { DEFAULT_AGENT_STABLE_NAME } from "../../src/application/agent/ensure-default-agent";

async function main() {
  const owner = new PgDatabase(migrationConfig());
  // The local socket runs every connection as its owner. Exercise runtime reads
  // and writes under the real restricted role on every tenant transaction.
  const app: DatabasePort = {
    withTenant: (orgId, run) => owner.withTenant(orgId, async s => {
      await s.query("SET LOCAL ROLE app_rw");
      return run(s);
    }),
    withoutTenant: () => { throw new Error("Unexpected unscoped application query"); },
    close: async () => {},
  };
  const userId = "shared-platform-presets-test";
  try {
    const password = randomUUID();
    const passwordHash = await bcrypt.hash(password, 12);
    await owner.withoutTenant(s => s.query(
      "INSERT INTO credentials(user_id,email,display_name,password_hash,email_verified_at) VALUES($1,'preset@local.test','Preset test',$2,now())", [userId, passwordHash],
    ));
    const repo = new PgOrganizationCreationRepository(app);
    const orgs: ReturnType<typeof organizationCreationId>[] = [];
    const versions = new Set<string>();
    let presetId: string | undefined;
    const workflow = new PgWorkflowAccess(app);
    for (const orgName of ["First organization", "Second organization"]) {
      const requestId = randomUUID();
      const orgId = organizationCreationId(userId, requestId);
      await repo.create({ userId, requestId, orgName });
      orgs.push(orgId);
      await repo.create({userId,requestId,orgName});
      const defaultId = await new PgPublishedAgentReader(app).resolveDefaultAgentId(orgId);
      assert.ok(defaultId);
      await app.withTenant(orgId, async s => {
        const enabled = await s.query<{origin_id:string}>("SELECT origin_id FROM ai_catalog_enablements WHERE org_id=$1 AND kind='agent'",[orgId]);
        assert.deepEqual(enabled.rows,[{origin_id:defaultId}]);
        assert.equal((await s.query("SELECT 1 FROM ai_catalog_enablement_receipts WHERE org_id=$1 AND origin_id=$2",[orgId,defaultId])).rows.length,1);
        const offers=await s.query<{entity_id:string;version_id:string}>("SELECT entity_id,version_id FROM ai_catalog_offers('agent') WHERE available AND entity_id<>$1",[defaultId]);
        assert.ok(offers.rows.length>0);
        for (const row of offers.rows) assert.equal((await s.query("SELECT 1 FROM agent_versions WHERE id=$1",[row.version_id])).rows.length,0);
      });
      const result = await app.withTenant(orgId, s => s.query<{id:string; version:string}>(
        `SELECT a.id, v.id AS version FROM agents a JOIN agent_versions v ON v.id=a.published_version_id
         JOIN ai_catalog_publications p ON p.kind='agent' AND p.entity_id=a.id AND p.version_id=v.id
         WHERE a.org_id IS NULL AND v.org_id IS NULL AND a.stable_name=$1`, [DEFAULT_AGENT_STABLE_NAME],
      ));
      assert.equal(result.rows.length, 1);
      const {id, version} = result.rows[0]!;
      presetId = id;
      if (versions.size === 0) await assertSharedSkillFiles(app, owner, orgId);
      versions.add(version);
      assert.equal(await workflow.runnableAgentVersion(orgId, userId, id, ""), version);
      assert.equal((await workflow.agentVersionModel(orgId, version))?.modelProvider, "deep-agent");
    }
    assert.equal(versions.size, 1);
    await owner.withoutTenant(s => s.query("INSERT INTO auth_bootstrap_state(singleton) VALUES(true) ON CONFLICT DO NOTHING"));
    const probe = new pg.Client(migrationConfig());
    await probe.connect();
    try {
      await probe.query("SET ROLE app_rw");
      const result = await probeBootstrapCompatibility(probe, {sourceSha:"a".repeat(40),phase:"prebuild",
        email:"preset@local.test", password, displayName:"Preset test", orgName:"First organization"});
      assert.equal(result.ready, true, JSON.stringify(result.blockers));
      assert.equal(result.stateClass, "matching-existing");
      assert.equal(result.readOnlyTransaction, true);
    } finally {
      try { await probe.query("RESET ROLE"); } finally { await probe.end(); }
    }

    await app.withTenant(toOrgId("org-platform"), async sql => {
      const definitions = [
        { kind: "agent" as const, input: { name: "Catalog probe", description: "Probe", instructions: "Assist with work", modelId: null } },
        { kind: "skill" as const, input: { name: "Catalog probe", stableName: "probe-test", description: "Probe", content: "# Probe" } },
      ];
      for (const definition of definitions) {
        const { kind } = definition;
        const scope = "org-platform";
        const { id } = await storage.catalogWrite(sql, scope, userId, definition);
        const entry = async () => (await storage.catalogEntries(sql, scope, kind, 1, 0, id))[0]!;
        await storage.catalogMarkManaged(sql, kind, id);
        assert.equal((await entry()).orgId, null);
        await storage.catalogWrite(sql, scope, userId, definition, id);
        const release = await storage.catalogPublish(sql, scope, userId, kind, id);
        await storage.catalogMarkPublished(sql, kind, id, release.versionId, userId);
        const row = await entry();
        assert.equal(row.published, true);
        assert.equal((await storage.catalogDefinition(sql, scope, row)).input.name, "Catalog probe");
        await storage.catalogDisable(sql, scope, kind, id);
        assert.equal((await entry()).enabled, false);
      }
    });
    await verifyWorkflowSkillCoordinates(owner, app);
    await verifyCatalogConsumerReads(app,presetId!);
    await verifyCatalogAuthoring(app,{userId,orgId:orgs[0]!},{userId,orgId:orgs[1]!});
    await assertNativeAgentPins(app);
  } finally {
    await owner.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
