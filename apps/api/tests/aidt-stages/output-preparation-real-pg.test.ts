import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createAidtTestGroup } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import type { SharedStageValue } from "@repo/contracts/aidt-stages";
import { AidtRawFilesService } from "../../src/application/aidt-files/service";
import { computeContentHash } from "../../src/domain/artifact/content-hash";
import { PgAidtRawFilesRepository } from "../../src/infrastructure/aidt-files/pg-aidt-raw-files-repository";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { createBridgePgFixture } from "../aidt-run-context/support/real-pg-fixture";
import { FakeObjectStore } from "../support/artifact-fakes";
import { addChatMessage } from "../support/chat-db";
import { asApp, asOwner, ensureDatabase, migrateOnce } from "../support/db";

let db: PgDatabase;
beforeAll(async () => { ensureDatabase(); await migrateOnce(); db = new PgDatabase(appConfig()); },120000);
afterAll(async () => { await db?.close(); });
const missing = {reasonCode:"AIDT_STAGE_NOT_FOUND"};
type Fixture = Awaited<ReturnType<typeof createBridgePgFixture>>;
const content = (fields: Record<string,string>, discoveryCards?: SharedStageValue["content"]["draft"]["discoveryCards"]) =>
  ({schemaVersion:1 as const,draft:{fields,ideas:[],selectedIdeaId:"", ...(discoveryCards && {discoveryCards})}});
function outline(f: Fixture, id: string) {
  return {version:1,id,code:"U01",topicRevision:f.s1.revision,topic:"图书馆",goal:"了解取书体验",original:"上次如何取书？",
    adopted:"上次如何取书？",guideConfirmed:true,consent:null};
}

it("keeps reviewed outline edits before collection, after consent changes, and apart from the later finding", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const id = randomUUID(), key = "interviewRecord:"+id, record = outline(f,id);
    const first = await f.seedHistoricalStage(2,content({[key]:JSON.stringify(record)}));
    const target = {projectId:f.projectId,stageId:2,entityId:id,sourceRevision:first.revision,templateId:"2-1"};
    const saved = await f.stages.outputEdits(f.actor,target,{expectedRevision:0,fields:{primary:"编辑后的提问"}});
    await expect(f.stages.outputEdits(f.actor,{...target,templateId:"2-2"})).rejects.toMatchObject(missing);
    const second = await f.seedHistoricalStage(2, content({[key]:JSON.stringify({...record,consent:{notes:true,photos:false,audio:false,
      observedAt:"2026-12-02T01:00:00.000Z"}}),["interviewInterpretation:"+id]:"采集后补写的解释"}));
    expect(await f.stages.outputEdits(f.owner,{...target,sourceRevision:second.revision})).toEqual(saved);
    expect(await f.stages.outputEdits(f.owner,target,{expectedRevision:1,fields:{primary:"继续改提问"}})).toMatchObject({revision:2});
    await f.seedHistoricalStage(2,content({[key]:JSON.stringify({...record,adopted:"另一个实际问题？"})}));
    await expect(f.stages.outputEdits(f.owner,target,{expectedRevision:2,fields:{primary:"尝试覆盖新问题"}}))
      .rejects.toMatchObject({reasonCode:"AIDT_STAGE_SOURCE_STALE"});
    await f.seedHistoricalStage(2,content({[key]:JSON.stringify(record),["interviewArchived:"+id]:"true"}));
    await expect(f.stages.outputEdits(f.owner,target)).rejects.toMatchObject(missing);
  } finally { await f.cleanup(); }
});

it("retains the checklist and blank fieldwork sheet across final confirmation, isolates final feedback, and rejects an unlinked prototype", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const id = randomUUID(), designId = randomUUID(), versionId = randomUUID();
    const reference = {designId,versionId,seq:1,summary:"展示",createdAt:"2026-12-01T00:00:00Z",source:"user",designName:"图书馆原型",frameCount:1,generatedFrameCount:1};
    await asApp(f.orgId, async s => {
      await s.query("INSERT INTO design_projects(id,org_id,owner_id,name,template) VALUES($1,$2,$3,'图书馆原型','ui')",[designId,f.orgId,f.ownerId]);
      await s.query("INSERT INTO design_project_prototype_versions(id,org_id,project_id,seq,source) VALUES($1,$2,$3,1,'user')",[versionId,f.orgId,designId]);
      await s.query("INSERT INTO project_resource_links(org_id,project_id,kind,resource_id,linked_by) VALUES($1,$2,'design',$3,$4)",[f.orgId,f.projectId,designId,f.ownerId]);
    });
    const pinned = await f.seedHistoricalStage(5,content({prototypeReference:JSON.stringify(reference)}));
    const question = {schemaVersion:1 as const,question:"能找到哪本书？",beforeTestBelief:"",verificationBasis:"",verificationLimits:"",
      prototypeRef:"图书馆原型",prototypeDesignId:designId,prototypeVersionId:versionId,sourceStageRevision:pinned.revision};
    const group = createAidtTestGroup(question,id)!;
    const checklist = {schemaVersion:1,stage5Revision:pinned.revision,designId,versionId,goal:"取书",task:"寻找书籍",questions:"哪步最慢？",observation:"观察查找时间"};
    const fields = {["testGroup:"+id]:JSON.stringify(group),["testMaterials:"+id]:JSON.stringify(checklist)};
    const first = await f.seedHistoricalStage(6,content(fields));
    const target = {projectId:f.projectId,stageId:6,entityId:id,templateId:"6-1",sourceRevision:first.revision};
    const blank = {...target,templateId:"6-2:blank"};
    const planEdit = await f.stages.outputEdits(f.actor,target,{expectedRevision:0,fields:{questions:"额外的检查项"}});
    const fieldEdit = await f.stages.outputEdits(f.actor,blank,{expectedRevision:0,fields:{positive:"现场填写稿"}});
    await expect(f.stages.outputEdits(f.actor,{...target,templateId:"6-2"})).rejects.toMatchObject(missing);
    const second = await f.seedHistoricalStage(6,content({...fields,["testGroup:"+id]:JSON.stringify({...group,confirmedFromMessageId:"confirmed",
      task:"找书",reflection:"待真人测试",evidenceGap:"尚无参与者"})}));
    expect(await f.stages.outputEdits(f.owner,{...target,sourceRevision:second.revision})).toEqual(planEdit);
    expect(await f.stages.outputEdits(f.owner,{...blank,sourceRevision:second.revision})).toEqual(fieldEdit);
    expect(await f.stages.outputEdits(f.owner,{...target,sourceRevision:second.revision,templateId:"6-2"})).toEqual({revision:0,fields:{}});
    await f.stages.outputEdits(f.owner,blank,{expectedRevision:1,fields:{positive:"保留并继续编辑"}});
    await asApp(f.orgId,s=>s.query("DELETE FROM project_resource_links WHERE project_id=$1 AND resource_id=$2",[f.projectId,designId]));
    await expect(f.stages.outputEdits(f.actor,blank)).rejects.toMatchObject(missing);
  } finally { await f.cleanup(); }
});

it("rechecks selected photo and sent attachment separately from readable interview notes on every finding read and write, without a guide scope", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const id = randomUUID(), messageId = randomUUID(), attachmentId = randomUUID();
    const uploads = new AidtRawFilesService(new PgAidtRawFilesRepository(db),new FakeObjectStore(),{next:prefix=>prefix+"_"+randomUUID()},
      {raise:async()=>undefined},()=>true);
    const upload = async (filename: string, bytes: Uint8Array) => {
      const sha256 = computeContentHash(bytes);
      const receipt = (await uploads.upload(f.actor,{projectId:f.projectId,agendaSegmentId:null,confidential:false,visibilityScope:"org-wide",onDuplicate:"use-existing",
        files:[{filename,sizeBytes:bytes.length,sha256}]},[{filename,bytes}])).runs[0]!;
      const raw = await uploads.content(f.actor,receipt.ingestionRunId,f.projectId);
      return {projectId:f.projectId,runId:receipt.ingestionRunId,artifactId:raw.artifactId,versionId:raw.versionId,name:filename,
        mime:raw.mime.split(";")[0]!,sha256,bytes:bytes.length};
    };
    const photo = await upload("library.png",Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64"));
    const notes = await upload("notes.txt",new TextEncoder().encode("上次我找错了入口。"));
    const image = {attachmentId,threadId:f.threadId,name:"entrance.png"}, noteKey = "interviewMaterial:"+id+":notes";
    await addChatMessage({orgId:f.orgId,id:messageId,threadId:f.threadId,authorId:f.studentId,body:"入口照片"});
    await asApp(f.orgId,s=>s.query(`INSERT INTO chat_message_attachments(id,org_id,thread_id,message_id,storage_ref,filename,mime,bytes)
      VALUES($1,$2,$3,$4,$5,$6,'image/png',33)`,[attachmentId,f.orgId,f.threadId,messageId,"fixture-"+id,image.name]));
    const record={...outline(f,id),consent:{notes:true,photos:true,audio:false,observedAt:"2026-12-02T02:00:00.000Z"}};
    const fields = {["interviewRecord:"+id]:JSON.stringify(record),["interviewConfirmed:"+id]:"true",[noteKey]:JSON.stringify(notes),
      ["interviewMaterial:"+id+":photo"]:JSON.stringify(photo),["discoveryPhoto:"+id]:JSON.stringify(photo),
      ["interviewTranscript:"+id]:JSON.stringify({sourceKey:noteKey,checked:true,text:"上次我找错了入口。",locator:"第1段"})};
    const card = {id,participantCode:"U01",headline:"无法找到入口",headlineKind:"student-summary" as const,context:"上次来馆时",quote:"我找错了入口",
      sourceRef:"第1段",photoRef:"",photoAttachment:image};
    const stage = await f.seedHistoricalStage(2,content(fields,[card]));
    const target = {projectId:f.projectId,stageId:2,entityId:id,templateId:"2-2",sourceRevision:stage.revision};
    await f.stages.outputEdits(f.actor,target,{expectedRevision:0,fields:{scene:"照片中的入口"}});
    const denied = async () => {
      await expect(f.stages.outputEdits(f.actor,target)).rejects.toMatchObject(missing);
      await expect(f.stages.outputEdits(f.actor,target,{expectedRevision:1,fields:{scene:"继续编辑"}})).rejects.toMatchObject(missing);
      expect((await uploads.content(f.actor,notes.runId,f.projectId)).versionId).toBe(notes.versionId);
    };
    await asOwner(s=>s.query("UPDATE acl_bindings SET scope='team-only',owner_team_id=$2 WHERE object_kind='artifact' AND object_id=$1",
      [photo.artifactId,f.orgId+"-team-energy"]));
    await denied();
    await asOwner(s=>s.query("UPDATE acl_bindings SET scope='org-wide',owner_team_id=NULL WHERE object_kind='artifact' AND object_id=$1",[photo.artifactId]));
    expect(await f.stages.outputEdits(f.actor,target)).toMatchObject({revision:1});
    await asApp(f.orgId,s=>s.query("UPDATE chat_message_attachments SET message_id=NULL,cancelled_at=now() WHERE id=$1",[attachmentId]));
    await denied();
    await asApp(f.orgId,s=>s.query("UPDATE chat_message_attachments SET message_id=$2,cancelled_at=NULL WHERE id=$1",[attachmentId,messageId]));
    await f.seedHistoricalStage(2,content({...fields,["interviewRecord:"+id]:JSON.stringify({...record,
      consent:{...record.consent,photos:false}})},[card]));
    await denied();
    await f.seedHistoricalStage(2,content({...fields,["discoveryPhoto:"+id]:""},[{...card,photoAttachment:undefined}]));
    await denied();
  } finally { await f.cleanup(); }
});
