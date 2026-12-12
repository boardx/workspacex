import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("keeps only previously accepted tenant run snapshots readable after upgrade and disable", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE app_rw;
      CREATE TABLE agent_versions(id text PRIMARY KEY, agent_id text, org_id text, published_at timestamptz);
      CREATE TABLE agents(id text PRIMARY KEY, org_id text, status text, published_version_id text, publish_state text, visibility text);
      CREATE TABLE agent_runs(id text PRIMARY KEY, org_id text, agent_id text, agent_version_id text);
      CREATE TABLE ai_catalog_enablement_receipts(org_id text,kind text,origin_id text,origin_version_id text);
      CREATE TABLE enabled(org_id text,agent_id text,version_id text);
      CREATE FUNCTION catalog_release_enabled(text,text,text) RETURNS boolean LANGUAGE sql STABLE AS
        'SELECT EXISTS(SELECT 1 FROM enabled WHERE org_id=current_setting(''app.current_org'',true) AND agent_id=$2 AND version_id=$3)';
      CREATE FUNCTION ai_catalog_legacy_version_runnable(text,text,text) RETURNS boolean LANGUAGE sql AS 'SELECT false';
      INSERT INTO agents VALUES ('agent',NULL,'enabled','v2','运行中','全组织可用');
      INSERT INTO agent_versions VALUES ('v0','agent',NULL,now()),('v1','agent',NULL,now()),('v2','agent',NULL,now());
      INSERT INTO agent_runs VALUES ('pre-migration','org-a','agent','v0');
      INSERT INTO enabled VALUES ('org-a','agent','v1');
      GRANT SELECT ON ALL TABLES IN SCHEMA public TO app_rw;
      GRANT INSERT,UPDATE ON agent_runs TO app_rw;
      ALTER TABLE agent_versions ENABLE ROW LEVEL SECURITY;
      CREATE POLICY current_version ON agent_versions FOR SELECT USING(catalog_release_enabled('agent',agent_id,id));
      ALTER TABLE agent_runs ENABLE ROW LEVEL SECURITY;
      CREATE POLICY current_org ON agent_runs USING(org_id=current_setting('app.current_org',true));
    `);
    const migration = readFileSync(new URL("../../../apps/api/migrations/20261212011000_agent_run_version_snapshot_read.sql", import.meta.url), "utf8");
    await db.exec(migration);
    await db.exec("SET ROLE app_rw; SET app.current_org='org-a'");
    const pins = async () => (await db.query(
      "SELECT v.id FROM agent_runs r JOIN agent_versions v ON v.id=r.agent_version_id AND v.agent_id=r.agent_id ORDER BY v.id",
    )).rows;
    await db.exec("INSERT INTO agent_runs(id,org_id,agent_id,agent_version_id) VALUES('one','org-a','agent','v1')");
    await db.exec("RESET ROLE; UPDATE enabled SET version_id='v2'; SET ROLE app_rw");
    await db.exec("INSERT INTO agent_runs(id,org_id,agent_id,agent_version_id) VALUES('two','org-a','agent','v2')");
    expect(await pins()).toEqual([{id:"v0"},{id:"v1"},{id:"v2"}]);
    await expect(db.exec("INSERT INTO agent_runs VALUES('reuse','org-a','agent','v1',true)")).rejects.toMatchObject({code:"42501"});
    await db.exec("RESET ROLE; DELETE FROM enabled; SET ROLE app_rw");
    expect(await pins()).toEqual([{id:"v0"},{id:"v1"},{id:"v2"}]);
    await expect(db.exec("INSERT INTO agent_runs VALUES('reuse','org-a','agent','v2',true)")).rejects.toMatchObject({code:"42501"});
    await db.exec("SET app.current_org='org-b'; INSERT INTO agent_runs VALUES('forged','org-b','agent','v1',true)");
    await db.exec("UPDATE agent_runs SET catalog_snapshot_readable=true WHERE id='forged'");
    expect(await pins()).toEqual([]);
    await db.exec("RESET ROLE");
    await db.exec(migration);
    await db.exec("SET ROLE app_rw; SET app.current_org='org-b'");
    expect(await pins()).toEqual([]);
  } finally {
    await db.close();
  }
});
