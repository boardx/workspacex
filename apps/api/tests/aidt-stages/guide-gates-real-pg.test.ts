import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { StageDraft, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { aidtRoundConfirmation, aidtRoundDigest, aidtRoundPayload } from "@repo/contracts/aidt-workshop/aidt-round-completion";
import { aidtGuideScopeKey } from "@repo/contracts/aidt-workshop/guide";
import { confirmAidtInterviewFinding } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { PgAidtRunContextStore } from "../../src/infrastructure/aidt-run-context/pg-aidt-run-context-store";
import { PgAidtRunContextProvider } from "../../src/infrastructure/aidt-run-context/pg-aidt-run-context-provider";
import { FileSkillStarterPackSource, REPO_SKILL_STARTER_PACK_ROOT } from "../../src/infrastructure/skill/file-skill-starter-pack-source";
import { PgChatMessageCommandRepository } from "../../src/infrastructure/chat/pg-chat-message-command-repository";
import { computeContentHash } from "../../src/domain/artifact/content-hash";
import { AidtRawFilesService } from "../../src/application/aidt-files/service";
import { PgAidtRawFilesRepository } from "../../src/infrastructure/aidt-files/pg-aidt-raw-files-repository";
import { AidtStagesService } from "../../src/application/aidt-stages/service";
import { PgAidtStageRepository } from "../../src/infrastructure/aidt-stages/pg-aidt-stage-repository";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { asApp, ensureDatabase, migrateOnce } from "../support/db";
import { FakeObjectStore } from "../support/artifact-fakes";
import { createBridgePgFixture } from "../aidt-run-context/support/real-pg-fixture";

let db: PgDatabase;
type Fixture = Awaited<ReturnType<typeof createBridgePgFixture>>;
type Draft = SharedStageValue["content"]["draft"];
beforeAll(async () => { ensureDatabase(); await migrateOnce(); db = new PgDatabase(appConfig()); });
afterAll(async () => { await db?.close(); });

async function approve(f: Fixture, stageId: 2 | 6 | 7, id: string, fieldId: string, value: string) {
  const view = await f.stages.guide(f.actor,stageId,id);
  const proposed = await f.stages.guide(f.actor,stageId,id,{operationId:randomUUID(),expectedRevision:view.revision,action:"propose",fieldId,value});
  return f.stages.guide(f.actor,stageId,id,{operationId:randomUUID(),expectedRevision:proposed.revision,action:"confirm",fieldId});
}
const testPlan = { task: "找出入口", questions: "从哪里开始？", observation: "记录第一步" };
async function reviewTestPlan(f: Fixture, id: string) {
  await approve(f, 6, id, "testTask", testPlan.task);
  await approve(f, 6, id, "testQuestions", testPlan.questions);
  return approve(f, 6, id, "testObservation", testPlan.observation);
}
async function round(projectId: string, stageId: number, initial: string) {
  const draft = { fields: { initial }, ideas: [], selectedIdeaId: "" };
  const digest = await aidtRoundDigest(aidtRoundPayload(projectId,stageId,draft,[]));
  return { ...draft, fields: { ...draft.fields, roundCompletion: aidtRoundConfirmation(projectId,stageId,digest,stageId === 4 || stageId === 5) } };
}
async function seedLegacy(f: Fixture, end: number) {
  for (let id = 1; id <= end; id++) {
    await f.seedHistoricalStage(id, { schemaVersion: 1, draft: await round(f.projectId, id, "已在上线前确认的阶段成果") });
  }
}
async function saveDraft(f: Fixture, stageId: number, draft: Draft) {
  const current = (await f.stages.get(f.actor,stageId)).stage;
  const input = { projectId: f.projectId, stageId, operationId: randomUUID(), expectedRevision: current?.revision ?? 0,
    content: { schemaVersion: 1 as const, draft }, sourceStageRevisions: current?.sourceStageRevisions ?? (stageId > 1 ? [{stageId:stageId-1,revision:(await f.stages.get(f.actor,stageId-1)).stage!.revision}] : []) };
  const result = await f.stages.saveWorkshopStage(f.actor,input);
  return { input, result };
}

/** A project owner editing a full projected draft cannot read or destroy another student's evidence. */
async function verifyRestrictedEditor(f: Fixture, stageId: 2 | 6, id: string, participantStatement: string, sourceKey?: string) {
  const student = (await f.stages.get(f.actor,stageId)).stage!;
  const visible = (await f.stages.get(f.owner,stageId)).stage!;
  const draft = visible.content.draft;
  expect(JSON.stringify(student)).toContain(participantStatement);
  expect(JSON.stringify(visible)).not.toContain(participantStatement);
  const request = (draft: Draft) => ({ projectId:f.projectId, expectedRevision:visible.revision, stageId,
    operationId:randomUUID(), sourceStageRevisions:visible.sourceStageRevisions, content:{ ...visible.content,draft } });
  const guide = await f.stages.guide(f.owner,stageId,id);
  await expect(f.stages.guide(f.owner,stageId,id,{operationId:randomUUID(),expectedRevision:guide.revision,action:"propose",
    fieldId:stageId === 2 ? "participant" : "testGoal",value:"与受限材料关联的修改"})).rejects.toMatchObject({reasonCode:"AIDT_STAGE_READONLY"});
  const rowKey = (stageId === 2 ? "interviewRecord:" : "testGroup:")+id;
  const entity = JSON.parse(draft.fields[rowKey]!);
  const badSource = stageId === 2 ? { ...draft.fields,[sourceKey!]:"" }
    : { ...draft.fields,[rowKey]:JSON.stringify({...entity,source:null,surveyResponseId:undefined}) };
  await expect(f.stages.saveWorkshopStage(f.owner,request({...draft,fields:badSource}))).rejects.toMatchObject({reasonCode:"AIDT_STAGE_READONLY"});
  const overwrite = stageId === 2 ? {...draft,discoveryCards:draft.discoveryCards!.map(c=>c.id === id ? {...c,quote:"改写其他成员的原话"} : c)}
    : {...draft,fields:{...draft.fields,[rowKey]:JSON.stringify({...entity,said:"改写其他成员的反馈"})}};
  await expect(f.stages.saveWorkshopStage(f.owner,request(overwrite))).rejects.toMatchObject({reasonCode:"AIDT_STAGE_READONLY"});
  const sibling = randomUUID(), key = (stageId === 2 ? "interviewRecord:" : "testGroup:")+sibling;
  const value = JSON.stringify(stageId === 2 ? {...entity,id:sibling,code:"U02",guideConfirmed:false,consent:null}
    : {...entity,id:sibling,name:"另一组",source:null,surveyResponseId:undefined});
  const cmd = request({...draft,fields:{...draft.fields,[key]:value}});
  const saved = await f.stages.saveWorkshopStage(f.owner,cmd);
  expect(saved.stage.content.draft.fields[key]).toBe(value);
  expect(JSON.stringify(saved)).not.toContain(participantStatement);
  expect(JSON.stringify(await f.stages.saveWorkshopStage(f.owner,cmd))).not.toContain(participantStatement);
  expect(JSON.stringify(await f.stages.get(f.owner,stageId))).not.toContain(participantStatement);
  const checked = (await f.stages.get(f.actor,stageId)).stage!;
  expect(checked.content).toEqual({...student.content,draft:{...student.content.draft,fields:{...student.content.draft.fields,[key]:value}}});
}

it("applies enrollment from the first native confirmation, preserving only the exact pre-rollout outcome", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const draft = await round(f.projectId,1,"上线后新建的选题");
    await expect(saveDraft(f,1,draft)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_PREREQUISITE" });
    await seedLegacy(f,6);
    expect((await f.stages.list(f.actor)).reportUnlocked).toBe(true);
    await expect(saveDraft(f,1,draft)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_PREREQUISITE" });
    const row = (await f.stages.get(f.actor,6)).stage!;
    const sources = (await f.stages.list(f.actor)).items.map(({stageId,revision}) => ({stageId,revision}));
    const report = { markdown: "一份没有逐项确认的新报告", sourceStageRevisions:sources };
    const input = { projectId:f.projectId,stageId:6,expectedRevision:row.revision,operationId:randomUUID(),reportEntityId:"group-report",
      content: {schemaVersion:1 as const,draft:row.content.draft,summaryReport:report},sourceStageRevisions:row.sourceStageRevisions };
    const saved = await f.stages.saveWorkshopStage(f.actor,input);
    await expect(f.stages.saveWorkshopStage(f.actor,{...input,operationId:randomUUID(),expectedRevision:saved.stage.revision,
      content:{...input.content,summaryReport:{...report,confirmedAtRevision:saved.stage.revision+1}}})).rejects.toMatchObject({reasonCode:"AIDT_STAGE_PREREQUISITE"});
    for (const field of ["team","implementation","impact","reflection"]) await approve(f,7,"group-report",field,"学生核对过的记录");
    const final = (await f.stages.get(f.actor,6)).stage!;
    await expect(f.stages.saveWorkshopStage(f.actor,{...input,operationId:randomUUID(),expectedRevision:final.revision,
      content:{...input.content,summaryReport:{...report,confirmedAtRevision:final.revision+1}}})).rejects.toMatchObject({reasonCode:"AIDT_STAGE_INVALID"});
  } finally { await f.cleanup(); }
});

it("revokes the exact interview source in guide state, current card, revision history, save receipt and conflict response", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const first = await f.confirmProblemStage(), id = randomUUID();
    const participantStatement = "受访者原话：雨天我会走东侧通道", context = "原话当时的独有场景";
    const bytes = new TextEncoder().encode(participantStatement), filename = "interview-notes.txt", sha256 = computeContentHash(bytes);
    const uploads = new AidtRawFilesService(new PgAidtRawFilesRepository(db),new FakeObjectStore(),
      {next: prefix => prefix+"_"+randomUUID()}, { raise: async () => undefined }, () => true);
    await asApp(f.orgId,s=>s.query("UPDATE org_memberships SET team_id=$1 WHERE org_id=$2 AND user_id=$3",
      [f.orgId+"-team-energy",f.orgId,f.studentId]));
    const receipt = (await uploads.upload(f.actor,{projectId:f.projectId,agendaSegmentId:null,confidential:false,
      files:[{filename,sizeBytes:bytes.length,sha256}],visibilityScope:"team-only",onDuplicate:"use-existing"},[{filename,bytes}])).runs[0]!;
    const raw = await uploads.content(f.actor,receipt.ingestionRunId,f.projectId);
    const reference = {projectId:f.projectId, runId:receipt.ingestionRunId,artifactId:raw.artifactId,versionId:raw.versionId,name:filename,
      mime:"text/plain",sha256,bytes:bytes.length};
    const sourceKey = "interviewMaterial:"+id+":one";
    const recordKey = "interviewRecord:"+id;
    const interview = {version:1,id,code:"U01",kind:"interview",original:"上次如何通行？",adopted:"上次如何通行？",topicRevision:first.revision,
      topic:"雨天通行",goal:"观察通行方式",guideConfirmed:false,consent:{notes:true,photos:false,audio:false,observedAt:new Date().toISOString()}};
    await f.save(2,{[recordKey]:JSON.stringify(interview),[sourceKey]:JSON.stringify(reference),
      ["interviewTranscript:"+id]:JSON.stringify({sourceKey,checked:true,text:participantStatement,locator:"第一句"})},[{stageId:1,revision:first.revision}]);
    await approve(f,2,id,"participant","到校的学生");
    await approve(f,2,id,"goal","了解上次下雨时使用的通道");
    let row = (await f.stages.get(f.actor,2)).stage!;
    await saveDraft(f,2,{...row.content.draft,fields:{...row.content.draft.fields,
      [recordKey]:JSON.stringify({...JSON.parse(row.content.draft.fields[recordKey]!),guideConfirmed:true})}});
    await approve(f,2,id,"quote",participantStatement);
    await approve(f,2,id,"context",context);
    row = (await f.stages.get(f.actor,2)).stage!;
    const findings = { ...row.content.draft, discoveryCards:row.content.draft.discoveryCards!.map(card=>({...card,headline:"学生在雨天绕道"})) };
    const noDiagram = StageDraft.parse(confirmAidtInterviewFinding(findings,id,f.projectId));
    const captured = await saveDraft(f,2,noDiagram);
    expect(JSON.stringify(captured.result)).toContain(participantStatement);
    await verifyRestrictedEditor(f,2,id,participantStatement,sourceKey);
    const live = await f.stages.guide(f.actor, 2, id);
    const choose = await f.stages.guide(f.actor, 2, id, { action: "requestEnd", expectedRevision: live.revision,
      expectedArtifactRevision: live.artifactRevision, operationId: randomUUID() });
    const review = await f.stages.guide(f.actor, 2, id, { action: "endDirect", expectedRevision: choose.revision,
      expectedArtifactRevision: choose.artifactRevision, operationId: randomUUID() });
    expect(review.round?.phase).toBe("review");
    const restricted = await f.stages.guide(f.owner, 2, id);
    expect(restricted.round).toBeUndefined();
    const assistantContext = await f.stages.guideNativeContext(f.owner, 2, id);
    expect(assistantContext.fields.map(field => field.id)).not.toContain("quote");
    expect(JSON.stringify(assistantContext)).not.toContain(participantStatement);
    expect(JSON.stringify(restricted)).not.toContain(participantStatement);
    await expect(f.stages.guide(f.owner, 2, id, { action: "confirmRound", expectedRevision: restricted.revision,
      expectedArtifactRevision: restricted.artifactRevision, operationId: randomUUID() })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_READONLY" });
    expect((await f.stages.guide(f.actor, 2, id)).confirmed.quote).toBe(participantStatement);
    const { threadId } = await f.stages.entityThread(f.actor,{stageId:2,entityId:id,purpose:"stage"});
    const pin = await f.mountApprovedSkill("aidt-methods","1.4.2","aidt-empathize",threadId);
    const agent = await f.publishAgent([pin.versionId]);
    const provider = new PgAidtRunContextProvider(db,new FileSkillStarterPackSource(REPO_SKILL_STARTER_PACK_ROOT),new PgAidtRunContextStore(db),()=>true);
    const runId = randomUUID(), who = {...f.actor,threadId};
    await new PgChatMessageCommandRepository(db,undefined,provider).accept(f.orgId,{projectId:f.projectId,threadId,actorId:f.studentId,
      clientMessageId:randomUUID(),messageId:randomUUID(),runId,selectedAgentId:agent.agentId,snapshot:agent,text:"请核对我选中的这段摘录",
      aidtContext:{schemaVersion:1,purpose:"stage",projectId:f.projectId,stageId:2,entityId:id,stageRevisions:[{stageId:2,revision:captured.result.stage.revision}]}});
    const snapshot = await asApp(f.orgId, async s => (await s.query<{selector_hash:string;block:string}>(
      "SELECT selector_hash,snapshot_json->>'modelReferenceBlock' AS block FROM aidt_run_context_snapshots WHERE org_id=$1 AND run_id=$2",[f.orgId,runId])).rows[0]!);
    expect(snapshot.block).toContain(participantStatement);
    const revalidate = () => db.withTenant(f.orgId,s=>provider.revalidateAcceptedIn(s,who,{runId,selectorHash:snapshot.selector_hash}));
    await revalidate();
    const dialogue = new AidtStagesService(new PgAidtStageRepository(db), () => true,
      async () => ({ intent: "clarify", answers: [], reply: "请核对摘录：" + participantStatement }));
    const question = { action: "message", operationId: randomUUID(), expectedRevision: review.revision, value: "怎样解释这句：" + participantStatement } as const;
    const spoken = await dialogue.guide(f.actor, 2, id, question);
    expect(spoken.exchanges?.[0]?.student).toBe(question.value);
    expect(await f.stages.guide(f.actor, 2, id, question)).toEqual(spoken);
    expect((await f.stages.guide(f.owner, 2, id)).exchanges).toBeUndefined();
    await f.stages.guide(f.actor,2,id,{action:"propose",operationId:randomUUID(),expectedRevision:spoken.revision,fieldId:"context",value:context+"补记"});
    await saveDraft(f,2,{...captured.result.stage.content.draft,fields:{...captured.result.stage.content.draft.fields,
      [sourceKey]:"",["interviewConfirmed:"+id]:""}});
    await expect(revalidate()).rejects.toThrow("AIDT_CONTEXT_NOT_AVAILABLE");
    const conflict = await f.stages.saveWorkshopStage(f.actor,{...captured.input,operationId:randomUUID()}).catch(error=>error);
    expect(conflict.reasonCode).toBe("AIDT_STAGE_REVISION_CONFLICT");
    const after = [await f.stages.get(f.actor,2),await f.stages.getRevision(f.actor,2,row.revision),await f.stages.history(f.actor,2),
      await f.stages.saveWorkshopStage(f.actor,captured.input),await f.stages.guide(f.actor,2,id),conflict.current];
    for (const result of after) {
      expect(JSON.stringify(result)).not.toContain(participantStatement);
      expect(JSON.stringify(result)).not.toContain(context);
    }
    expect(after[4]).toMatchObject({phase:"collecting",proposal:null,confirmed:{participant:"到校的学生"},currentField:null});
  } finally { await f.cleanup(); }
});

it("binds S6 feedback to the live authorized survey response, including replacement under the original response ID", async () => {
  const f = await createBridgePgFixture(db);
  try {
    await seedLegacy(f,5);
    const id = randomUUID(), survey = randomUUID(), responseId = "A01", participantStatement = "现场反馈专属文本：用户先寻找东侧坡道", goal = "寻找坡道入口";
    const doc = (body: string) => JSON.stringify({ownerId:f.studentId,model:{id:survey,responses:[{id:responseId,analysis:"included",body}]}});
    await asApp(f.orgId,async s=>{
      await s.query("INSERT INTO survey_workspaces(org_id,id,owner_id,document) VALUES($1,$2,$3,$4)",[f.orgId,survey,f.studentId,doc(participantStatement)]);
      await s.query("INSERT INTO project_resource_links(org_id,project_id,kind,resource_id,linked_by) VALUES($1,$2,'survey',$3,$4)",[f.orgId,f.projectId,survey,f.studentId]);
    });
    const group = {schemaVersion:1,id,stage5Revision:1,designId:"design",versionId:"version",name:"测试组",task:goal,participant:"学生",situation:"校门",
      method:"survey",source:{kind:"survey",id:survey},surveyResponseId:responseId,sourceLocation:"A01",material:null,said:participantStatement,did:"",interpretation:participantStatement,
      decision:"pending",decisionReason:""};
    const { name: _name, ...roundSignature } = group;
    const draft = {fields:{["testGroup:"+id]:JSON.stringify(group),["testRound:"+id+":testSourceSignature"]:JSON.stringify(roundSignature),
      ["testRound:"+id+":understandingEvidence"]:participantStatement,reflectionSourceEntity:id,understandingEvidence:participantStatement,["testMaterials:"+id]:JSON.stringify({schemaVersion:1,stage5Revision:1,designId:"design",versionId:"version",goal,
      task:"寻找入口",questions:"你从哪里进入？",observation:"记录路径"})},ideas:[],selectedIdeaId:""};
    await saveDraft(f,6,draft);
    await approve(f,6,id,"testGoal",goal);
    await approve(f,6,id,"feedback",participantStatement);
    await approve(f,6,id,"improvement","基于这条反馈：" + participantStatement);
    const stage = (await f.stages.get(f.actor,6)).stage!;
    expect(stage.content.guideMaterials?.[aidtGuideScopeKey(6,id)]?.feedback).toBe(participantStatement);
    expect(JSON.stringify(await f.stages.guide(f.owner,6,id))).not.toContain(participantStatement);
    expect(JSON.stringify(await f.stages.get(f.owner,6))).not.toContain(participantStatement);
    await verifyRestrictedEditor(f,6,id,participantStatement);
    await asApp(f.orgId,s=>s.query("UPDATE survey_workspaces SET document=$1 WHERE org_id=$2 AND id=$3",[doc("更新后的答卷"),f.orgId,survey]));
    expect(JSON.stringify(await f.stages.getRevision(f.actor,6,stage.revision))).not.toContain(participantStatement);
    expect(JSON.stringify(await f.stages.guide(f.actor,6,id))).not.toContain(participantStatement);
    await approve(f,6,id,"feedback","根据新答卷，先寻找无障碍指示");
    const replaced = (await f.stages.get(f.actor,6)).stage!;
    expect(replaced.content.guideMaterials?.[aidtGuideScopeKey(6,id)]?.feedback).toBe("根据新答卷，先寻找无障碍指示");
    expect(JSON.stringify(replaced)).not.toContain(participantStatement);
    // An empty native evidence field does not make the survey binding public: the guide still contains a protected answer.
    const groupKey = "testGroup:"+id;
    const emptyNative = {...JSON.parse(replaced.content.draft.fields[groupKey]!),sourceLocation:""};
    const native = await saveDraft(f,6,{...replaced.content.draft,fields:{...replaced.content.draft.fields,[groupKey]:JSON.stringify(emptyNative)}});
    const owner = (await f.stages.get(f.owner,6)).stage!;
    expect(owner.content.draft.fields[groupKey]).toBe(native.result.stage.content.draft.fields[groupKey]);
    await expect(f.stages.saveWorkshopStage(f.owner,{...native.input,expectedRevision:owner.revision,operationId:randomUUID(),
      content:{...owner.content,draft:{...owner.content.draft,fields:{...owner.content.draft.fields,
        [groupKey]:JSON.stringify({...emptyNative,source:null,surveyResponseId:undefined})}}}
    })).rejects.toMatchObject({reasonCode:"AIDT_STAGE_READONLY"});
  } finally { await f.cleanup(); }
});

it.each(["virtual","synthetic-file-asr","gap"] as const)("confirms human-authored limitations for %s without treating them as field observations",async basis=>{
  const f = await createBridgePgFixture(db);
  try {
    await seedLegacy(f,5);
    const id = randomUUID(), key = "testGroup:"+id, goal = "测试入口指引是否容易发现";
    const group = {schemaVersion:1,id,stage5Revision:1,designId:"design",versionId:"version",name:"研究组",participant:"学生",situation:"校门",
      method:"interview",source:null,sourceLocation:"",material:null,said:"",did:"",interpretation:"",decision:"pending",decisionReason:"",
      ...(basis === "virtual" ? {researchPath:"virtual"} : basis === "synthetic-file-asr" ? {evidenceOrigin:basis} : {evidenceGap:"尚待真实的现场测试"})};
    await saveDraft(f,6,{fields:{[key]:JSON.stringify(group)},ideas:[],selectedIdeaId:""});
    expect((await approve(f,6,id,"testGoal",goal)).currentField?.id).toBe("testTask");
    const waiting = await reviewTestPlan(f,id);
    expect(waiting.waitingFor).toContain("确认测试材料");
    const plan = {schemaVersion:1,stage5Revision:1,designId:"design",versionId:"version",goal,...testPlan};
    let row = (await f.stages.get(f.actor,6)).stage!;
    await saveDraft(f,6,{...row.content.draft,fields:{...row.content.draft.fields,["testMaterials:"+id]:JSON.stringify(plan)}});
    const found = await f.stages.guide(f.actor,6,id);
    expect(found.currentField?.id).toBe("evidenceGap");
    await expect(f.stages.guide(f.actor,6,id,{operationId:randomUUID(),expectedRevision:found.revision,action:"propose",fieldId:"feedback",value:"假定的现场观察"}))
      .rejects.toMatchObject({reasonCode:"AIDT_STAGE_INVALID"});
    const gap = "还需在放学时观察行人能否找到入口";
    const proposed = await f.stages.guide(f.actor,6,id,{operationId:randomUUID(),expectedRevision:found.revision,action:"propose",fieldId:"evidenceGap",value:gap});
    expect(proposed.confirmed.evidenceGap).toBeUndefined();
    expect((await f.stages.guide(f.owner,6,id)).proposal?.value).toBe(gap);
    await f.stages.guide(f.actor,6,id,{operationId:randomUUID(),expectedRevision:proposed.revision,action:"confirm",fieldId:"evidenceGap"});
    expect((await approve(f,6,id,"improvement","补做放学时段的实地测试")).phase).toBe("ready");
    if (basis === "gap") {
      const ready = await f.stages.guide(f.actor, 6, id);
      const choosing = await f.stages.guide(f.actor, 6, id, { action: "requestEnd", expectedRevision: ready.revision,
        expectedArtifactRevision: ready.artifactRevision, operationId: randomUUID() });
      const resumed = await f.stages.guide(f.actor, 6, id, { action: "resumeRound", expectedRevision: choosing.revision,
        expectedArtifactRevision: choosing.artifactRevision, operationId: randomUUID() });
      expect(resumed.currentField?.id).toBe("understandingChangeStatus");
      expect((await f.stages.guide(f.actor, 6, id)).currentField).toEqual(resumed.currentField);
      expect((await approve(f, 6, id, "understandingChangeStatus", "insufficient")).currentField?.id).toBe("returnStep");
      await approve(f, 6, id, "returnStep", "undecided");
      expect((await approve(f, 6, id, "returnReason", "等待现场测试")).phase).toBe("ready");
    }
    row = (await f.stages.get(f.actor,6)).stage!;
    const saved = JSON.parse(row.content.draft.fields[key]!);
    expect(saved).toMatchObject({evidenceGap:gap,said:"",did:"",understandingChange:"insufficient"});
    expect(row.content.guideMaterials?.[aidtGuideScopeKey(6,id)]?.feedback).toBeUndefined();
    const fields = {...row.content.draft.fields,[key]:JSON.stringify({...saved,reflection:"目前不能判定用户行为",confirmedFromMessageId:"native-confirmation"}),
      version:"纸面原型",questionSnapshot:JSON.stringify({schemaVersion:1,question:goal,beforeTestBelief:"",verificationBasis:"",verificationLimits:"",
        prototypeRef:"纸面原型",sourceStageRevision:1}),reflectionConfirmed:"true",understandingChangeStatus:"insufficient",unresolvedQuestions:gap,
      returnStep:"undecided",returnReason:"等待现场测试"};
    await expect(saveDraft(f,6,{...row.content.draft,fields:{...fields,[key]:JSON.stringify({...JSON.parse(fields[key]!),
      said:"模拟结果被当成真人陈述",understandingChange:"changed"})}})).rejects.toMatchObject({reasonCode:"AIDT_STAGE_PREREQUISITE"});
    await saveDraft(f,6,{...row.content.draft,fields});
    expect((await f.stages.list(f.actor)).reportUnlocked).toBe(true);
    await saveDraft(f,6,{...row.content.draft,fields:{...fields,[key]:JSON.stringify({...saved,researchPath:"offline",evidenceOrigin:undefined,evidenceGap:"",confirmedFromMessageId:undefined})}});
    const switched = await f.stages.guide(f.actor,6,id);
    expect(switched.confirmed).toEqual({testGoal:goal});
    expect(switched.waitingFor).toContain("可访问的现场材料");
    expect((await f.stages.get(f.actor,6)).stage!.content.guideMaterials?.[aidtGuideScopeKey(6,id)]).toEqual({testGoal:goal});
    expect((await f.stages.list(f.actor)).reportUnlocked).toBe(false);
  } finally { await f.cleanup(); }
});

it("records an explicit missing test in chat and asks for the student's actual return decision", async () => {
  const f = await createBridgePgFixture(db);
  try {
    await seedLegacy(f, 5);
    const id = randomUUID(), goal = "观察学生能否找到入口", gap = "还没有开展真实测试";
    const group = { schemaVersion:1, id, stage5Revision:1, designId:"design", versionId:"version", name:"测试组",
      participant:"学生", situation:"校门", method:"interview", source:null, sourceLocation:"", material:null,
      said:"", did:"", interpretation:"", decision:"pending", decisionReason:"" };
    await saveDraft(f,6,{ fields:{["testGroup:"+id]:JSON.stringify(group)}, ideas:[], selectedIdeaId:"" });
    await approve(f,6,id,"testGoal",goal);
    let answers = [{ fieldId:"evidenceGap", value:gap }];
    const service = new AidtStagesService(new PgAidtStageRepository(db), () => true, async (_actor, context) => {
      expect(context.fields.map(field => field.id)).toContain(answers[0]!.fieldId);
      return { intent:"answer", reply:"记录好了。", answers };
    });
    const post = async (value: string) => {
      const state = await service.guide(f.actor,6,id);
      return service.guide(f.actor,6,id,{action:"message", expectedRevision:state.revision, operationId:randomUUID(), value});
    };
    const initial = await post("我们还没找人做测试，现在还没有真实反馈。");
    expect(initial.confirmed).toEqual({ testGoal:goal, evidenceGap:gap });
    expect(initial.currentField?.id).toBe("testTask");
    expect((await reviewTestPlan(f,id)).waitingFor).toContain("确认测试材料");
    const stage = (await f.stages.get(f.actor,6)).stage!;
    expect(JSON.parse(stage.content.draft.fields["testGroup:"+id]!)).toMatchObject({ evidenceGap:gap, said:"", did:"", understandingChange:"insufficient" });
    const sheet = { schemaVersion:1,stage5Revision:1,designId:"design",versionId:"version",goal,...testPlan };
    await saveDraft(f,6,{...stage.content.draft, fields:{...stage.content.draft.fields, ["testMaterials:"+id]:JSON.stringify(sheet)}});
    answers = [{ fieldId:"understandingChangeStatus", value:"changed" }];
    await expect(post("猜想认识已有改变")).rejects.toMatchObject({ reasonCode:"AIDT_STAGE_INVALID" });
    answers = [{ fieldId:"improvement", value:"补做校门通行测试" }, { fieldId:"understandingChangeStatus", value:"insufficient" }];
    expect((await post("目前不能判断，先补做校门通行测试。")).currentField?.id).toBe("returnStep");
    answers = [{ fieldId:"returnStep", value:"5" }, { fieldId:"returnReason", value:"先把原型入口补齐才能测试" }];
    const ready = await post("想回原型那一步，先把入口补齐才能测试。");
    expect(ready).toMatchObject({ phase:"ready", confirmed:{ returnStep:"5", understandingChangeStatus:"insufficient", returnReason:"先把原型入口补齐才能测试" } });
    expect(await f.stages.guide(f.actor,6,id)).toEqual(ready);
    const saved = (await f.stages.get(f.actor,6)).stage!;
    expect(JSON.parse(saved.content.draft.fields["testGroup:"+id]!)).toMatchObject({ decisionReason:"补做校门通行测试", interpretation:"", said:"", did:"" });
    expect(JSON.parse(saved.content.draft.fields["testGroup:"+id]!)).not.toHaveProperty("confirmedFromMessageId");
  } finally { await f.cleanup(); }
});

it("reviews an observation plan and records a student's observed behavior only with a readable checked source", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const first = await f.confirmProblemStage(), id = randomUUID(), recordKey = "interviewRecord:" + id;
    const name = "借书柜台", goal = "观察借书时的停顿", headline = "读者停下来寻找还书口", context = "午间，柜台前有两个人。";
    const record = { version: 1, id, code: "O01", kind: "observation", displayName: name, topicRevision: first.revision,
      topic: "图书馆", goal: "", original: "", adopted: "", guideConfirmed: false, consent: null };
    await f.save(2,{[recordKey]:JSON.stringify(record)},[{stageId:1,revision:first.revision}]);
    const service = new AidtStagesService(new PgAidtStageRepository(db), () => true, async (_, state) => {
      expect(state.observation).toBe(true);
      expect(state.fields.some(field => field.id === "quote")).toBe(false);
      return { intent: "answer", answers: [{ fieldId: state.currentField!.id, value: state.message }], reply: "已记录。" };
    });
    const send = (value: string, expectedRevision: number) => service.guide(f.actor, 2, id,
      { action: "message", operationId: randomUUID(), value, expectedRevision });
    const suggested = await send(goal, 0);
    expect(suggested).toMatchObject({ currentField: {label:"观察计划"}, confirmed: { participant:name, goal } });
    const plan = "1、记录借书时的动作\n2、留意哪些地方出现停顿";
    expect((await send(plan, 1)).proposal?.value).toBe(plan);
    expect((await send("确认观察计划", 2)).waitingFor).toContain("共享授权");
    await expect(approve(f,2,id,"observationFinding",headline)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_INVALID"});
    const bytes = new TextEncoder().encode(headline), filename = "现场笔记.txt", sha256 = computeContentHash(bytes);
    const uploads = new AidtRawFilesService(new PgAidtRawFilesRepository(db),new FakeObjectStore(),
      {next: prefix => prefix+"_"+randomUUID()}, { raise: async () => undefined }, () => true);
    await asApp(f.orgId,s=>s.query("UPDATE org_memberships SET team_id=$1 WHERE org_id=$2 AND user_id=$3",
      [f.orgId+"-team-energy",f.orgId,f.studentId]));
    const receipt = (await uploads.upload(f.actor,{projectId:f.projectId,agendaSegmentId:null,confidential:false,
      files:[{filename,sizeBytes:bytes.length,sha256}],visibilityScope:"team-only",onDuplicate:"use-existing"},[{filename,bytes}])).runs[0]!;
    const raw = await uploads.content(f.actor,receipt.ingestionRunId,f.projectId);
    const reference = {projectId:f.projectId, runId:receipt.ingestionRunId,artifactId:raw.artifactId,versionId:raw.versionId,name:filename,mime:"text/plain",sha256,bytes:bytes.length};
    const sourceKey = "interviewMaterial:"+id+":notes", stage = (await f.stages.get(f.actor,2)).stage!;
    await saveDraft(f, 2, { ...stage.content.draft, fields: { ...stage.content.draft.fields,
      [recordKey]: JSON.stringify({ ...JSON.parse(stage.content.draft.fields[recordKey]!), consent:{notes:true,photos:false,audio:false,observedAt:new Date().toISOString()} }),
      [sourceKey]: JSON.stringify(reference), ["interviewTranscript:"+id]: JSON.stringify({sourceKey,checked:true,text:headline,locator:"第2段"}) } });
    await expect(approve(f,2,id,"quote",headline)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_INVALID"});
    expect((await send(headline,3)).currentField?.id).toBe("context");
    const ready = await send(context,4);
    expect(ready).toMatchObject({ phase:"ready", confirmed:{observationFinding:headline,context} });
    const draft = (await f.stages.get(f.actor,2)).stage!.content.draft;
    expect(draft.discoveryCards?.find(card=>card.id===id)).toMatchObject({headline,context,headlineKind:"student-summary",quote:""});
    const final = StageDraft.parse(confirmAidtInterviewFinding(draft,id,f.projectId));
    await saveDraft(f,2,final);
    expect((await f.stages.get(f.actor,2)).stage!.content.draft.fields["interviewConfirmed:"+id]).toBe("true");
    const hidden = await f.stages.guide(f.owner,2,id);
    expect(hidden.confirmed.observationFinding).toBeUndefined();
    expect(hidden.confirmed.context).toBeUndefined();
    expect(JSON.stringify((await f.stages.get(f.owner,2)).stage)).not.toContain(headline);
  } finally { await f.cleanup(); }
});
