import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, expect, it } from "vitest";
import { StageDraft } from "@repo/contracts/aidt-stages";
import {
  addAidtBrainstormCandidates, aidtBrainstormRoundClassificationDraft, confirmAidtBrainstormClassification,
  confirmAidtBrainstormCompletion, confirmAidtBrainstormSelection, createAidtBrainstorm, readAidtConfirmedBrainstormRounds,
} from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { confirmAidtIdeaFromChat } from "@repo/contracts/aidt-workshop/aidt-idea-chat";
import { confirmAidtIdeaClassification } from "@repo/contracts/aidt-workshop/aidt-idea-classification";
import type { AidtUiStageDraft } from "@repo/contracts/aidt-workshop/types";
import { aidtRoundConfirmation, aidtRoundDigest, aidtRoundPayload } from "@repo/contracts/aidt-workshop/aidt-round-completion";
import { addAidtProblem, updateAidtProblemEntity } from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import { AidtStagesService } from "../../src/application/aidt-stages/service";
import { AidtRawFilesService } from "../../src/application/aidt-files/service";
import { computeContentHash } from "../../src/domain/artifact/content-hash";
import { PgAidtRawFilesRepository } from "../../src/infrastructure/aidt-files/pg-aidt-raw-files-repository";
import { PgAidtStageRepository } from "../../src/infrastructure/aidt-stages/pg-aidt-stage-repository";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { createBridgePgFixture } from "../aidt-run-context/support/real-pg-fixture";
import { FakeObjectStore } from "../support/artifact-fakes";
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

it("keeps a confirmed brainstorm sheet's edits through live draft changes and separates a newly confirmed sheet", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const empty = { fields: {}, ideas: [], selectedIdeaId: "" };
    const hmw = { id: "hmw-reading", text: "如何帮助读者取书？", confirmed: true, archived: false, cardIds: [], personaIds: [], rationale: "缩短查找时间" };
    const definition = await f.seedHistoricalStage(3, {
      schemaVersion: 1, draft: { ...empty, fields: { ["definitionHmw:" + hmw.id]: JSON.stringify(hmw) } },
    });
    const sessionId = "brainstorm-reading";
    const session = createAidtBrainstorm(empty, {
      id: sessionId, title: "取书指引", source: { revision: definition.revision, id: hmw.id, text: hmw.text },
      method: "reverse", count: 3, candidates: [],
    });
    const candidates = addAidtBrainstormCandidates(session, sessionId, [{ messageId: "ideas", items: [
      { title: "入口图", description: "入口陈列书架地图。读者按颜色寻找分区。" },
      { title: "预约卡", description: "柜台摆放预约卡。读者先填写所需书名。" },
      { title: "楼层贴", description: "楼梯转角贴上楼层提示。读者可以停下核对目的地。" },
    ] }]);
    const ids = candidates.ideas.map(idea => idea.id);
    const firstIdea = candidates.ideas[0]!;
    const files = new AidtRawFilesService(new PgAidtRawFilesRepository(db), new FakeObjectStore(),
      { next: prefix => prefix + "_" + randomUUID() }, { raise: async () => undefined }, () => true);
    const name = "library.png";
    const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
    const sha256 = computeContentHash(bytes);
    const uploaded = await files.upload(f.actor, {
      projectId: f.projectId, agendaSegmentId: null, confidential: false, visibilityScope: "org-wide", onDuplicate: "use-existing",
      files: [{ filename: name, sizeBytes: bytes.length, sha256 }],
    }, [{ filename: name, bytes }]);
    const runId = uploaded.runs[0]!.ingestionRunId;
    const raw = await files.content(f.actor, runId, f.projectId);
    const image = JSON.stringify({ projectId: f.projectId, runId, artifactId: raw.artifactId, versionId: raw.versionId,
      name, mime: "image/png", sha256, bytes: bytes.length });
    const illustrated = { ...candidates, fields: { ...candidates.fields, ...Object.fromEntries(ids.map(id => ["ideaFile:" + id, image])) } };
    const confirmRound = (draft: AidtUiStageDraft) => {
      let reviewed = confirmAidtBrainstormSelection(draft, sessionId, [firstIdea.id]);
      for (const idea of draft.ideas) reviewed = confirmAidtIdeaFromChat(reviewed, idea.id, idea.description);
      const classification = confirmAidtIdeaClassification(aidtBrainstormRoundClassificationDraft(reviewed, sessionId, ids));
      reviewed = confirmAidtBrainstormClassification(reviewed, sessionId, ids, classification.fields);
      return confirmAidtBrainstormCompletion(reviewed, sessionId, ids, f.projectId);
    };
    const persist = (draft: AidtUiStageDraft) => f.seedHistoricalStage(4, { schemaVersion: 1, draft: StageDraft.parse(draft) },
      [{ stageId: 3, revision: definition.revision }]);
    const frozen = confirmRound(illustrated);
    const round = (draft: AidtUiStageDraft) => readAidtConfirmedBrainstormRounds(draft, f.projectId, { sessionId })[0];
    expect(round(frozen)).toMatchObject({ legacy: false, ideas: expect.arrayContaining([expect.objectContaining(firstIdea)]) });
    const original = await persist(frozen);
    const target = { projectId: f.projectId, stageId: 4, entityId: sessionId, templateId: "4-1:" + firstIdea.id, sourceRevision: original.revision };
    const saved = await f.stages.outputEdits(f.actor, target, { expectedRevision: 0, fields: { journey: "先在入口确认颜色。" } });

    const changedIdea = { ...firstIdea, title: "取书路线图", description: "地图增加可达路线。读者可按行动需要选路。" };
    const live = { ...frozen, ideas: frozen.ideas.map(idea => idea.id === firstIdea.id ? changedIdea : idea) };
    expect(round(live)).toEqual(round(frozen));
    const liveStage = await persist(live);
    expect(await f.stages.outputEdits(f.owner, { ...target, sourceRevision: liveStage.revision })).toEqual(saved);
    const continued = await f.stages.outputEdits(f.owner, target, { expectedRevision: saved.revision, fields: { journey: "先看颜色，再找书架。" } });

    const reconfirmed = confirmRound(live);
    expect(round(reconfirmed)).toMatchObject({ legacy: false, ideas: expect.arrayContaining([expect.objectContaining(changedIdea)]) });
    const updated = await persist(reconfirmed);
    const newTarget = { ...target, sourceRevision: updated.revision };
    expect(await f.stages.outputEdits(f.actor, newTarget)).toEqual({ revision: 0, fields: {} });
    const newFields = { journey: "选择适合自己的路线。" };
    expect(await f.stages.outputEdits(f.actor, newTarget, { expectedRevision: 0, fields: newFields })).toEqual({ revision: 1, fields: newFields });
    expect(await f.stages.outputEdits(f.actor, target)).toEqual(continued);
    await expect(f.stages.outputEdits(f.owner, target, { expectedRevision: continued.revision, fields: newFields }))
      .rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });
  } finally { await f.cleanup(); }
});
