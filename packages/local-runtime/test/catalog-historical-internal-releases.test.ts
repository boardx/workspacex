import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("recovers confirmed current org-wide releases without widening drafts or team assets", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE ai_catalog_legacy_access(org_id text,kind text,entity_id text,version_id text);
      CREATE TABLE ai_catalog_publications(kind text,entity_id text,version_id text,published_by text,
        published_at timestamptz,publisher_org_id text,audience text,UNIQUE(kind,entity_id,version_id,publisher_org_id));
      CREATE TABLE agents(id text,org_id text,published_version_id text,status text,publish_state text,visibility text);
      CREATE TABLE agent_versions(id text,org_id text,agent_id text,creator_id text,published_at timestamptz);
      CREATE TABLE skills(id text,org_id text,status text);
      CREATE TABLE skill_versions(id text,org_id text,skill_id text,creator_id text,created_at timestamptz,published boolean);
      CREATE TABLE skill_contracts(id text,org_id text,current_version_id text,status text,visibility text,archived boolean);
      CREATE TABLE skill_contract_versions(id text,org_id text,skill_id text,created_by text,created_at timestamptz,state text);
      CREATE TABLE capability_listings(id text,org_id text,kind text,scope text,enabled boolean);
      INSERT INTO agents SELECT id,'a',id||'-v1','enabled',CASE WHEN id='draft' THEN '草稿' ELSE '运行中' END,'全组织可用'
        FROM unnest(ARRAY['published','draft','team','disabled','no-evidence','unproven-version']) id;
      INSERT INTO agent_versions SELECT published_version_id,org_id,id,'author',now() FROM agents;
      INSERT INTO ai_catalog_legacy_access SELECT org_id,'agent',id,NULL FROM agents WHERE id<>'no-evidence';
      INSERT INTO ai_catalog_legacy_access SELECT org_id,'agent',id,published_version_id FROM agents WHERE id<>'unproven-version';
      INSERT INTO capability_listings VALUES ('team','a','agent','team-only',true),('disabled','a','agent','org-wide',false),
        ('skill','a','skill','org-wide',true),('team-skill','a','skill','team-only',true);
      INSERT INTO skills VALUES ('skill','a','enabled'),('team-skill','a','enabled');
      INSERT INTO skill_versions SELECT id||'-v'||n,'a',id,'author',now()+n*interval '1 second',n<3
        FROM skills CROSS JOIN generate_series(1,3) n;
      INSERT INTO ai_catalog_legacy_access SELECT org_id,'skill',id,NULL FROM skills;
      INSERT INTO ai_catalog_legacy_access SELECT org_id,'skill',skill_id,id FROM skill_versions;
      INSERT INTO skill_contracts VALUES ('contract','a','c1','已启用','org-wide',false);
      INSERT INTO skill_contract_versions VALUES ('c1','a','contract','author',now(),'已生效');
      INSERT INTO ai_catalog_legacy_access VALUES ('a','skill-contract','contract',NULL),('a','skill-contract','contract','c1');
    `);
    const migration = readFileSync(new URL("../../../apps/api/migrations/20261212010500_recover_historical_internal_releases.sql", import.meta.url), "utf8");
    await db.exec(migration);
    await db.exec(migration);
    const result = await db.query("SELECT entity_id,version_id FROM ai_catalog_publications WHERE publisher_org_id='a' AND audience='internal' ORDER BY entity_id");
    expect(result.rows).toEqual([
      {entity_id:"contract",version_id:"c1"},
      {entity_id:"published",version_id:"published-v1"},
      {entity_id:"skill",version_id:"skill-v2"},
    ]);
    expect((await db.query("SELECT count(*)::int n FROM ai_catalog_publications")).rows).toEqual([{n:3}]);
  } finally {
    await db.close();
  }
});
