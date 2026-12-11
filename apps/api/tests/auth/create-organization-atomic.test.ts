import { agentDefaults } from "@repo/contracts";
import { createOrganization, type CreateOrganizationInput } from "../../src/application/auth/create-organization";
import type { CredentialRepository } from "../../src/application/auth/ports";
// @global-scope-fixture table:credentials: only org-create-5494-* users; removed in afterAll.
import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgOrganizationCreationRepository, organizationCreationId } from "../../src/infrastructure/auth/pg-organization-creation-repository";
import type { DatabasePort } from "../../src/application/ports/database.port";
import { asOwner, migrateOnce, ensureDatabase } from "../support/db";
const userId = `org-create-5494-${randomUUID()}`;
const orgs: string[] = [];
let db: PgDatabase;
beforeAll(async () => {
  ensureDatabase(); await migrateOnce(); db = new PgDatabase(appConfig());
  await asOwner(c => c.query("INSERT INTO credentials (user_id,email,display_name,password_hash,email_verified_at) VALUES ($1,$2,'Creator',$3,now())", [userId, `${userId}@org-create.test`, "$2b$12$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZabcde"]));
});
afterAll(async () => {
  await asOwner(async c => {
    await c.query("DELETE FROM organizations WHERE id=ANY($1::text[])", [orgs]);
    await c.query("DELETE FROM credentials WHERE user_id=$1", [userId]);
  });
  await db?.close();
});
function create(repo: PgOrganizationCreationRepository, value: CreateOrganizationInput) {
  return createOrganization({ repo, credentials: { findByUserId: async () => ({ emailVerifiedAt: new Date() }) } as unknown as CredentialRepository }, value);
}
function input() {
  const value = { userId, orgName: "Atomic organization", requestId: randomUUID() };
  orgs.push(organizationCreationId(value.userId, value.requestId)); return value;
}
describe("real PostgreSQL organization creation", () => {
  it("concurrent retries create one organization, one owner and zero tenant agent copies; no account or tenant data copied", async () => {
    const value = input(); const repo = new PgOrganizationCreationRepository(db);
    const results = await Promise.all(Array.from({ length: 4 }, () => create(repo, value)));
    expect(new Set(results.map(r => r.orgId)).size).toBe(1);
    await asOwner(async c => {
      const org = results[0]!.orgId;
      expect((await c.query("SELECT id FROM organizations WHERE id=$1", [org])).rowCount).toBe(1);
      expect((await c.query("SELECT user_id,org_role,team_id FROM org_memberships WHERE org_id=$1", [org])).rows).toEqual([{ user_id: userId, org_role: "admin", team_id: null }]);
      expect((await c.query("SELECT id FROM agents WHERE org_id=$1", [org])).rowCount).toBe(0);
      const shared = await db.withTenant(organizationCreationId(value.userId, value.requestId), s => s.query(
        `SELECT a.stable_name FROM agents a JOIN agent_versions v ON v.id=a.published_version_id
         JOIN ai_catalog_publications p ON p.kind='agent' AND p.entity_id=a.id AND p.version_id=v.id
         WHERE a.stable_name=ANY($1::text[]) AND a.org_id IS NULL AND v.org_id IS NULL
           AND v.catalog_source='official' AND a.status='enabled'`,
        [[agentDefaults.DEFAULT_AGENT_STABLE_NAME, agentDefaults.DEEP_RESEARCH_AGENT_STABLE_NAME, agentDefaults.IMAGE_GEN_AGENT_STABLE_NAME]],
      ));
      expect(shared.rows).toHaveLength(3);
      expect((await c.query("SELECT user_id FROM credentials WHERE user_id=$1", [userId])).rowCount).toBe(1);
      for (const table of ["projects", "organization_plans", "organization_core_models", "org_token_budget"]) {
        expect((await c.query(`SELECT * FROM ${table} WHERE org_id=$1`, [org])).rowCount).toBe(0);
      }
    });
    const other = input();
    await db.withTenant(organizationCreationId(other.userId, other.requestId), async s => {
      expect((await s.query("SELECT * FROM organization_creation_requests")).rows).toHaveLength(0);
    });
    await expect(create(repo, { ...value, orgName: "different" })).rejects.toThrow();
  });
  it("membership initialization failure rolls back all writes; identical request succeeds on retry", async () => {
    const value = input();
    const failing: DatabasePort = {
      withTenant: (org, fn) => db.withTenant(organizationCreationId(value.userId, value.requestId), s => fn({ query: async (sql, params) => {
        if (sql.includes("INSERT INTO org_memberships")) throw new Error("injected membership failure");
        return s.query(sql, params);
      } })),
      withoutTenant: fn => db.withoutTenant(fn), close: async () => {},
    };
    await expect(new PgOrganizationCreationRepository(failing).create(value)).rejects.toThrow("injected membership failure");
    await asOwner(async c => {
      expect((await c.query("SELECT id FROM organizations WHERE id=$1", [organizationCreationId(value.userId, value.requestId)])).rowCount).toBe(0);
    });
    await expect(create(new PgOrganizationCreationRepository(db), value)).resolves.toMatchObject({ orgName: value.orgName });
  });
});
