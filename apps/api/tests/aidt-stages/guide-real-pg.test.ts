import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, it, expect } from "vitest";
import { readAidtGuideMaterials } from "@repo/contracts/aidt-workshop/guide";
import { AidtStagesService } from "../../src/application/aidt-stages/service";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgAidtStageRepository } from "../../src/infrastructure/aidt-stages/pg-aidt-stage-repository";
import { addChatMessage, addChatThread } from "../support/chat-db";
import { aidtEntityThreadId } from "../../src/application/aidt-stages/entity-thread";
import { FakeObjectStore } from "../support/artifact-fakes";
import { computeContentHash } from "../../src/domain/artifact/content-hash";
import { AidtRawFilesService } from "../../src/application/aidt-files/service";
import { PgAidtRawFilesRepository } from "../../src/infrastructure/aidt-files/pg-aidt-raw-files-repository";
import { asApp, ensureDatabase, migrateOnce } from "../support/db";
import { createBridgePgFixture } from "../aidt-run-context/support/real-pg-fixture";

let db: PgDatabase;
beforeAll(async () => { ensureDatabase(); await migrateOnce(); db = new PgDatabase(appConfig()); });
afterAll(async () => { await db?.close(); });

it("persists one shared review across independent connections, serialized writers and tenant isolation", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const id = randomUUID();
    await f.save(1, { ["problemEntity:" + id]: JSON.stringify({ id, title: "实际访谈计划", archived: false }) });
    const other = new AidtStagesService(new PgAidtStageRepository(db), () => true);
    const proposal = { action: "propose", fieldId: "people", expectedRevision: 0, operationId: randomUUID(), value: "参加晚班实训的学生" } as const;
    const writes = await Promise.allSettled([
      f.stages.guide(f.actor, 1, id, proposal),
      other.guide(f.owner, 1, id, { ...proposal, operationId: randomUUID(), value: "晚班教师" }),
    ]);
    expect(writes.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(writes.find(result => result.status === "rejected")).toMatchObject({ reason: { reasonCode: "AIDT_STAGE_REVISION_CONFLICT" } });
    const pending = await other.guide(f.owner, 1, id);
    expect(pending).toMatchObject({ revision: 1, phase: "reviewing", confirmed: {} });
    const confirm = { action: "confirm", fieldId: "people", operationId: randomUUID(), expectedRevision: 1 } as const;
    const saved = await other.guide(f.owner, 1, id, confirm);
    expect(await other.guide(f.owner, 1, id, confirm)).toEqual(saved);
    const stage = (await f.stages.get(f.actor, 1)).stage!;
    expect(readAidtGuideMaterials(stage, 1, id)).toEqual({ people: pending.proposal!.value });
    expect(JSON.parse(stage.content.draft.fields["problemDraft:" + id]!).people).toBe(pending.proposal!.value);
    await expect(other.guide({ ...f.actor, projectId: f.privateProjectId }, 1, id)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    const leaked = await asApp(f.otherOrgId, s => s.query("SELECT revision FROM aidt_guide_revisions WHERE project_id=$1", [f.projectId]));
    expect(leaked.rows).toHaveLength(0);
  } finally { await f.cleanup(); }
});

it("reviews library interview questions in chat, preserves the goal, and waits for evidence after approval", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const first = await f.confirmProblemStage(), id = randomUUID(), key = "interviewRecord:" + id;
    const role = "图书管理员", goal = "哪些书多人借";
    const interview = { version: 1, id, code: "U01", topicRevision: first.revision, topic: "图书馆使用体验",
      participantRole: role, goal, original: "", adopted: "", guideConfirmed: false, consent: null };
    await f.save(2, { [key]: JSON.stringify(interview) }, [{ stageId: 1, revision: first.revision }]);
    const post = (value: string, expectedRevision: number) => ({ action: "message" as const, value, expectedRevision, operationId: randomUUID() });
    const service = new AidtStagesService(new PgAidtStageRepository(db), () => true, async (_, context) => {
      if (context.message === role || context.message === goal) {
        return { intent: "answer", answers: [{ fieldId: context.currentField!.id, value: context.message }], reply: "已记下。" };
      }
      if (context.message === "我还不确定，应该怎么问？") {
        return { intent: "clarify", answers: [], reply: "可以请对方讲最近一次经历。" };
      }
      throw new Error("Numbered questions and explicit adoption use the reviewed text directly");
    });
    const send = (text: string, rev: number) => service.guide(f.actor, 2, id, post(text, rev));
    const suggested = await service.guide(f.actor, 2, id);
    expect(suggested.proposal).toBeNull();
    expect(suggested.currentField?.id).toBe("interviewQuestions");
    const questions = "1、图书馆哪些书更多人借？\n2、图书馆设计多大合适？";
    const edited = await send(questions, 0);
    const optimized = edited.proposal!.value;
    expect(optimized.split("\n").map(line => line.match(/^\d+、/u)?.[0] ?? line)).toEqual(["主要问题","1、","2、","3、","扩展问题","1、","2、","3、"]);
    expect(edited).toMatchObject({ confirmed: { participant: role, goal }, proposal: { fieldId: "interviewQuestions", value: optimized } });
    expect(edited.confirmed.interviewQuestions).toBeUndefined();
    const help = await send("我还不确定，应该怎么问？", 1);
    expect(help.proposal).toEqual(edited.proposal);
    expect(help.artifactRevision).toBe(suggested.artifactRevision);
    expect(await f.stages.guide(f.owner, 2, id)).toEqual(help);
    const op = post("确认提纲", 2);
    const adopted = await f.stages.guide(f.actor, 2, id, op);
    expect(adopted).toMatchObject({ currentField: null, proposal: null, confirmed: { interviewQuestions: optimized } });
    expect(adopted.waitingFor).toMatch(/笔记.*上传.*转写/u);
    expect(await f.stages.guide(f.actor, 2, id, op)).toEqual(adopted);
    const saved = (await f.stages.get(f.actor, 2)).stage!.content.draft;
    expect(JSON.parse(saved.fields[key]!)).toMatchObject({ participantRole: role, goal, adopted: optimized, original: questions, guideConfirmed: true, consent: null });
    expect(saved.discoveryCards?.some(card => card.id === id && card.quote)).toBeFalsy();
    const revised = await send("主要问题和扩展问题都要有3条，序号都是从1开始", adopted.revision);
    const grouped = revised.proposal!.value;
    expect(grouped.split("\n").map(line => line.match(/^\d+、/u)?.[0] ?? line)).toEqual(
      ["主要问题", "1、", "2、", "3、", "扩展问题", "1、", "2、", "3、"]);
    expect(grouped).toContain(questions);
    expect(revised.confirmed.interviewQuestions).toBe(optimized);
    await send("确认提纲", revised.revision);
    const reopened = (await f.stages.get(f.actor, 2)).stage!.content.draft;
    expect(JSON.parse(reopened.fields[key]!)).toMatchObject({ original: questions, adopted: grouped, consent: null });

  } finally { await f.cleanup(); }
});

it("starts a fresh interview with the student's question using only the selected topic", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const first = await f.confirmProblemStage(), id = randomUUID(), key = "interviewRecord:" + id;
    const topic = "图书馆使用体验", question = "您最近一次找书遇到了什么困难？";
    await f.save(2, { [key]: JSON.stringify({ version: 1, id, code: "U01", topicRevision: first.revision,
      topic, goal: "", original: "", adopted: "", guideConfirmed: false, consent: null }) }, [{ stageId: 1, revision: first.revision }]);
    const service = new AidtStagesService(new PgAidtStageRepository(db), () => true, async (_, context) => {
      expect(context.currentField?.id).toBe("interviewQuestions");
      expect(context.interviewTopic).toBe(topic);
      return { intent: "answer", answers: [{ fieldId: "interviewQuestions", value: question }], reply: "已收到问题。" };
    });
    expect((await service.guide(f.actor, 2, id)).currentField?.id).toBe("interviewQuestions");
    const send = (value: string, expectedRevision: number) => service.guide(f.actor, 2, id,
      { action: "message", value, expectedRevision, operationId: randomUUID() });
    const proposed = (await send(question, 0)).proposal!.value;
    expect(proposed.split("\n").map(line => line.match(/^\d+、/u)?.[0] ?? line)).toEqual(["主要问题","1、","2、","3、","扩展问题","1、","2、","3、"]);
    expect(proposed).toContain(topic);
    expect((await send("确认提纲", 1)).confirmed.interviewQuestions).toBe(proposed);
    expect(JSON.parse((await service.get(f.actor, 2)).stage!.content.draft.fields[key]!)).toMatchObject({ original: question, adopted: proposed, goal: "", guideConfirmed: true });
  } finally { await f.cleanup(); }
});

it("accepts pasted notes without a proofreading claim only when the uploaded bytes match", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const first = await f.confirmProblemStage(), id = randomUUID(), key = "interviewRecord:" + id;
    const text = "我往往先看一下哪条队最短。", bytes = new TextEncoder().encode(text), sha256 = computeContentHash(bytes);
    const uploads = new AidtRawFilesService(new PgAidtRawFilesRepository(db), new FakeObjectStore(), { next: prefix => prefix+"_"+randomUUID() }, {raise:async()=>undefined}, () => true);
    const name = "U01-访谈记录.txt";
    const receipt = (await uploads.upload(f.actor, {projectId: f.projectId, agendaSegmentId:null, confidential:false, visibilityScope:"org-wide", onDuplicate:"use-existing",
      files:[{filename:name, sizeBytes:bytes.length, sha256}]}, [{filename:name, bytes}])).runs[0]!;
    const raw = await uploads.content(f.actor, receipt.ingestionRunId, f.projectId);
    const record = { version:1, id, code:"U01", topicRevision:first.revision, topic:"排队", goal:"", original:"怎么排队？", adopted:"怎么排队？", guideConfirmed:true,
      consent:{notes:true,audio:false,photos:false,observedAt:new Date().toISOString()} };
    const materialKey = "interviewMaterial:"+id+":note", transcriptKey = "interviewTranscript:"+id;
    const fields = { [key]:JSON.stringify(record), [materialKey]:JSON.stringify({projectId:f.projectId,runId:receipt.ingestionRunId,artifactId:raw.artifactId,
      versionId:raw.versionId,name,mime:"text/plain",sha256,bytes:bytes.length}) };
    const refs = [{stageId:1,revision:first.revision}];
    await f.save(2, fields, refs);
    const save = (value:string) => f.save(2, {...fields,[transcriptKey]:JSON.stringify({sourceKey:materialKey,locator:"粘贴原文开头",text:value,pasted:true,checked:false})},refs);
    await expect(save("不是原文")).rejects.toMatchObject({reasonCode:"AIDT_STAGE_INVALID"});
    await save(text);
    expect(JSON.parse((await f.stages.get(f.owner,2)).stage!.content.draft.fields[transcriptKey]!)).toMatchObject({text,checked:false,pasted:true});
  } finally { await f.cleanup(); }
});

it("reads and pins a native document in place, then hides withdrawn excerpts", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const first = await f.confirmProblemStage(), id = randomUUID(), key = "interviewRecord:" + id;
    const record = { version: 1, id, code: "U01", topicRevision: first.revision, topic: "用餐", goal: "",
      original: "怎么排队？", adopted: "怎么排队？", guideConfirmed: true,
      consent: { notes: true, photos: false, audio: false, observedAt: new Date().toISOString() } };
    const refs = [{ stageId: 1, revision: first.revision }];
    await f.save(2, { [key]: JSON.stringify(record) }, refs);
    const threadId = aidtEntityThreadId(f.actor, 2, id, "stage"), messageId = randomUUID(), clientId = randomUUID(), attachmentId = randomUUID();
    await addChatThread({ orgId: f.orgId, projectId: f.projectId, id: threadId, visibilityScope: "plenary", createdBy: f.studentId });
    await addChatMessage({ orgId: f.orgId, threadId, id: messageId, authorId: f.studentId, body: "访谈材料" });
    await asApp(f.orgId, async s => {
      await s.query("UPDATE chat_messages SET client_message_id=$1 WHERE id=$2", [clientId, messageId]);
      await s.query(`INSERT INTO chat_message_attachments(id,org_id,thread_id,message_id,storage_ref,filename,mime,bytes,extraction_status,extracted_excerpt)
        VALUES($1,$2,$3,$4,$5,'访谈.pdf','application/pdf',30,'extracted','我先看哪条队比较短。')`, [attachmentId, f.orgId, threadId, messageId, "fixture-"+attachmentId]);
    });
    const result = await f.stages.nativeInterviewDocument(f.actor, id, clientId);
    expect(result.text).toBe("我先看哪条队比较短。");
    await expect(f.stages.nativeInterviewDocument(f.actor, randomUUID(), clientId)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    const transcriptKey = "interviewTranscript:" + id;
    const fields = (text: string) => ({ [key]: JSON.stringify(record), [transcriptKey]: JSON.stringify({
      sourceKey: "interviewMaterial:"+id+":chat-"+attachmentId, locator:"文档识别摘录", checked:false, nativeDocument:result.pin, text,
    }) });
    await expect(f.save(2, fields("假的摘录"), refs)).rejects.toMatchObject({ reasonCode:"AIDT_STAGE_INVALID" });
    const pinned = await f.save(2, fields(result.text), refs);
    expect((await f.stages.get(f.owner, 2)).stage?.content.draft.fields[transcriptKey]).toContain(result.text);
    await f.save(2, { [key]: JSON.stringify({ ...record, consent: null }) }, refs);
    await expect(f.stages.nativeInterviewDocument(f.actor, id, clientId)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    expect((await f.stages.getRevision(f.owner, 2, pinned.revision)).stage?.content.draft.fields[transcriptKey]).toBeUndefined();
  } finally { await f.cleanup(); }
});

it("repairs a legacy goal containing a list and binds a renewed outline to the revision the student reviewed", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const first = await f.confirmProblemStage(), id = randomUUID(), key = "interviewRecord:" + id;
    const questions = "1、哪些书常被借走？\n2、最近一次是什么时候？";
    const original = { version: 1, id, code: "U02", topicRevision: first.revision, topic: "图书馆",
      participantRole: "管理员", goal: questions, original: "", adopted: "", guideConfirmed: false, consent: null };
    const refs = [{ stageId: 1, revision: first.revision }];
    await f.save(2, { [key]: JSON.stringify(original) }, refs);
    const service = new AidtStagesService(new PgAidtStageRepository(db), () => true, async () =>
      ({ intent: "correct", answers: [{ fieldId: "goal", value: "了解图书借阅情况" }], reply: "目标已经更正。" }));
    const send = (value: string, expectedRevision: number) => service.guide(f.actor, 2, id,
      { action: "message", operationId: randomUUID(), value, expectedRevision });
    expect(await service.guide(f.actor, 2, id)).toMatchObject({ currentField: { id: "goal" }, confirmed: { participant: "管理员" } });
    const repaired = await send("目标是了解图书借阅情况", 0);
    expect(repaired.proposal?.value).toBe(questions);
    expect(repaired.confirmed.goal).toBe("了解图书借阅情况");
    const saved = (await f.stages.get(f.actor, 2)).stage!;
    const current = JSON.parse(saved.content.draft.fields[key]!);
    await f.save(2, { ...saved.content.draft.fields, [key]: JSON.stringify({ ...current, participantRole: "读者" }) }, refs);
    await expect(send("确认提纲", 1)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_REVISION_CONFLICT" });
    const edited = await send("1、您最近借过哪本书？", 1);
    expect(edited.confirmed.participant).toBe("读者");
    expect((await send("确认这份提纲", 2)).confirmed.interviewQuestions).toContain("1、您最近借过哪本书？");
  } finally { await f.cleanup(); }
});

it("restores a legacy student's latest numbered outline for review and accepts an acknowledgement against the displayed revision", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const source = await f.confirmProblemStage();
    const role = "图书管理员", goal = "了解借阅较多的图书以及图书馆适合的规模";
    const questions = "1、图书馆哪些书更多人借？\n2、图书馆设计多大合适？";
    const ids = [randomUUID(), randomUUID()];
    const refs = [{stageId:1, revision:source.revision}];
    const fields = Object.fromEntries(ids.map((id,i) => ["interviewRecord:"+id, JSON.stringify({ version:1, id, code:"U0"+(i+1),
      topicRevision:source.revision, topic:"校园图书馆", participantRole:role, goal, original:"", adopted:"", guideConfirmed:false, consent:null })]));
    await f.save(2,fields,refs);
    const repo = new PgAidtStageRepository(db);
    const service = new AidtStagesService(repo, () => true); // No model required to restore or accept an exact list.
    const exchanges = [
      { student:"1、以前读过什么书？", assistant:"你们想改哪一题？" },
      { student:questions, assistant:"已更新访谈目标，接下来请在访谈提纲中确认。" },
      { student:"已确认", assistant:"请先在访谈提纲中核对问题。" },
    ];
    for (const [i,id] of ids.entries()) await repo.inProject(f.actor, async tx => {
      await tx.guide!.append(2,id,{ revision:3,sourceKey:JSON.stringify([[1,source.revision]]),proposal:null,
        confirmed:{participant:role,goal},exchanges:i === 0 ? exchanges : [...exchanges,{student:"第二题不要了，我们换一个研究方向。",assistant:"我们再讨论。"}] },
        randomUUID(),"seed-legacy-guide");
    });
    const id = ids[0]!;
    expect((await service.guide(f.actor,2,ids[1])).proposal).toBeNull();
    const read = await service.guide(f.actor,2,id);
    expect(read).toMatchObject({revision:3,phase:"reviewing",proposal:{fieldId:"interviewQuestions",value:questions},confirmed:{participant:role,goal}});
    const rawGuide = await asApp(f.orgId,s=>s.query<{ count:number; pending:unknown }>(
      "SELECT count(*)::int AS count, jsonb_agg(record->'proposal') AS pending FROM aidt_guide_revisions WHERE project_id=$1 AND entity_id=$2",[f.projectId,id]));
    expect(rawGuide.rows[0]).toEqual({count:1,pending:[null]});
    const before = (await service.get(f.actor,2)).stage!;
    expect(JSON.parse(before.content.draft.fields["interviewRecord:"+id]!)).toMatchObject({guideConfirmed:false,consent:null});
    expect(read.artifactRevision).toBe(before.revision);
    await f.save(2,{...fields, note:"另一个组员更新了工作区"},refs);
    const cmd = {action:"message" as const, expectedRevision:3, value:"已确认", operationId:randomUUID(), expectedArtifactRevision:read.artifactRevision};
    await expect(service.guide(f.actor,2,id,cmd)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_REVISION_CONFLICT"});
    const reviewed = await service.guide(f.actor,2,id);
    const next = await service.guide(f.actor,2,id,{...cmd,expectedArtifactRevision:reviewed.artifactRevision});
    expect(next).toMatchObject({revision:4,proposal:null,confirmed:{interviewQuestions:questions}});
    expect(next.exchanges?.at(-1)?.assistant).toMatch(/已保存.*真实访谈[\s\S]*笔记.*上传.*转写/u);
    expect(JSON.parse((await service.get(f.actor,2)).stage!.content.draft.fields["interviewRecord:"+id]!))
      .toMatchObject({original:questions,adopted:questions,guideConfirmed:true,consent:null,goal});
  } finally { await f.cleanup(); }
});

it("resumes the native round from another service without a second transcript or stage publication", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const id = randomUUID();
    await f.save(1, { ["problemEntity:" + id]: JSON.stringify({ id,title:"校门等候",archived:false }) });
    const other = new AidtStagesService(new PgAidtStageRepository(db), () => true);
    const before = await f.stages.guide(f.actor,1,id);
    const turn = { operationId:randomUUID(),expectedRevision:before.revision,expectedArtifactRevision:before.artifactRevision,
      chatMessageId:randomUUID(),runId:randomUUID(),message:"请结束本轮",
      interpreted:{intent:"clarify" as const,answers:[],reply:"请选择。",roundAction:"requestEnd" as const} };
    const chosen = await f.stages.guideNative(f.actor,1,id,turn);
    expect(chosen.round?.phase).toBe("choosing");
    expect(await other.guideNative(f.actor,1,id,turn)).toEqual(chosen);
    const direct = await other.guide(f.owner,1,id,{action:"endDirect",expectedRevision:chosen.revision,expectedArtifactRevision:chosen.artifactRevision,operationId:randomUUID()});
    expect(direct.round?.missing).toContain("people");
    const closed = await other.guide(f.owner,1,id,{action:"confirmRound",expectedRevision:direct.revision,expectedArtifactRevision:direct.artifactRevision,operationId:randomUUID()});
    expect(closed.round?.phase).toBe("closed");
    expect((await f.stages.guide(f.actor,1,id)).round).toEqual(closed.round);
    expect(closed.exchanges).toBeUndefined();
    expect((await f.stages.get(f.actor,1)).stage?.revision).toBe(before.artifactRevision);
    await expect(f.stages.guide(f.actor,2,randomUUID())).rejects.toMatchObject({reasonCode:"AIDT_STAGE_PREREQUISITE"});
  } finally { await f.cleanup(); }
});
