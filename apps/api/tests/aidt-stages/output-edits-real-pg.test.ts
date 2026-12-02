import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, expect, it } from "vitest";
import { StageDraft } from "@repo/contracts/aidt-stages";
import { aidtRoundConfirmation, aidtRoundDigest, aidtRoundPayload } from "@repo/contracts/aidt-workshop/aidt-round-completion";
import { addAidtProblem, updateAidtProblemEntity } from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import { AidtStagesService } from "../../src/application/aidt-stages/service";
import { PgAidtStageRepository } from "../../src/infrastructure/aidt-stages/pg-aidt-stage-repository";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { createBridgePgFixture } from "../aidt-run-context/support/real-pg-fixture";
import { asApp, asOwner, ensureDatabase, migrateOnce } from "../support/db";

let db: PgDatabase;
beforeAll(async () => { ensureDatabase(); await migrateOnce(); db = new PgDatabase(appConfig()); }, 120000);
afterAll(async () => { await db?.close(); });

it("shares only the saved entity's display edits, preserves underlying evidence, and serializes simultaneous writers across connections", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const id = randomUUID();
    const draft = { fields: { initial: "原始问题", rewrittenTheme: "研究方向", people: "目标人群", scene: "真实场景", whyWorthStudying: "研究理由",
      problemSources: '["guess"]', sourceDetails: "小组假设，待访谈核对", problemReflectionConfirmed: "true" }, ideas: [], selectedIdeaId: "" };
    const digest = await aidtRoundDigest(aidtRoundPayload(f.projectId,1,draft,[]));
    const native = updateAidtProblemEntity(addAidtProblem({fields:{},ideas:[],selectedIdeaId:""},id,"研究方向"),id,
      () => ({...draft, fields:{...draft.fields,roundCompletion:aidtRoundConfirmation(f.projectId,1,digest)}}));
    const stage = await f.seedHistoricalStage(1,{schemaVersion:1,draft:StageDraft.parse(native)});
    const target = { projectId:f.projectId, stageId:1, entityId:id, templateId:"1-1", sourceRevision:stage.revision };
    expect(await f.stages.outputEdits(f.actor,target)).toEqual({revision:0,fields:{}});
    const other = new AidtStagesService(new PgAidtStageRepository(db),()=>true);
    const writes = await Promise.allSettled(["甲", "乙"].map((people, n) => (n ? other : f.stages).outputEdits(n ? f.owner : f.actor,target,
      {expectedRevision:0,fields:{people}})));
    expect(writes.filter(entry=>entry.status==="fulfilled")).toHaveLength(1);
    expect(writes.find(entry=>entry.status==="rejected")).toMatchObject({reason:{reasonCode:"AIDT_STAGE_REVISION_CONFLICT"}});
    const persisted = await other.outputEdits(f.owner,target);
    expect(persisted.revision).toBe(1);
    expect((await f.stages.get(f.actor,1)).stage).toEqual(stage);
    const newer = await f.seedHistoricalStage(1,{...stage.content,draft:StageDraft.parse(addAidtProblem(native,randomUUID(),"另一问题"))});
    expect(await other.outputEdits(f.actor,{...target,sourceRevision:newer.revision})).toEqual(persisted);
    const changed = {...draft,fields:{...draft.fields,people:"重新确认的人群"}};
    const nextDigest = await aidtRoundDigest(aidtRoundPayload(f.projectId,1,changed,[]));
    const nextSource = await f.seedHistoricalStage(1,{...stage.content,draft:StageDraft.parse(updateAidtProblemEntity(native,id,() => ({
      ...changed,fields:{...changed.fields,roundCompletion:aidtRoundConfirmation(f.projectId,1,nextDigest)},
    })))});
    expect(await other.outputEdits(f.actor,{...target,sourceRevision:nextSource.revision})).toEqual({revision:0,fields:{}});
    expect(await other.outputEdits(f.actor,target)).toEqual(persisted);
    await expect(other.outputEdits(f.actor,target,{expectedRevision:1,fields:{people:"旧版写入"}})).rejects.toMatchObject({reasonCode:"AIDT_STAGE_SOURCE_STALE"});
    await expect(other.outputEdits({...f.actor,userId:f.outsiderId},target)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_NOT_FOUND"});
    expect((await asApp(f.otherOrgId,s=>s.query("SELECT 1 FROM aidt_output_edit_revisions WHERE project_id=$1",[f.projectId]))).rowCount).toBe(0);
    await asOwner(s=>s.query("UPDATE projects SET status='archived' WHERE id=$1",[f.projectId]));
    expect(await other.outputEdits(f.actor,target)).toEqual(persisted);
    await expect(other.outputEdits(f.actor,target,{expectedRevision:1,fields:{people:"擅改"}})).rejects.toMatchObject({reasonCode:"AIDT_STAGE_READONLY"});
  } finally { await f.cleanup(); }
});

it("reads a long report overlay without altering published Markdown, then withholds historical edits on withdrawal of source consent", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const id = randomUUID(), key = "interviewRecord:"+id;
    const interview = {version:1,id,code:"U01",topicRevision:f.s1.revision,topic:"主题",participantRole:"读者",goal:"访谈",original:"这次如何？",
      adopted:"这次如何？",guideConfirmed:true,consent:{notes:true,photos:false,audio:false,teaching:false,observedAt:"2026-12-01T00:00:00.000Z"}};
    const content = (record:unknown) => ({schemaVersion:1 as const,draft:{fields:{[key]:JSON.stringify(record)},ideas:[],selectedIdeaId:""}});
    const interviewStage = await f.seedHistoricalStage(2,content(interview));
    const report = {markdown:"原始报告",confirmedAtRevision:1,sourceStageRevisions:[{stageId:2,revision:interviewStage.revision}]};
    const stage = await f.seedHistoricalStage(6,{schemaVersion:1,draft:{fields:{},ideas:[],selectedIdeaId:""},reports:{"group-report":report}});
    const target = {projectId:f.projectId,stageId:6,entityId:"group-report",templateId:"7-1",sourceRevision:stage.revision};
    const fields = {markdown:"访谈材料编辑稿".repeat(1000)};
    await f.stages.outputEdits(f.owner,target,{expectedRevision:0,fields});
    expect(await f.stages.outputEdits(f.actor,target)).toEqual({revision:1,fields});
    expect((await f.stages.get(f.actor,6)).stage?.content.reports?.["group-report"]).toEqual(report);
    await f.seedHistoricalStage(2,content({...interview,consent:null}));
    await expect(f.stages.outputEdits(f.actor,target)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_NOT_FOUND"});
  } finally { await f.cleanup(); }
});
