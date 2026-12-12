import { catalogRecordEnablement } from "../../src/infrastructure/ai-catalog/catalog-storage";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { DatabasePort } from "../../src/application/ports/database.port";
import { PLATFORM_ORG_ID, toOrgId } from "../../src/domain/org-id";
import { PgContentSkillInstructions } from "../../src/infrastructure/work-content/pg-content-skill-instructions";
import { PgSkillCatalogVersionResolver } from "../../src/infrastructure/workflow/pg-skill-catalog-version-resolver";

export async function verifyWorkflowSkillCoordinates(owner: DatabasePort, app: DatabasePort) {
  const platform = toOrgId(PLATFORM_ORG_ID);
  const a = toOrgId("workflow-pin-tenant-a");
  const b = toOrgId("workflow-pin-tenant-b");
  const hash = (text: string) => createHash("sha256").update(text).digest("hex");
  const resolver = new PgSkillCatalogVersionResolver(app);
  const instructions = new PgContentSkillInstructions(app);
  await owner.withoutTenant(s => s.query(
    "INSERT INTO organizations(id,name,kind) VALUES ($1,'Workflow pin A','organization'),($2,'Workflow pin B','organization')", [a,b],
  ));
  await owner.withoutTenant(s => s.query(`INSERT INTO ai_catalog_legacy_access(org_id,kind,entity_id,version_id)
    VALUES ($1,'skill','workflow-historical',NULL),($1,'skill','workflow-historical','workflow-historical-1.0.0')`, [a]));
  for (const [entity,scope,coordinate] of [["workflow-public",platform,"S981"],["workflow-historical",a,"S982"]] as const) {
    await app.withTenant(platform, s => s.query(
      "INSERT INTO skills(id,org_id,stable_name,name,status,creator_id,created_at,updated_at) VALUES ($1,NULL,$1,$1,'enabled','fixture',now(),now())", [entity],
    ));
    await app.withTenant(scope, s => s.query(
      `INSERT INTO skill_catalog_entries(org_id,skill_id,stable_id,domain,channel,search_document,updated_by,updated_at)
       VALUES ($1,$2,$3,'workflow','verified','','fixture',now())`, [scope,entity,coordinate],
    ));
    for (const label of ["1.0.0","2.0.0"]) {
      const id = entity + "-" + label;
      const root = "Read [method](references/method.md)";
      const digest = hash(id);
      await app.withTenant(platform, async s => {
        await s.query(`INSERT INTO skill_versions(id,org_id,skill_id,semantic_label,content_digest,manifest,creator_id,created_at,published)
          VALUES($1,NULL,$2,$3,$4,$5::jsonb,'fixture',now(),false)`, [id,entity,label,digest,JSON.stringify({work:{stableId:coordinate}})]);
        for (const [path,text] of [["SKILL.md",root],["references/method.md",id]]) {
          await s.query("INSERT INTO skill_version_files(org_id,version_id,path,content,media_type,digest) VALUES(NULL,$1,$2,$3,'text/markdown',$4)",
            [id,path,Buffer.from(text!),hash(text!)]);
        }
        await s.query("SELECT wave2_publish_skill_version($1,$2)", [platform,id]);
        if (scope === platform) {
          await s.query("INSERT INTO ai_catalog_publications(kind,entity_id,version_id,published_by) VALUES('skill',$1,$2,'fixture')",[entity,id]);
          const status = {stableId:coordinate,subjectVersionDigest:"sha256:"+digest,gates:[{gate:"G5",outcome:"pass"}]};
          await s.query(`INSERT INTO skill_gate_records(org_id,skill_id,skill_version_id,subject_version_digest,status,decided_at,written_by,created_at,updated_at)
            VALUES($1,$2,$3,$4,$5::jsonb,now(),'fixture',now(),now())`,[platform,entity,id,status.subjectVersionDigest,JSON.stringify(status)]);
        }
      });
    }
  }
  assert.equal(await resolver.resolve(b,"S981","2.0.0"),null);
  for(const version of ["workflow-public-1.0.0","workflow-public-2.0.0"]){
    await app.withTenant(b,s=>catalogRecordEnablement(s,b,"skill","workflow-public",version,"workflow-public",version,"fixture",version));
  }
  assert.equal(await resolver.resolve(b,"S981","2.0.0"),"2.0.0");
  assert.match((await instructions.skillInstructions(b,"S981","1.0.0"))!,/workflow-public-1\.0\.0/);
  assert.equal(await resolver.resolve(a,"S982","1.0.0"),"1.0.0");
  assert.equal(await resolver.resolve(a,"S982","2.0.0"),null);
  assert.equal(await instructions.skillInstructions(b,"S982","1.0.0"),null);
  await app.withTenant(a,s => s.query("UPDATE skill_catalog_entries SET channel='deprecated' WHERE org_id=$1 AND stable_id='S982'",[a]));
  assert.equal(await resolver.resolve(a,"S982","1.0.0"),null);
  assert.match((await instructions.skillInstructions(a,"S982","1.0.0"))!,/workflow-historical-1\.0\.0/);
  await app.withTenant(a,s => s.query("UPDATE skill_catalog_entries SET stable_id='S981' WHERE org_id=$1 AND stable_id='S982'",[a]));
  assert.equal(await resolver.resolve(a,"S981","2.0.0"),null);
  assert.equal(await instructions.skillInstructions(a,"S981","2.0.0"),null);
  assert.match((await instructions.skillInstructions(b,"S981","2.0.0"))!,/workflow-public-2\.0\.0/);
}
