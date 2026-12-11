import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const migration = (name: string) =>
  readFileSync(new URL(`../../../apps/api/migrations/${name}.sql`, import.meta.url), "utf8");

it("preserves cross-tenant namesakes and pinned IDs while only exposing released versions", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`
      CREATE ROLE app_rw;
      CREATE ROLE migration_owner NOBYPASSRLS;
      GRANT CREATE ON SCHEMA public TO migration_owner;
      SET ROLE migration_owner;
      CREATE TABLE organizations(id text PRIMARY KEY, status text NOT NULL DEFAULT 'active');
      INSERT INTO organizations(id) VALUES ('org-platform'), ('a'), ('b');
      CREATE TABLE agent_runs(id text, org_id text, agent_id text, agent_version_id text, skill_version_ids jsonb);
      GRANT SELECT ON agent_runs TO app_rw;
      CREATE TABLE thread_skill_mounts(org_id text,mount_id text,thread_id text,skill_id text,version_id text);
      CREATE TABLE teams(id text PRIMARY KEY);
      CREATE TABLE capability_listings(id text, org_id text, scope text, enabled boolean, kind text);
      CREATE FUNCTION ai_catalog_work_skill_is_verified(text,text,text) RETURNS boolean
        LANGUAGE sql AS 'SELECT false';
    `);
    for (const file of [
      "0014-f22-org-lifecycle", "20260804031000_wave2_skill_starter_import",
      "20260804150000_wave2_agent_starter_import", "20260805140000_i459_skill_declarative_contract_store",
      "20260805200000_i552_skill_review_gates", "20260807030000_i617_create_agent",
      "20261108165000_ai_catalog_publications", "20261108174000_ai_catalog_agent_drafts",
      "20261116161000_ai_catalog_platform_ownership",
    ]) await db.exec(migration(file));
    for (const org of ["org-platform", "a", "b"]) {
      await db.query("SELECT set_config('app.current_org',$1,false)", [org]);
      await db.exec(`
        INSERT INTO agents(id,org_id,stable_name,name,status,creator_id,created_at,updated_at)
          VALUES ('agent-${org}','${org}','same','same','enabled','user',now(),now());
        INSERT INTO agent_versions VALUES ('av-${org}','${org}','agent-${org}','1.0',repeat('0',64),
          'instructions','{}','provider','model','[]','user',now(),now());
        UPDATE agents SET published_version_id='av-${org}',publish_state='运行中',visibility='全组织可用'
          WHERE id='agent-${org}';
        INSERT INTO skills VALUES ('skill-${org}','${org}','same','same','enabled','user',now(),now());
        INSERT INTO skill_contracts(id,org_id,name,duty,source,status,visibility,created_by)
          VALUES ('contract-${org}','${org}','same','duty','自建','待审核','org-wide','user');
        INSERT INTO skill_contract_versions(id,org_id,skill_id,version_number,state,prompt_template,input_schema,output_schema,
          data_scope,reads_raw_transcript,fallback_declaration,model_ref,content_hash,created_by)
          VALUES ('cv-${org}','${org}','contract-${org}',1,'待审核','p','i','o','[]',false,'f','m',repeat('0',64),'user');
        INSERT INTO skill_contract_reviews(id,org_id,skill_id,version_id,submitter_id,reviewer_id,decision,reason,risk_acks)
          VALUES ('review-${org}','${org}','contract-${org}','cv-${org}','user','reviewer','approve','review','[]');
        INSERT INTO skill_versions VALUES ('v-${org}','${org}','skill-${org}','1.0',repeat('0',64),'{}','user',now(),false);
        INSERT INTO skill_version_files VALUES ('${org}','v-${org}','SKILL.md','contents','text/plain',repeat('0',64));
        SELECT wave2_publish_skill_version('${org}','v-${org}');
        INSERT INTO skill_mounts(id,org_id,target_kind,target_id,skill_id,skill_version_id,mount_path,enabled,mounted_by)
          VALUES ('mount-${org}','${org}','repository','${org}','skill-${org}','v-${org}','/skills/demo',true,'u');
      `);
    }
    await db.exec(`
      SET app.current_org = 'a';
      INSERT INTO ai_catalog_enablements(org_id,kind,origin_id,origin_version_id,local_id,local_version_id,enabled_by,idempotency_key)
        VALUES ('a','skill','skill-org-platform','v-org-platform','skill-a','v-a','admin','install');
      INSERT INTO ai_catalog_agent_drafts VALUES ('a','agent-a','version-old','{"name":"pending"}');
      SET app.current_org = 'org-platform';
      INSERT INTO agent_versions VALUES ('av-old','org-platform','agent-org-platform','0.9',repeat('0',64),
        'old instructions','{}','provider','model','[]','user',now(),now());
      INSERT INTO agent_runs VALUES ('old-run','a','agent-org-platform','av-old','[]');
      INSERT INTO ai_catalog_publications(kind,entity_id,version_id,published_by)
        VALUES ('skill','skill-org-platform','v-org-platform','admin'),
               ('agent','agent-org-platform','av-org-platform','admin'),
               ('agent','agent-org-platform','av-old','admin');
    `);
    // Exercise the read-only inventory including the SELECTs psql's gexec would run.
    const inventory = readFileSync(new URL("../../../apps/api/scripts/catalog-ownership-inventory.sql", import.meta.url), "utf8");
    const [queries, end] = inventory.split("\\gexec");
    if (!queries || !end) throw new Error("Inventory must include a gexec section and transaction close");
    await db.exec("RESET ROLE");
    const report = await db.exec(queries);
    const references = report.at(-1)?.rows as { format: string }[];
    expect(references.length).toBeGreaterThan(5);
    for (const row of references) await db.exec(row.format);
    await db.exec(end);
    await db.exec("SET ROLE migration_owner");
    const upgrade = migration("20261211020000_org_free_catalog_definitions");
    await db.exec(upgrade);
    await db.exec(upgrade);
    // Board delegation is tenant-scoped even when the pinned definition is shared.
    await db.exec(`
      ALTER TABLE agents ADD source_locale text DEFAULT 'en', ADD role_label text, ADD avatar jsonb;
      ALTER TABLE agent_versions ADD avatar jsonb;
      ALTER TABLE skills ADD source_locale text DEFAULT 'en';
      ALTER TABLE capability_listings ADD duty text, ADD owner_team_id text;
      CREATE TABLE whiteboard_actor_identities(org_id text,actor_id text,kind text,delegated_by text,
        scopes jsonb,model_snapshot jsonb,skill_snapshot jsonb,enabled boolean);
      INSERT INTO whiteboard_actor_identities VALUES
        ('a','agent-a','ai','alice','[]','{}','{}',true),
        ('b','agent-a','ai','bob','[]','{}','{}',true);
    `);
    await db.exec(migration("20261211021000_org_free_catalog_runtime_projections"));
    const referenceGuard = migration("20261211022000_catalog_tenant_reference_authorization");
    await db.exec(referenceGuard);
    await db.exec(referenceGuard);

    await db.exec("RESET ROLE; SET ROLE app_rw; SET app.current_org = 'org-platform'");
    expect((await db.query("SELECT agent_id,input FROM ai_catalog_agent_drafts")).rows)
      .toEqual([{ agent_id: "agent-a", input: { name: "pending" } }]);
    expect((await db.query("SELECT id FROM agents WHERE org_id IS NULL")).rows).toHaveLength(3);
    expect((await db.query("SELECT id FROM skill_versions WHERE org_id IS NULL AND published")).rows).toHaveLength(3);
    await expect(db.exec("UPDATE skills SET org_id='a' WHERE id='skill-a'")).rejects.toThrow(/catalog_unowned/);
    await db.exec("SET app.current_org = 'a'");
    const boardPin = "SELECT whiteboard_lock_ai_runtime($1,'agent-a',$2)->>'agentVersionId' AS version";
    expect((await db.query(boardPin, ["a","alice"])).rows).toEqual([{ version: "av-a" }]);
    expect((await db.query("SELECT current_setting('app.current_org') AS org")).rows).toEqual([{ org: "a" }]);
    expect((await db.query("SELECT id,state,org_id FROM skill_contract_versions")).rows)
      .toEqual([{ id: "cv-a", state: "待审核", org_id: null }]);
    expect((await db.query("SELECT id,org_id,version_id FROM skill_contract_reviews")).rows)
      .toEqual([{ id: "review-a", org_id: "a", version_id: "cv-a" }]);
    expect((await db.query("SELECT skill_id,skill_version_id FROM skill_mounts")).rows)
      .toEqual([{ skill_id: "skill-a", skill_version_id: "v-a" }]);
    expect((await db.query("SELECT id,published_version_id FROM agents ORDER BY id")).rows)
      .toEqual([{ id: "agent-a", published_version_id: "av-a" }, { id: "agent-org-platform", published_version_id: "av-org-platform" }]);
    expect((await db.query("SELECT id FROM agent_versions ORDER BY id")).rows).toEqual([{ id: "av-a" }, { id: "av-old" }, { id: "av-org-platform" }]);
    expect((await db.query("SELECT version_id FROM skill_version_files ORDER BY version_id")).rows)
      .toEqual([{ version_id: "v-a" }, { version_id: "v-org-platform" }]);
    await expect(db.exec("INSERT INTO skills VALUES ('new',NULL,'new','new','enabled','user',now(),now())"))
      .rejects.toThrow(/row-level security/);
    await db.exec("SET app.current_org = 'a'");
    const mount = (id: string, skill: string, version: string) => db.query(
      `INSERT INTO skill_mounts(id,org_id,target_kind,target_id,skill_id,skill_version_id,mount_path,enabled,mounted_by)
       VALUES($1,'a','repository','a',$2,$3,$4,true,'u')`, [id, skill, version, "/skills/" + id],
    );
    await mount("shared","skill-org-platform","v-org-platform");
    await mount("local","skill-a","v-a");
    await expect(mount("unrelated","skill-b","v-b")).rejects.toThrow(/outside the active organization/);
    await expect(db.exec("UPDATE skill_mounts SET skill_id='skill-b',skill_version_id='v-b' WHERE id='shared'"))
      .rejects.toThrow(/outside the active organization/);
    await expect(db.exec(`INSERT INTO skill_contract_reviews(id,org_id,skill_id,version_id,submitter_id,reviewer_id,decision,reason,risk_acks)
      VALUES('unrelated-review','a','contract-b','cv-b','u','r','approve','review','[]')`))
      .rejects.toThrow(/outside the active organization/);
    const runnable = "SELECT ai_catalog_legacy_version_runnable('skill','skill-a','v-a') AS allowed";
    expect((await db.query(runnable)).rows).toEqual([{ allowed: true }]);
    await db.exec("SET app.current_org = 'org-platform'");
    await db.exec("UPDATE skills SET status='disabled' WHERE id='skill-org-platform'");
    await db.exec("SET app.current_org = 'a'");
    expect((await db.query(runnable)).rows).toEqual([{ allowed: false }]);
    await expect(mount("withdrawn","skill-a","v-a")).rejects.toThrow(/outside the active organization/);
    await db.exec("UPDATE skill_mounts SET enabled=false WHERE id='shared'");
    expect((await db.query("SELECT skill_version_id FROM skill_mounts WHERE id='shared'")).rows)
      .toEqual([{ skill_version_id: "v-org-platform" }]);
    expect((await db.query("SELECT id FROM skill_versions WHERE id='v-a'")).rows).toEqual([{ id: "v-a" }]);
    expect((await db.query("SELECT ai_catalog_legacy_version_runnable('agent','agent-a','av-a') AS allowed")).rows)
      .toEqual([{ allowed: true }]);
    await db.exec("SET app.current_org = 'org-platform'");
    // Publishing even an org-wide declarative skill requires its own version receipt.
    await db.exec("UPDATE skill_contracts SET status='已启用',current_version_id='cv-a' WHERE id='contract-a'");
    await db.exec("SET app.current_org = 'b'");
    expect((await db.query("SELECT id FROM skill_contracts WHERE id='contract-a'")).rows).toEqual([]);
    await db.exec("SET app.current_org = 'org-platform'");
    await db.exec("INSERT INTO ai_catalog_publications(kind,entity_id,version_id,published_by) VALUES ('skill-contract','contract-a','cv-a','admin')");
    await db.exec("SET app.current_org = 'b'");
    expect((await db.query("SELECT id FROM skill_contracts WHERE id='contract-a'")).rows).toEqual([{ id: "contract-a" }]);
    expect((await db.query("SELECT id FROM agent_versions WHERE id='av-old'")).rows).toEqual([]);
    expect((await db.query(boardPin, ["b","bob"])).rows).toEqual([{ version: null }]);
  } finally {
    await db.close();
  }
});
