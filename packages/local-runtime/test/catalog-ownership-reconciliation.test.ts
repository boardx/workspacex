import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("restores only corroborated historical ownership and preserves ambiguous rows", async () => {
  const db = new PGlite();
  const migration = readFileSync(new URL(
    "../../../apps/api/migrations/20261212010000_restore_catalog_ownership.sql",
    import.meta.url,
  ), "utf8");

  try {
    await db.exec(`
      CREATE TABLE agents (id text,creator_id text,catalog_source text,source text);
      CREATE TABLE agent_versions(id text,agent_id text); CREATE TABLE skills(id text,creator_id text); CREATE TABLE skill_versions(id text,skill_id text);
      CREATE TABLE skill_contracts(id text,created_by text,source text); CREATE TABLE skill_contract_versions(id text,skill_id text);
      CREATE TABLE ai_catalog_enablements(kind text,local_id text);
      CREATE TABLE ai_catalog_publications(kind text,entity_id text);
      CREATE TABLE ai_catalog_legacy_access(kind text,entity_id text,version_id text,org_id text);
      CREATE TABLE ai_catalog_changes(kind text,entity_id text,org_id text,actor_id text,action text);
      CREATE TABLE org_memberships(org_id text,user_id text); CREATE TABLE platform_admins(user_id text);
      CREATE TABLE ai_catalog_managed(kind text,entity_id text);
      INSERT INTO agents SELECT id,'author','org','self' FROM unnest(ARRAY['confirmed','multi-org','unproven','post-flatten','installed','managed','platform-author']) id;
      INSERT INTO ai_catalog_legacy_access SELECT 'agent',id,NULL,'org-a' FROM agents;
      INSERT INTO ai_catalog_legacy_access VALUES ('agent','multi-org',NULL,'org-b');
      INSERT INTO ai_catalog_legacy_access VALUES ('agent','confirmed','confirmed-v1','org-a');
      INSERT INTO agent_versions VALUES ('confirmed-v1','confirmed'),('new-platform-version','post-flatten');
      INSERT INTO ai_catalog_enablements VALUES ('agent','installed');
      INSERT INTO ai_catalog_managed VALUES ('agent','managed');
      UPDATE agents SET creator_id='dual' WHERE id='platform-author';
      INSERT INTO org_memberships VALUES ('org-a','author'),('org-a','dual'),('org-platform','dual');
      INSERT INTO ai_catalog_changes SELECT 'agent',id,'org-a',creator_id,'create' FROM agents WHERE id<>'unproven';
      BEGIN;
    `);

    const start = migration.indexOf("CREATE TEMP TABLE catalog_restored");
    const end = migration.indexOf("DO $$\nDECLARE r record;", start);
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    await db.exec(migration.slice(start, end));
    const { rows } = await db.query("SELECT entity_id FROM catalog_restored ORDER BY entity_id");
    expect(rows).toEqual([{ entity_id: "confirmed" }]);
  } finally {
    await db.close();
  }
});
