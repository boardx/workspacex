import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { asOwner, migrateOnce } from "../support/db";
// @ts-expect-error The operator script is standalone ESM for plain Node hosts.
import { repairPlatformOrgCatalog, verifyPlatformOrgCatalog } from "../../scripts/provision-platform-org-catalog.mjs";

const group = "app_platform_org_catalog_ro";
const reader = "isolated_catalog_test_login";
const sql = readFileSync(new URL("../../provisioning/platform-org-catalog.sql", import.meta.url), "utf8");
const previous = sql.replace(/^GRANT EXECUTE ON FUNCTION .*$/m, "");

type Query = (sql: string, args?: unknown[]) => Promise<unknown>;

// Roles are cluster-wide. Even apply:true must stay inside the fixture
// transaction, so map the operator's transaction to a savepoint.
async function fixture(run: (client: { query: Query }, query: Query) => Promise<void>) {
  await asOwner(async (db) => {
    await db.query("BEGIN");
    try {
      await db.query(previous);
      await db.query(`REVOKE EXECUTE ON FUNCTION kernel_is_table_owner_of(regclass) FROM ${group}`);
      await db.query(`CREATE ROLE ${reader} LOGIN IN ROLE ${group}`);
      const client = {
        async query(statement: string, args?: unknown[]) {
          if (statement === "BEGIN" || statement === "BEGIN READ ONLY") return db.query("SAVEPOINT operator");
          if (statement === "COMMIT") return db.query("RELEASE SAVEPOINT operator");
          if (statement === "ROLLBACK") return db.query("ROLLBACK TO SAVEPOINT operator");
          return db.query(statement, args);
        },
      };
      await run(client, (statement, args) => db.query(statement, args));
    } finally {
      await db.query("ROLLBACK");
    }
  });
}

describe("platform organization metadata reader repair", () => {
  beforeAll(migrateOnce);

  it("permits a PG16+ pure owner administration edge only when it cannot confer SET or inheritance", () =>
    fixture(async (client, query) => {
      await query(`DO $$ BEGIN
        IF current_setting('server_version_num')::int >= 160000 THEN
          EXECUTE 'GRANT ${group} TO postgres WITH ADMIN TRUE, INHERIT FALSE, SET FALSE';
        END IF;
      END $$`);
      expect(await repairPlatformOrgCatalog(client, reader, { sql })).toMatchObject({ changed: true, verified: true });
      await query(`GRANT ${group} TO app_rw WITH ADMIN OPTION`);
      await expect(repairPlatformOrgCatalog(client, reader, { sql })).rejects.toThrow("UNSAFE_CATALOG_ROLE");
    }));

  it("rejects role substitution, overprivileged readers and a group shared with any second runtime", () =>
    fixture(async (client, query) => {
      for (const user of ["app_rw", "postgres", group, 'quoted"name']) {
        await expect(repairPlatformOrgCatalog(client, user, { sql })).rejects.toThrow("INVALID_CATALOG_LOGIN");
      }
      for (const statement of [
        `ALTER ROLE ${group} LOGIN`, `ALTER ROLE ${reader} BYPASSRLS`, `ALTER ROLE ${reader} NOLOGIN`,
        `GRANT SELECT ON credentials TO ${group}`, `GRANT SELECT(org_id) ON org_memberships TO ${reader}`,
        `GRANT UPDATE(name) ON organizations TO ${group}`, `GRANT SELECT(id) ON organizations TO ${group} WITH GRANT OPTION`,
        `GRANT app_rw TO ${reader}`, `GRANT ${group} TO app_rw`, `GRANT ${reader} TO app_rw`,
      ]) {
        await query("SAVEPOINT scenario");
        await query(statement);
        await expect(repairPlatformOrgCatalog(client, reader, { sql, apply: true })).rejects.toThrow("UNSAFE_CATALOG_ROLE");
        await query("ROLLBACK TO SAVEPOINT scenario");
      }
    }));

  it("requires the existing metadata policy and exactly one reviewed grant", () =>
    fixture(async (client, query) => {
      for (const invalid of [previous, sql + "\n" + sql]) {
        await expect(repairPlatformOrgCatalog(client, reader, { sql: invalid })).rejects.toThrow("INVALID_CATALOG_GRANT");
      }
      await query("DROP POLICY platform_org_catalog_metadata ON organizations");
      await expect(repairPlatformOrgCatalog(client, reader, { sql })).rejects.toThrow("UNSAFE_CATALOG_POLICY");
    }));

  it("does not echo driver diagnostics and rolls back after a late failure", () =>
    fixture(async (client, query) => {
      const broken = {
        async query(statement: string, args?: unknown[]) {
          if (statement.startsWith("SET LOCAL ROLE")) throw new Error("private driver diagnostics");
          return client.query(statement, args);
        },
      };
      await expect(repairPlatformOrgCatalog(broken, reader, { sql, apply: true })).rejects.toThrow(/^CATALOG_QUERY_FAILED$/);
      expect(await query(`SELECT has_function_privilege('${reader}', 'kernel_is_table_owner_of(regclass)', 'EXECUTE') AS ok`))
        .toMatchObject({ rows: [{ ok: false }] });
    }));

  it("reproduces the failed select, rolls back by default and applies the single reviewed grant once", () =>
    fixture(async (client, query) => {
      await query(`INSERT INTO organizations (id, name, kind, owner_user_id, seat_quota) VALUES
        ('catalog-8967-org', 'Catalog fixture', 'organization', NULL, 1),
        ('catalog-8967-local', 'Local fixture', 'personal-local', 'catalog-8967-owner', 1)`);
      const denied = async () => {
        await query("SAVEPOINT missing");
        await query(`SET LOCAL ROLE ${reader}`);
        await expect(query("SELECT id, name, kind FROM organizations WHERE kind='organization'")).rejects.toMatchObject({ code: "42501" });
        await query("ROLLBACK TO SAVEPOINT missing");
      };
      await denied();
      expect(await repairPlatformOrgCatalog(client, reader, { sql })).toMatchObject({ applied: false, changed: true, verified: true });
      await denied();
      const options = { apply: true, sql: sql + "\nSELECT 1 / 0;" };
      expect(await repairPlatformOrgCatalog(client, reader, options)).toMatchObject({ applied: true, changed: true, verified: true });
      await query("RESET ROLE");
      expect(await repairPlatformOrgCatalog(client, reader, options)).toMatchObject({ changed: false, verified: true });
      await query("RESET ROLE");
      await query(`SET LOCAL SESSION AUTHORIZATION ${reader}`);
      expect(await verifyPlatformOrgCatalog(client)).toEqual({ verified: true, hasOrganizations: true });
      expect(await query("SELECT id FROM organizations WHERE id LIKE 'catalog-8967-%'"))
        .toMatchObject({ rows: [{ id: "catalog-8967-org" }] });
      for (const statement of [
        "SELECT * FROM credentials", "SELECT * FROM org_memberships", "SELECT * FROM organizations",
        "SELECT * FROM organization_plans", "UPDATE organizations SET name = name WHERE false", "SET ROLE app_rw",
      ]) {
        await query("SAVEPOINT denied");
        await expect(query(statement)).rejects.toMatchObject({ code: "42501" });
        await query("ROLLBACK TO SAVEPOINT denied");
      }
    }));
});
