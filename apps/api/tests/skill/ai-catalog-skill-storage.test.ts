import { createHash } from "node:crypto";
import { beforeAll, afterAll, it, expect } from "vitest";
import {
  ensureDatabase,
  migrateOnce,
  seedOrg,
  asApp,
  resetOrgs,
} from "../support/db";
import {
  appendCatalogSkillDraft,
  createCatalogSkill,
  publishCatalogSkill,
  readPublishedCatalogSkill,
} from "../../src/infrastructure/skill/ai-catalog-skill-storage";
const PLATFORM = "org-platform";
const ORG = "org-ai-catalog-skill-test";
beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  await seedOrg({ orgId: ORG, projectId: `${ORG}-project` });
}, 120000);
afterAll(async () => {
  await resetOrgs(ORG);
});
it("a member cannot see the draft or a release missing a catalog publication", async () => {
  const draft = await asApp(PLATFORM, s => createCatalogSkill(s, PLATFORM, "actor", {
    name: "Private draft", stableName: "private-draft", description: "Private", content: "# Exact frozen Skill",
  }));
  const memberRead = () => asApp(ORG, s => readPublishedCatalogSkill(s, draft.id, draft.versionId));
  expect(await memberRead()).toBeNull();
  await asApp(PLATFORM, s => publishCatalogSkill(s, PLATFORM, draft.id, draft.versionId));
  expect(await memberRead()).toBeNull();
  const snapshot = await asApp(PLATFORM, s => readPublishedCatalogSkill(s, draft.id, draft.versionId));
  expect(snapshot?.files[0]?.content.toString()).toBe("# Exact frozen Skill");
});

it('legacy contract remains discoverable with typed readonly detail and other tenants cannot read it',async()=>{
 const {catalogEntries,catalogDefinition}=await import('../../src/infrastructure/ai-catalog/catalog-storage');
 const {Detail}=await import('@repo/contracts/ai-catalog-admin');
 await asApp(PLATFORM,s=>s.query(`INSERT INTO skill_contracts(id,org_id,name,duty,source,status,visibility,created_by) VALUES('legacy-catalog-test',NULL,'Legacy contract','Legacy purpose','自建','草稿','org-wide','test-actor')`));
 const rows=await asApp(PLATFORM,s=>catalogEntries(s,PLATFORM,'skill',100,0));
 const legacy=rows.find(r=>r.id==='legacy-catalog-test');expect(legacy?.entityType).toBe('skill-contract');
 await asApp(PLATFORM,s=>s.query(`INSERT INTO skills(id,org_id,stable_name,name,status,creator_id,created_at,updated_at) VALUES('legacy-catalog-test',NULL,'same-id-wave2','Distinct wave2','enabled','test-actor',now(),now())`));
 const selected=await asApp(PLATFORM,s=>catalogEntries(s,PLATFORM,'skill',1,0,'legacy-catalog-test','skill-contract'));expect(selected[0]?.name).toBe('Legacy contract');
 const wave2=await asApp(PLATFORM,s=>catalogEntries(s,PLATFORM,'skill',1,0,'legacy-catalog-test','skill'));expect(wave2[0]?.name).toBe('Distinct wave2');
 await asApp(PLATFORM,s=>s.query(`INSERT INTO skill_contract_versions(id,org_id,skill_id,version_number,state,prompt_template,input_schema,output_schema,data_scope,reads_raw_transcript,fallback_declaration,model_ref,content_hash,created_by) VALUES('legacy-catalog-version',NULL,'legacy-catalog-test',1,'草稿','Actual prompt','{}','{}','[]',false,'Fallback','model-test',$1,'test-actor')`,['a'.repeat(64)]));
 const detail=await asApp(PLATFORM,s=>catalogDefinition(s,PLATFORM,legacy!));
 expect(Detail.parse({entry:legacy,definition:detail}).definition).toMatchObject({kind:'skill-contract',input:{name:'Legacy contract',status:'草稿',declaration:{promptTemplate:'Actual prompt',fallbackDeclaration:'Fallback'}}});
 const other='org-catalog-legacy-other';await seedOrg({orgId:other,projectId:`${other}-p`});
 try{expect(await asApp(other,s=>catalogEntries(s,PLATFORM,'skill',1,0,'legacy-catalog-test','skill-contract'))).toHaveLength(0);}finally{await resetOrgs(other);}
});

it("editing a multifile Skill preserves supporting bytes and full manifest without mutating the original",async()=>{
 const root=Buffer.from('# Imported root');const supporting=Buffer.from([0,255,7,42]);
 const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
 const manifest={description:'Original',tools:['python'],nested:{entry:'scripts/run.py'},permissions:{network:false}};
 const original = await asApp(PLATFORM, async s => {
   const draft = await createCatalogSkill(s,PLATFORM,"author",{name:"Multifile",stableName:"multifile",description:"Original",content:root.toString()});
   await s.query("UPDATE skill_versions SET manifest=$2::jsonb WHERE id=$1",[draft.versionId,JSON.stringify(manifest)]);
   await s.query("INSERT INTO skill_version_files(org_id,version_id,path,content,media_type,digest) VALUES(NULL,$1,'scripts/data.bin',$2,'application/octet-stream',$3)",[draft.versionId,supporting,hash(supporting)]);
   await publishCatalogSkill(s,PLATFORM,draft.id,draft.versionId);
   return draft;
 });
 const revision=await asApp(PLATFORM,s=>appendCatalogSkillDraft(s,PLATFORM,'editor',original.id,{name:'Updated multifile',stableName:'ignored',description:'Updated',content:'# Edited root'}));
 const read=(version:string)=>asApp(PLATFORM,s=>s.query<{manifest:typeof manifest;path:string;content:Buffer;media_type:string;digest:string}>(`SELECT v.manifest,f.path,f.content,f.media_type,f.digest FROM skill_versions v JOIN skill_version_files f ON f.version_id=v.id AND f.org_id IS NOT DISTINCT FROM v.org_id WHERE v.org_id IS NULL AND v.id=$1 ORDER BY f.path`,[version]));
 const next=await read(revision.versionId);expect(next.rows.map(r=>r.path).sort()).toEqual(['SKILL.md','scripts/data.bin']);expect(next.rows.find(r=>r.path==='scripts/data.bin')).toMatchObject({content:supporting,media_type:'application/octet-stream',digest:hash(supporting)});expect(next.rows.find(r=>r.path==='SKILL.md')?.manifest).toMatchObject({...manifest,description:'Updated',catalogName:'Updated multifile'});expect(next.rows.find(r=>r.path==='SKILL.md')?.content.toString()).toBe('# Edited root');
 const previous=await read(original.versionId);expect(previous.rows.find(r=>r.path==='SKILL.md')?.manifest).toEqual(manifest);expect(previous.rows.find(r=>r.path==='SKILL.md')?.content.equals(root)).toBe(true);expect(previous.rows.find(r=>r.path==='scripts/data.bin')?.content.equals(supporting)).toBe(true);
});
