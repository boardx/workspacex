import { expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { databaseEnv, type LocalConfig } from "../src/config";
import { PgDatabase } from "../../../apps/api/src/infrastructure/db/pg-database";
import { migrationConfig } from "../../../apps/api/src/infrastructure/db/pg-config";
import type { DatabasePort } from "../../../apps/api/src/application/ports/database.port";
import { PgOrganizationCreationRepository, organizationCreationId } from "../../../apps/api/src/infrastructure/auth/pg-organization-creation-repository";
import { PgWorkflowAccess } from "../../../apps/api/src/infrastructure/workflow/pg-workflow-access";
import { DEFAULT_AGENT_STABLE_NAME } from "../../../apps/api/src/application/agent/ensure-default-agent";

export async function verifyFreshPlatformPresets(config: LocalConfig) {
  for (const [name, value] of Object.entries(databaseEnv(config))) vi.stubEnv(name, value);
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
    await owner.withoutTenant(s => s.query(
      "INSERT INTO credentials(user_id,email,display_name,password_hash,email_verified_at) VALUES($1,'preset@local.test','Preset test','$2b$12$test-fixture-already-hashed',now())", [userId],
    ));
    const repo = new PgOrganizationCreationRepository(app);
    const versions = new Set<string>();
    const workflow = new PgWorkflowAccess(app);
    for (const orgName of ["First organization", "Second organization"]) {
      const requestId = randomUUID();
      const orgId = organizationCreationId(userId, requestId);
      await repo.create({ userId, requestId, orgName });
      const result = await app.withTenant(orgId, s => s.query<{id:string; version:string}>(
        `SELECT a.id, v.id AS version FROM agents a JOIN agent_versions v ON v.id=a.published_version_id
         JOIN ai_catalog_publications p ON p.kind='agent' AND p.entity_id=a.id AND p.version_id=v.id
         WHERE a.org_id IS NULL AND v.org_id IS NULL AND a.stable_name=$1`, [DEFAULT_AGENT_STABLE_NAME],
      ));
      expect(result.rows).toHaveLength(1);
      const {id, version} = result.rows[0]!;
      versions.add(version);
      expect(await workflow.runnableAgentVersion(orgId, userId, id, "")).toBe(version);
      expect(await workflow.agentVersionModel(orgId, version)).toMatchObject({modelProvider:"deep-agent"});
    }
    expect(versions.size).toBe(1);
  } finally {
    await owner.close();
    vi.unstubAllEnvs();
  }
}
