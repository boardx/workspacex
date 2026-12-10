import { AIDT_TEST_GROUP_ROUND_PREFIX } from "@repo/contracts/aidt-return-reflection";
import { AIDT_GUIDE_FIELDS, aidtGuideScopeKey, AidtGuideState, type AidtGuideCommand, type AidtGuideStage, readAidtGuideMaterials } from "@repo/contracts/aidt-workshop/guide";
import { AIDT_REPORT_CHAPTERS } from "@repo/contracts/aidt-workshop/report-chapters";
import { guideSources, type GuideHead } from "../../src/application/aidt-stages/guide-progress";
import { aidtRoundConfirmation, aidtRoundDigest, aidtRoundPayload } from "@repo/contracts/aidt-workshop/aidt-round-completion";
import { aidtBrainstormRoundCompletionKey, readAidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { applyAidtGuidedBrainstormAction, confirmAidtBrainstormClassification, confirmAidtBrainstormCompletion, confirmAidtBrainstormSelection } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { confirmAidtIdeaFromChat } from "@repo/contracts/aidt-workshop/aidt-idea-chat";
import type { AidtUiStageDraft } from "@repo/contracts/aidt-workshop/types";
import { AIDT_CANDIDATE_ACTIONS } from "@repo/contracts/aidt-candidate-request";
import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { AIDT_PROTOTYPE_INTAKE_FIELDS, operations, SaveInput, SharedStage, SourceStageRevision, StageContent, StageSummary, type AidtTimer, type SaveStageInput, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { AIDT_PROTOTYPE_DISCUSSION_FIELDS, confirmAidtPrototypeEntityHandoff, pinAidtPrototypeInputs, readAidtPrototypeEntityDraft, updateAidtPrototypeEntityDraft } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { bindAidtPrototypeTextOutput, confirmAidtPrototypeText, editAidtPrototypeText, readAidtPrototypeTextConfirmation } from "@repo/contracts/aidt-workshop/aidt-prototype-text-state";
import { updateAidtPrototypeReference } from "@repo/contracts/aidt-workshop/aidt-prototype-reference";
import { confirmAidtVerificationQuestion } from "@repo/contracts/aidt-workshop/aidt-verification-loop";
import { CreditConsumptionError } from "../../src/application/billing/credit-consumption";
import { guideConfig, guideSuggestion } from "../../src/application/aidt-stages/guide-artifacts";
import { explicitInterviewTurn } from "../../src/application/aidt-stages/guide-interview";
import { guideDialogueInterpreter } from "../../src/application/aidt-stages/guide-dialogue";
import { AidtStagesService } from "../../src/application/aidt-stages/service";
import { aidtEntityThreadId, aidtSavedEntityContext } from "../../src/application/aidt-stages/entity-thread";
import type { AidtPrototypeVersionFacts, AidtStageRepository, StageActor, StageTransaction } from "../../src/application/aidt-stages/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import { guard } from "../../src/application/security/permission-filter";
import { toOrgId } from "../../src/domain/org-id";
const actor:StageActor={orgId:toOrgId("org-a"),userId:"student-a",projectId:"project-a"};
function input(stageId=1,expectedRevision=0):SaveStageInput{return {projectId:actor.projectId,stageId,expectedRevision,operationId:randomUUID(),content:{schemaVersion:1,draft:{fields:{initial:"学生想法"},ideas:[],selectedIdeaId:""}},sourceStageRevisions:[]};}
function fixture(){
  const guides = new Map<string, GuideHead & { projectId: string }>();
  const receipts = new Map<string, string>();
  const timers = new Map<string, AidtTimer>();
  const entityThreads = new Map<string, string>();
  const intakeTurns = new Map<string, { body: string; stageRevision?: number }[]>();
  const designs = new Map<string, { projectId: string; ownerId: string; versions: Map<string, AidtPrototypeVersionFacts> }>();
  const records:Array<{stage:SharedStageValue;requestKey:string;operationId:string;actor:string}>=[];
  const members=new Map([["student-a","owner"],["student-b","collaborator"]]);
  let state={status:"active",orgStatus:"active",aidt:true};let fail=false;let queue=Promise.resolve();
  const repo:AidtStageRepository={async inProject<T>(who:StageActor,fn:(tx:StageTransaction)=>Promise<T>):Promise<T>{
    const before=queue;let release!:()=>void;queue=new Promise<void>(r=>{release=r;});await before;
    try {if(fail)throw new Error("dependency down");const identity={
      findOrgMembership:async()=>({orgRole:who.userId==="admin"?"admin":"consultant",teamId:null}),
      findProjectMembership:async()=>null,
      findNonWorkshopStanding:async()=>({containerKind:"general",memberRole:members.get(who.userId)??null}),
      findBindings:async()=>new Map(),
    } as unknown as IdentityRepository;
    const ref={kind:"project" as const,id:who.projectId};const timerKey=(stageId:number,entityId:string)=>JSON.stringify([who.orgId,who.projectId,stageId,entityId]);const own=()=>records.filter(r=>r.stage.projectId===who.projectId&&who.orgId===actor.orgId);
    return await fn({identity,project:[actor.projectId, "project-b"].includes(who.projectId)&&who.orgId===actor.orgId?state:null,
      guide: {
        heads: async () => guard(ref, [...guides.values()].filter(head => head.projectId === who.projectId)),
        current: async (stageId, entityId) => guard(ref, guides.get(timerKey(stageId, entityId))?.record ?? null),
        receipt: async id => {
          const key = receipts.get(JSON.stringify([who.projectId, who.userId, id]));
          return guard(ref, key ? { requestKey: key } : null);
        },
        append: async (stageId, entityId, record, op, key) => {
          guides.set(timerKey(stageId, entityId), { stageId: stageId as AidtGuideStage, entityId, record, projectId: who.projectId });
          receipts.set(JSON.stringify([who.projectId, who.userId, op]), key);
        },
      },
      timer: async (stageId, entityId) => ({ timer: timers.get(timerKey(stageId, entityId)) ?? null, nowMs: 1000 }),
      saveTimer: async (stageId, entityId, timer) => {
        const key = timerKey(stageId, entityId);
        if (timer) timers.set(key, timer);
        else timers.delete(key);
      },
      ensureEntityThread: async (threadId, title, syncInterviewTitle) => {
        if (syncInterviewTitle || !entityThreads.has(threadId)) entityThreads.set(threadId, title);
        return guard(ref, { threadId });
      },
      intakeTurns: (threadId, _stageId, _entityId, revision) => guard(ref, (intakeTurns.get(threadId) ?? [])
        .filter(turn => revision === undefined || turn.stageRevision === revision)),
      projectResources: async () => guard(ref, [...designs].flatMap(([id, design]) => design.projectId === who.projectId
        ? [{ kind: "design" as const, id, title: id, ownerUserId: design.ownerId, status: null,
          updatedAt: "2026-11-29T09:00:00.000Z", linkedAt: "2026-11-29T09:00:00.000Z" }] : [])),
      linkedPrototypeDesign: async id => {
        const design = designs.get(id);
        return guard(ref, design?.projectId === who.projectId ? { ownerId: design.ownerId } : null);
      },
      prototypeVersion: async (id, versionId) => guard(ref, designs.get(id)?.versions.get(versionId) ?? null),
      current:async stageId=>guard(ref,own().filter(r=>r.stage.stageId===stageId).at(-1)?.stage??null),
      revision:async(stageId,revision)=>guard(ref,own().find(r=>r.stage.stageId===stageId&&r.stage.revision===revision)?.stage??null),
      history:async(stageId,before,limit)=>guard(ref,own().filter(r=>r.stage.stageId===stageId&&(!before||r.stage.revision<before)).map(r=>r.stage).reverse().slice(0,limit)),
      receipt:async operationId=>{const v=own().find(r=>r.actor===who.userId&&r.operationId===operationId);return guard(ref,v?{stage:v.stage,requestKey:v.requestKey}:null);},
      hasImageAttachment:async ref=>ref.attachmentId==="sent-image"&&ref.threadId==="plenary"&&ref.name==="photo.png",
      hasRevision:async(stageId,revision)=>own().some(r=>r.stage.stageId===stageId&&r.stage.revision===revision),
      append:async(value,requestKey)=>{const stage={projectId:who.projectId,stageId:value.stageId,revision:value.expectedRevision+1,content:structuredClone(value.content),sourceStageRevisions:value.sourceStageRevisions,updatedBy:who.userId,updatedAt:new Date().toISOString()};records.push({stage,requestKey,actor:who.userId,operationId:value.operationId});return guard(ref,stage);},
    });}finally{release();}
  }};
  return {service:new AidtStagesService(repo,()=>true),repo,records,guides,members,entityThreads,intakeTurns,designs,setState:(v:Partial<typeof state>)=>{state={...state,...v};},fail:()=>{fail=true;}};
}

async function verifyGuidedPrototype({ service, designs, intakeTurns }: ReturnType<typeof fixture>, source: SharedStageValue, roundId: string, ideaId: string) {
  type AidtPrototypeVersionReference = NonNullable<Parameters<typeof updateAidtPrototypeReference>[1]>;
  const designId = "design-guided";
  const peer = { ...actor, userId: "student-b" };
  const reference: AidtPrototypeVersionReference = { designId, versionId: "version-real", designName: "分拣原型", seq: 1,
    source: "user", summary: "已保存原型", createdAt: "2026-11-29T09:00:00.000Z", frameCount: 2, generatedFrameCount: 1 };
  const versions = new Map([[reference.versionId, reference]]);
  const initial = input(5);
  initial.sourceStageRevisions = [{ stageId: 4, revision: source.revision }];
  initial.content = StageContent.parse({ ...initial.content, draft: updateAidtPrototypeEntityDraft(initial.content.draft, designId,
    draft => pinAidtPrototypeInputs(draft, source, [ideaId], roundId)) });
  await expect(service.save(actor, initial)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
  designs.set(designId, { projectId: "project-b", ownerId: actor.userId, versions });
  await expect(service.save(actor, initial)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
  designs.set(designId, { projectId: actor.projectId, ownerId: actor.userId, versions });
  const guide = (command?: AidtGuideCommand) => service.guide(peer, 5, designId, command);
  const proposal = { action: "propose", fieldId: "purpose", value: "给分拣员对照交接流程", expectedRevision: 0, operationId: randomUUID() } as const;
  expect((await guide()).currentField?.id).toBe("purpose");
  await expect(guide(proposal)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
  let { stage } = await service.save(actor, initial);
  const persist = (draft: AidtUiStageDraft, who = actor) => service.saveWorkshopStage(who, {
    ...initial, operationId: randomUUID(), expectedRevision: stage.revision, content: StageContent.parse({ schemaVersion: 1, draft }),
  });
  const cursor = () => service.intake(peer, { stageId: 5, entityId: designId });
  const values = {
    verificationQuestion: "分拣员能独立完成交接吗？", beforeTestBelief: "工位路线可能不够清楚。",
    verificationBasis: "暂无观察记录。", verificationLimits: "只验证操作理解。", type: "交接界面原型",
    situation: "果品发货前", task: "选择一批果品并标记交接完成",
  } satisfies Record<(typeof AIDT_PROTOTYPE_INTAKE_FIELDS)[number], string>;
  const line = (field: keyof typeof values) => `${AIDT_PROTOTYPE_DISCUSSION_FIELDS[field]}：${values[field]}`;
  const turns = [
    { body: line("task"), stageRevision: stage.revision - 1 },
    { body: line("beforeTestBelief"), stageRevision: stage.revision },
    { body: AIDT_CANDIDATE_ACTIONS.prototype + "\n" + line("verificationQuestion"), stageRevision: stage.revision },
  ];
  intakeTurns.set(aidtEntityThreadId(actor, 5, designId, "stage"), turns);
  expect((await cursor()).nextField?.id).toBe("verificationQuestion");
  turns.push({ body: [line("verificationQuestion"), line("beforeTestBelief")].join("\n"), stageRevision: stage.revision });
  expect((await cursor()).nextField?.id).toBe("beforeTestBelief");
  ({ stage } = await persist(updateAidtPrototypeEntityDraft(stage.content.draft, designId, draft => ({
    ...draft, fields: { ...draft.fields, verificationQuestion: values.verificationQuestion },
  })), peer));
  expect((await cursor()).nextField?.id).toBe("beforeTestBelief");
  for (const id of AIDT_PROTOTYPE_INTAKE_FIELDS.slice(1)) {
    expect((await cursor()).nextField?.id).toBe(id);
    turns.push({ body: line(id), stageRevision: stage.revision });
  }
  expect(await cursor()).toMatchObject({ phase: "reviewing", nextField: null });
  expect((await service.list(actor)).items[5]?.unlocked).toBe(false);
  const lineage = JSON.stringify({ schemaVersion: 1, projectId: actor.projectId, stage4Revision: source.revision, brainstormId: roundId,
    ideas: [{ ideaId, references: [{ stageId: 4, revision: source.revision, entityId: roundId, role: "brainstorm" }], missing: [] }] });
  ({ stage } = await persist(updateAidtPrototypeEntityDraft(stage.content.draft, designId, draft => editAidtPrototypeText(
    { ...draft, fields: { ...draft.fields, ...values, prototypeTextLineage: lineage } }, "分拣员选择果品批次并逐一确认交接。", "text-v1",
  ))));
  ({ stage } = await persist(updateAidtPrototypeEntityDraft(stage.content.draft, designId, draft => confirmAidtVerificationQuestion(
    confirmAidtPrototypeText(draft, actor.projectId, designId, stage.revision)!,
  )!)));
  const withVersion = (selected: AidtPrototypeVersionReference) => updateAidtPrototypeEntityDraft(stage.content.draft, designId, draft =>
    bindAidtPrototypeTextOutput(updateAidtPrototypeReference(draft, selected), actor.projectId, designId, selected.versionId,
      readAidtPrototypeTextConfirmation(draft)!, { boundBy: actor.userId, boundAt: reference.createdAt, kind: "image",
        bindingMethod: "application-image-save", textSha256: "a".repeat(64), lineageSha256: "b".repeat(64) }));
  for (const invalid of [{ ...reference, versionId: "nonexistent" }, { ...reference, generatedFrameCount: 2 }, { ...reference, frameCount: 3 }]) {
    await expect(persist(withVersion(invalid))).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
  }
  await expect(persist(withVersion(reference), peer)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
  ({ stage } = await persist(withVersion(reference)));
  expect((await cursor()).phase).toBe("reviewing");
  const confirmed = confirmAidtPrototypeEntityHandoff(stage.content.draft, designId);
  expect(confirmed).not.toBe(stage.content.draft);
  await expect(persist(confirmed, peer)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
  versions.clear();
  await expect(persist(confirmed)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
  versions.set(reference.versionId, reference);
  ({ stage } = await persist(confirmed));
  expect(await cursor()).toMatchObject({ phase: "confirmed", nextField: null });
  expect((await service.list(actor)).items[5]?.unlocked).toBe(true);
  expect(readAidtPrototypeEntityDraft((await service.getRevision(peer, 5, 1)).stage!.content.draft, designId)?.fields.verificationQuestion).toBeUndefined();
  ({ stage } = await persist(updateAidtPrototypeEntityDraft(stage.content.draft, designId, draft => ({
    ...draft, fields: { ...draft.fields, prototypeDiscussionProposal: JSON.stringify({ task: "对比两项纸面任务" }) },
  })), peer));
  expect(await cursor()).toMatchObject({ phase: "confirmed", revision: stage.revision });
  const pending = await guide(proposal);
  expect(pending).toMatchObject({ phase: "reviewing", proposal: { fieldId: "purpose", value: proposal.value } });
  const confirm = { action: "confirm", fieldId: proposal.fieldId, expectedRevision: pending.revision, operationId: randomUUID() } as const;
  designs.set(designId, { projectId: "project-b", ownerId: actor.userId, versions });
  await expect(guide(confirm)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
  expect((await service.get(peer, 5)).stage?.revision).toBe(stage.revision);
  designs.set(designId, { projectId: actor.projectId, ownerId: actor.userId, versions });
  expect(await guide(confirm)).toMatchObject({ phase: "collecting", confirmed: { purpose: proposal.value } });
  const afterGuide = (await service.get(peer, 5)).stage!;
  expect(readAidtPrototypeEntityDraft(afterGuide.content.draft, designId)?.fields).toMatchObject({
    situation: proposal.value, aidtPrototypeConfirmedHandoff: "", prototypeTextConfirmation: "",
  });
  expect((await service.list(peer)).items[5]?.unlocked).toBe(false);
}
describe("AIDT shared stage transaction behavior (in-memory ports, not PG evidence)",()=>{
  it("interprets unlabelled speech, restores questions and corrections, and replays without calling the provider again", async () => {
    const { repo, service: reader } = fixture();
    await reader.saveWorkshopStage(actor, input());
    const first = "我们看了实训班的同学，他们下夜班时在校门等车。";
    const complete = vi.fn()
      .mockResolvedValueOnce({ text: JSON.stringify({ intent: "answer", answers: [
        { fieldId: "scene", value: "下夜班时在校门等车" }, { fieldId: "people", value: "实训班的同学" },
      ], reply: "等车时遇到了什么困难？" }) })
      .mockResolvedValueOnce({ text: JSON.stringify({ intent: "clarify", answers: [], reply: "可以想想上次在校门等车的经历。哪一步最费时间？" }) })
      .mockResolvedValueOnce({ text: JSON.stringify({ intent: "correct", answers: [{ fieldId: "people", value: "夜班老师" }], reply: "已改成夜班老师。他们等车时遇到了什么？" }) });
    const service = new AidtStagesService(repo, () => true, guideDialogueInterpreter({ complete }, "workshop", "text"));
    const post = (value: string, expectedRevision: number) => ({ action: "message" as const, value, expectedRevision, operationId: randomUUID() });
    const op = post(first, 0);
    const answer = await service.guide(actor, 1, undefined, op);
    expect(answer).toMatchObject({ currentField: { id: "initial" }, revision: 1, artifactRevision: 2,
      confirmed: { people: "实训班的同学", scene: "下夜班时在校门等车" }, exchanges: [{ student: first, assistant: "等车时遇到了什么困难？" }] });
    expect(await reader.guide(actor, 1, undefined, op)).toEqual(answer);
    await expect(reader.guide(actor, 1, undefined, { ...op, value: "不同请求" })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_OPERATION_CONFLICT" });
    const q = await service.guide(actor, 1, undefined, post("能举个例子吗？", 1));
    expect(q.confirmed).toEqual(answer.confirmed);
    expect(q.artifactRevision).toBe(answer.artifactRevision);
    const corrected = await service.guide(actor, 1, undefined, post("说错了，是夜班老师。", 2));
    expect(corrected.confirmed.people).toBe("夜班老师");
    expect(corrected.exchanges).toHaveLength(3);
    expect(await reader.guide(actor, 1)).toEqual(corrected);
    expect(readAidtGuideMaterials((await reader.get(actor, 1)).stage, 1)).toEqual(corrected.confirmed);
    expect((await reader.list(actor)).items[1]?.unlocked).toBe(false);
    expect(JSON.parse(complete.mock.calls[2]![0].user)).toMatchObject({ message: "说错了，是夜班老师。", confirmed: answer.confirmed, exchanges: q.exchanges });
    await expect(service.guide(actor, 1, undefined, post("过期请求", 0))).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_REVISION_CONFLICT" });
    expect(complete).toHaveBeenCalledTimes(3);
  });
  it("answers a field explanation when the provider redundantly requests resume during collection", async () => {
    const { service, repo } = fixture();
    const id = randomUUID(), first = input();
    first.content.draft.fields = { ["problemEntity:" + id]: JSON.stringify({ id, title: "午间借书", archived: false }) };
    await service.saveWorkshopStage(actor, first);
    const native = new AidtStagesService(repo, () => true, vi.fn());
    const before = await native.guide(actor, 1, id);
    const after = await native.guideNative(actor, 1, id, {
      message: "请解释「选题理由」需要怎样的材料，并给一个讨论提示。由我们自己回答。",
      expectedRevision: before.revision, expectedArtifactRevision: before.artifactRevision,
      interpreted: { intent: "clarify", answers: [], reply: "可以讨论这个问题对课间借书有什么影响。", roundAction: "resumeRound" },
      chatMessageId: randomUUID(), runId: randomUUID(), operationId: randomUUID(),
    });
    expect(after.round).toBeUndefined();
    expect(after.confirmed).toEqual(before.confirmed);
    expect(after.artifactRevision).toBe(before.artifactRevision);
    expect(after.revision).toBeGreaterThan(before.revision);
  });
  it("commits a native turn once, preserves actual facts, and keeps inferred or absent research out of the native artifact", async () => {
    const { service, repo, records } = fixture();
    const id = randomUUID(), first = input();
    first.content.draft.fields = { ["problemEntity:" + id]: JSON.stringify({ id, title:"公交站", archived:false }) };
    await service.saveWorkshopStage(actor, first);
    const interpreter = vi.fn();
    const native = new AidtStagesService(repo, () => true, interpreter);
    const send = (message:string, expectedRevision:number, expectedArtifactRevision:number, interpreted: import("@repo/contracts/aidt-workshop/guide").AidtNativeGuideTurn["interpreted"]) =>
      ({message,expectedRevision,expectedArtifactRevision,interpreted,chatMessageId:randomUUID(),runId:randomUUID(),operationId:randomUUID()});
    const answer = send("晚班学生",0,1,{intent:"answer",answers:[{fieldId:"people",value:"晚班学生"}],reply:"了解。"});
    const answered = await native.guideNative(actor,1,id,answer);
    expect(answered.confirmed.people).toBe("晚班学生");
    expect(answered.exchanges).toBeUndefined();
    const again = await native.guideNative(actor,1,id,answer);
    expect(again.revision).toBe(answered.revision);
    const request = send("这轮先到这里，我想结束本轮。",answered.revision,answered.artifactRevision,
      {intent:"answer",answers:[],reply:"直接结束。",roundAction:"endDirect"});
    const choice = await native.guideNative(actor,1,id,request);
    expect(choice.round?.phase).toBe("choosing");
    const review = await native.guideNative(actor,1,id,send("请帮我推断缺的信息",choice.revision,choice.artifactRevision,
      {intent:"clarify",answers:[],reply:"请核对。",roundAction:"inferMissing",suggestions:[{fieldId:"scene",value:"晚班结束后等校车"},
        {fieldId:"sourceDetails",value:"伪造的访谈"},{fieldId:"people",value:"替代学生的原话"}]}));
    expect(review.round?.suggestions).toEqual([{fieldId:"scene",value:"晚班结束后等校车"}]);
    expect(review.confirmed).toEqual({people:"晚班学生"});
    expect(records).toHaveLength(2);
    const confirm = {action:"confirmRound" as const,expectedRevision:review.revision,expectedArtifactRevision:review.artifactRevision,operationId:randomUUID()};
    await expect(native.guide(actor,1,id,{...confirm,expectedArtifactRevision:1})).rejects.toMatchObject({reasonCode:"AIDT_STAGE_REVISION_CONFLICT"});
    const closed = await native.guide(actor,1,id,confirm);
    expect(closed.round?.phase).toBe("closed");
    expect((await service.guide(actor,1,id)).round).toEqual(closed.round);
    expect((await service.guide(actor,1,id,confirm)).revision).toBe(closed.revision);
    expect((await native.guideNative(actor,1,id,send("晚班社团学生",closed.revision,closed.artifactRevision,
      {intent:"correct",answers:[{fieldId:"people",value:"晚班社团学生"}],reply:"好。",roundAction:"resumeRound"}))).round).toBeUndefined();
    const edited = await service.guide(actor,1,id);
    expect(edited.confirmed.people).toBe("晚班社团学生");
    const combined = await native.guideNative(actor,1,id,send("更正为晚班司机，我们到这里结束本轮。",edited.revision,edited.artifactRevision,
      {intent:"correct",answers:[{fieldId:"people",value:"晚班司机"}],reply:"请核对。",roundAction:"requestEnd"}));
    expect(combined.confirmed.people).toBe("晚班司机");
    expect(combined.round?.phase).toBe("choosing");
    expect(combined.revision).toBe(edited.revision + 1);
    expect(combined.exchanges).toBeUndefined();
    await expect(native.guideNative(actor,1,id,send("不要结束本轮",combined.revision,combined.artifactRevision,
      {intent:"clarify",answers:[],reply:"仍在讨论。",roundAction:"endDirect"}))).rejects.toMatchObject({reasonCode:"AIDT_STAGE_INVALID"});
    expect((await service.guide(actor,1,id)).round).toEqual(combined.round);
    expect(interpreter).not.toHaveBeenCalled();
  });
  it.each(["直接确认，不够的信息直接推理", "直接进入下一步，不够的信息直接推理"])(
    "drafts reviewable assumptions for %s after skipping two questions", async instruction => {
      const { service: reader, repo } = fixture();
      const id = randomUUID();
      const first = input();
      first.content.draft.fields = { ["problemEntity:" + id]: JSON.stringify({ id, title: "社区服务办理体验", archived: false }) };
      await reader.saveWorkshopStage(actor, first);
      const people = "北京退休人员";
      const guesses = { scene: "前往社区服务站办理业务", initial: "办事者可能难以提前判断需要携带哪些材料",
        whyWorthStudying: "了解材料准备环节能帮助识别值得访谈的困难", sourceUncertainty: "还需核实申请人平时通过什么渠道查询材料" };
      const complete = vi.fn().mockResolvedValueOnce({ text: JSON.stringify({ intent: "answer",
        answers: [{ fieldId: "people", value: people }], reply: "他们在什么场景遇到问题？" }) })
        .mockResolvedValueOnce({ text: JSON.stringify({ ...guesses, people: "上海上班族", problemSources: "听到抱怨",
          sourceDetails: "受访者亲口说过" }) });
      const service = new AidtStagesService(repo, () => true, guideDialogueInterpreter({ complete }, "workshop", "text"));
      const message = (value: string, expectedRevision: number) =>
        ({ action: "message" as const, operationId: randomUUID(), value, expectedRevision });
      const send = (value: string, rev: number) => service.guide(actor, 1, id, message(value, rev));
      const stated = await send(people, 0);
      const skip = await send("跳过这个问题", 1);
      expect(skip).toMatchObject({ currentField: { id: "initial" }, confirmed: { people }, artifactRevision: stated.artifactRevision });
      expect(skip.confirmed.scene).toBeUndefined();
      expect(skip.exchanges?.at(-1)?.assistant).not.toContain(AIDT_GUIDE_FIELDS[1][1].prompt);
      const skipAgain = await send("先跳过这一题", 2);
      expect(skipAgain.currentField?.id).toBe("whyWorthStudying");
      expect(await reader.guide(actor, 1, id)).toEqual(skipAgain);
      expect(complete).toHaveBeenCalledTimes(1);
      const command = message(instruction, 3);
      const review = await service.guide(actor, 1, id, command);
      expect(review).toMatchObject({ phase: "ready", currentField: null, waitingFor: null, confirmed: { people,
        scene: "待验证假设：" + guesses.scene, initial: "待验证假设：" + guesses.initial,
        whyWorthStudying: "待验证假设：" + guesses.whyWorthStudying, sourceUncertainty: "待验证假设：" + guesses.sourceUncertainty } });
      expect(review.confirmed.problemSources).toBeUndefined();
      expect(review.confirmed.sourceDetails).toBeUndefined();
      const request = complete.mock.calls[1]![0];
      expect(request.responseSchema.name).toBe("aidt_problem_assumptions");
      expect(JSON.parse(request.user)).toMatchObject({ known: { people }, title: "社区服务办理体验" });
      expect(Object.keys(request.responseSchema.schema.properties)).toEqual(["scene", "initial", "whyWorthStudying", "sourceUncertainty"]);
      expect(await reader.guide(actor, 1, id, command)).toEqual(review);
      expect(await reader.guide(actor, 1, id)).toEqual(review);
      const saved = (await reader.get(actor, 1)).stage!;
      const draft = JSON.parse(saved.content.draft.fields["problemDraft:" + id]!);
      expect(draft).toMatchObject({ people, initial: review.confirmed.initial, sourceUncertainty: review.confirmed.sourceUncertainty, roundCompletion: "" });
      expect((await reader.list(actor)).items[1]?.unlocked).toBe(false);
      expect(complete).toHaveBeenCalledTimes(2);
    });
  it("reuses long native source text verbatim and re-drafts a field erased after its chat answer", async () => {
    const { repo, service: reader } = fixture();
    const id = randomUUID(), key = "problemDraft:" + id;
    const sourceDetails = "保留已有原文。".repeat(330);
    const prepare = input();
    prepare.content.draft.fields = {
      ["problemEntity:" + id]: JSON.stringify({ id, title: "社区服务", archived: false }),
      [key]: JSON.stringify({ sourceDetails, sourceUncertainty: "不清楚窗口位置", whyWorthStudying: "核实办理流程", initial: "是否难以找到办理窗口", scene: "申请业务" }),
    };
    const { stage } = await reader.saveWorkshopStage(actor, prepare);
    const complete = vi.fn().mockResolvedValueOnce({ text: JSON.stringify({ intent: "answer",
      answers: [{ fieldId: "people", value: "已删除的人群" }], reply: "已记下。" }) })
      .mockResolvedValueOnce({ text: JSON.stringify({ people: "前来办理业务的人" }) });
    const service = new AidtStagesService(repo, () => true, guideDialogueInterpreter({ complete }, "workshop", "text"));
    const send = (value: string, expectedRevision: number) => service.guide(actor, 1, id, {
      action: "message", value, expectedRevision, operationId: randomUUID(),
    });
    const prior = await send("已删除的人群", 0);
    expect(prior.artifactRevision).toBeGreaterThan(stage.revision);
    const current = (await reader.get(actor, 1)).stage!;
    const fields = { ...current.content.draft.fields, [key]: JSON.stringify({ ...JSON.parse(current.content.draft.fields[key]!), people: "" }) };
    await reader.saveWorkshopStage(actor, { ...prepare, expectedRevision: current.revision, operationId: randomUUID(),
      content: { ...current.content, draft: { ...current.content.draft, fields } } });
    const reopened = await reader.guide(actor, 1, id);
    expect(reopened.currentField?.id).toBe("people");
    expect(reopened.confirmed.people).toBeUndefined();
    const review = AidtGuideState.parse(await send("直接确认，不够的信息直接推理", 1));
    expect(review).toMatchObject({ phase: "ready", confirmed: { sourceUncertainty: "不清楚窗口位置", people: "待验证假设：前来办理业务的人" } });
    const request = JSON.parse(complete.mock.calls[1]![0].user);
    expect(request.known.people).toBe("");
    expect(request.fields.map((field: { id: string }) => field.id)).toEqual(["people"]);
    const stored = (await reader.get(actor, 1)).stage!;
    expect(readAidtGuideMaterials(stored, 1, id).sourceDetails).toBeUndefined();
    expect(JSON.parse(stored.content.draft.fields[key]!)).toMatchObject({ sourceDetails, people: review.confirmed.people });
    await expect(reader.guide(actor, 1, id, { action: "propose", fieldId: "sourceDetails", operationId: randomUUID(),
      expectedRevision: review.revision, value: "新".repeat(651) })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
  });
  it("recognizes paraphrased commands via the dialogue model and requires the current student's words", async () => {
    const { repo, service: native } = fixture();
    await native.saveWorkshopStage(actor, input());
    const modelDecision = (kind: "draft" | "skip", studentWords: string) => ({ text: JSON.stringify({
      intent: "clarify", answers: [], reply: "我来整理。", problemAction: { kind, studentWords },
    }) });
    const complete = vi.fn()
      .mockResolvedValueOnce(modelDecision("skip", "这个问题先跳过"))
      .mockResolvedValueOnce(modelDecision("draft", "你来推断"))
      .mockResolvedValueOnce(modelDecision("draft", "其他资料你来推断"))
      .mockResolvedValueOnce(modelDecision("draft", "其他资料你来推断"))
      .mockResolvedValueOnce({ text: JSON.stringify({ people: "使用社区服务的居民", scene: "去服务站办理业务", whyWorthStudying: "核实办事流程中的阻碍", sourceUncertainty: "不清楚哪一步最耗时" }) });
    const service = new AidtStagesService(repo, () => true, guideDialogueInterpreter({ complete }, "workshop", "text"));
    const send = (value: string, expectedRevision: number) => service.guide(actor, 1, undefined, {
      action: "message", operationId: randomUUID(), value, expectedRevision,
    });
    expect((await send("这个问题先跳过", 0)).currentField?.id).toBe("scene");
    expect((await send("不想让你来推断", 1)).confirmed).toEqual({});
    expect((await send("请帮忙解释一下", 2)).confirmed).toEqual({});
    expect((await send("我们直接进行下一步吧，其他资料你来推断", 3))).toMatchObject({
      phase: "ready", confirmed: { initial: "学生想法", people: "待验证假设：使用社区服务的居民" },
    });
    expect(complete).toHaveBeenCalledTimes(5);
  });
  it("keeps skipped fields empty and recoverable when the student skips every question", async () => {
    const { service, repo } = fixture();
    const complete = vi.fn().mockResolvedValueOnce({ text: JSON.stringify({ intent: "clarify", answers: [], reply: "拟定草稿。",
      problemAction: { kind: "draft", studentWords: "信息不够的你直接推理" } }) })
      .mockResolvedValueOnce({ text: JSON.stringify({ people: "学生", scene: "分享小组提案", whyWorthStudying: "核实提案中的未解问题", sourceUncertainty: "还不清楚学生最难解释的环节" }) });
    const withModel = new AidtStagesService(repo, () => true, guideDialogueInterpreter({ complete }, "workshop", "text"));
    await service.saveWorkshopStage(actor, input());
    let view = await service.guide(actor, 1);
    for (const field of AIDT_GUIDE_FIELDS[1]) {
      expect(view.currentField?.id).toBe(field.id);
      view = await service.guide(actor, 1, undefined, { action: "message", value: "跳过这个问题",
        expectedRevision: view.revision, operationId: randomUUID() });
    }
    expect(view).toMatchObject({ phase: "collecting", currentField: null, confirmed: {}, artifactRevision: 1 });
    expect(view.waitingFor).toContain("缺的信息直接推理");
    expect(await service.guide(actor, 1)).toEqual(view);
    const resumed = await withModel.guide(actor, 1, undefined, { action: "message", value: "信息不够的你直接推理",
      operationId: randomUUID(), expectedRevision: view.revision });
    expect(resumed).toMatchObject({ phase: "ready", currentField: null, waitingFor: null, confirmed: { initial: "学生想法" } });
  });
  it("binds the persona focus response to the current question without asserting unrecorded changes", async () => {
    const complete = vi.fn().mockResolvedValue({ text: JSON.stringify({ intent: "answer",
      answers: [{ fieldId: "personaFocus", value: "时间受限的场景" }], reply: "画像将突出时间受限的场景，不推断所有学生都赶时间。" }) });
    const interpret = guideDialogueInterpreter({ complete }, "workshop", "text");
    const field = AIDT_GUIDE_FIELDS[3].find(item => item.id === "personaFocus")!;
    const context = { stageId: 3 as const, currentField: field, fields: [...AIDT_GUIDE_FIELDS[3]],
      confirmed: { personaName: "临近上课的学生", personaBehavior: "等待取餐" }, proposal: null, waitingFor: null,
      message: "突出时间受限的场景，不能断言学生都赶时间。" };
    const result = await interpret(actor, context);
    expect(result.answers).toEqual([{ fieldId: "personaFocus", value: "时间受限的场景" }]);
    const request = complete.mock.calls[0]![0];
    expect(JSON.parse(request.user)).toMatchObject(context);
    expect(request.system).toContain("学生明确回答 currentField 时，answers 必须包含该字段");
    expect(request.system).toContain("不得只修改其他字段就跳问后续问题");
    expect(request.system).toContain("reply 只能对本轮 answers 实际包含的字段声称已记录或已修改");
    expect(request.system).toContain("不能断言学生都赶时间");
    expect(request.system).toContain("不能自加下一阶段任务当必填");
  });
  it("applies explicit outline section edits verbatim and keeps them provisional", () => {
    const outline = "主要问题\n1、上次怎样取餐？\n扩展问题\n1、那次有什么例外？";
    const field = AIDT_GUIDE_FIELDS[2].find(item => item.id === "interviewQuestions")!;
    const context = {
      stageId: 2 as const, fields: [field], currentField: field,
      confirmed: { interviewQuestions: outline }, proposal: null, waitingFor: null,
    };
    const replaced = explicitInterviewTurn({ ...context, message: "修改主要问题：你在取餐时先做了什么？" });
    expect(replaced).toMatchObject({ intent: "correct", answers: [{
      fieldId: "interviewQuestions",
      value: "主要问题\n1、你在取餐时先做了什么？\n扩展问题\n1、那次有什么例外？",
    }] });
    expect(replaced?.approveInterviewQuestions).toBeUndefined();
    expect(explicitInterviewTurn({ ...context, message: "追加扩展问题：那次是谁帮忙的？" })?.answers).toEqual([{
      fieldId: "interviewQuestions",
      value: outline + "\n2、那次是谁帮忙的？",
    }]);
    expect(explicitInterviewTurn({ ...context, message: "修改扩展问题：" + "甲".repeat(1000) })).toMatchObject({
      intent: "clarify", answers: [],
    });
    expect(explicitInterviewTurn({ ...context, observation: true, message: "修改扩展问题：换一题" })).toBeUndefined();
  });
  it("keeps requested interview expansions under the existing outline section headings", async () => {
    const outline = "主要问题\n1、上次怎样取餐？\n扩展问题\n1、那次有什么例外？";
    const complete = vi.fn().mockResolvedValue({ text: JSON.stringify({ intent: "correct",
      answers: [{ fieldId: "interviewQuestions", value: outline }], reply: "请核对主要问题和扩展问题。" }) });
    const field = AIDT_GUIDE_FIELDS[2].find(field => field.id === "interviewQuestions")!;
    const result = await guideDialogueInterpreter({ complete }, "workshop", "text")(actor, {
      stageId: 2, fields: [field], currentField: field, confirmed: { interviewQuestions: "主要问题\n1、上次怎样取餐？" },
      proposal: null, waitingFor: null, message: "加几个扩展问题",
    });
    expect(result.answers).toEqual([{ fieldId: "interviewQuestions", value: outline }]);
    expect(complete.mock.calls[0]![0].system).toContain("新拟的扩展问题只放在「扩展问题」标题下");
    expect(complete.mock.calls[0]![0].system).toContain("保留既有主要问题与已有扩展问题");
  });
  it("asks the model to omit stale return reasons rather than emit empty clearing values", async () => {
    const complete = vi.fn().mockResolvedValue({ text: JSON.stringify({ intent: "correct",
      answers: [{ fieldId: "returnStep", value: "2" }], reply: "返回第二步前想补充什么证据？" }) });
    const result = await guideDialogueInterpreter({ complete }, "workshop", "text")(actor, {
      stageId: 6, fields: [...AIDT_GUIDE_FIELDS[6]], currentField: null,
      confirmed: { returnStep: "5", returnReason: "先把提示卡的示意文案改清楚" }, proposal: null, waitingFor: null,
      message: "我想回退修改决定，优先返回第二步，不沿用刚才返回第五步的理由。",
    });
    expect(result.answers).toEqual([{ fieldId: "returnStep", value: "2" }]);
    expect(complete.mock.calls[0]![0].system).toContain("不能从 confirmed 或既有对话复制旧 returnReason");
    expect(complete.mock.calls[0]![0].system).toContain("不输出空字符串来清除依赖字段");
  });
  it("sends the sole latest student turn after historical exchanges and advisory field context", async () => {
    const latest = "先返回第五步，理由是先改清楚提示文案。";
    const field = AIDT_GUIDE_FIELDS[6].find(field => field.id === "returnReason")!;
    const context = { stageId: 6 as const, message: latest, confirmed: { returnStep: "2" },
      proposal: null, suggestedValue: undefined, waitingFor: null, currentField: field,
      exchanges: [{ student: "改为返回第二步，不要沿用「先改清楚提示文案」这个理由。", assistant: "已撤回本次返回理由，返回第二步仍保留。请重新说明理由。" }],
      fields: [...AIDT_GUIDE_FIELDS[6]] };
    const complete = vi.fn().mockResolvedValue({ text: JSON.stringify({ intent: "correct",
      answers: [{ fieldId: "returnStep", value: "5" }, { fieldId: "returnReason", value: "先改清楚提示文案" }], reply: "请核对本轮修改。" }) });
    await guideDialogueInterpreter({ complete }, "workshop", "text")(actor, context);
    const request = complete.mock.calls[0]![0];
    const sent = JSON.parse(request.user);
    expect(sent).toEqual(JSON.parse(JSON.stringify(context)));
    expect(Object.keys(sent).at(-1)).toBe("message");
    expect(request.user.endsWith(JSON.stringify(latest) + "}")).toBe(true);
    expect(request.user.split(JSON.stringify(latest))).toHaveLength(2);
    expect(sent.exchanges[0].student).toContain("改为返回第二步");
    expect(sent.currentField.id).toBe("returnReason");
    expect(request.system).toContain("message 是唯一的本轮最新请求");
    expect(request.system).toContain("exchanges 仅是历史对话");
    expect(request.system).toContain("currentField 只是当前待补信息的提示，不限制学生明确修改其他适用字段");
  });
  it("decodes only stage-six return reason withdrawal and lets students change the return step while answering why", async () => {
    const complete = vi.fn().mockResolvedValue({ text: JSON.stringify({ intent: "correct", answers: [{ fieldId: "returnReason", value: "" }], reply: "旧理由已撤回。" }) });
    const interpret = guideDialogueInterpreter({ complete }, "workshop", "text");
    const context = { stageId: 6 as const, fields: [...AIDT_GUIDE_FIELDS[6]], currentField: AIDT_GUIDE_FIELDS[6].find(field => field.id === "returnReason")!,
      confirmed: { returnStep: "2", returnReason: "先改清楚提示文案" }, proposal: null, waitingFor: null,
      message: "改为返回第二步，不要沿用「先改清楚提示文案」这个理由。" };
    expect((await interpret(actor, context)).answers).toEqual([{ fieldId: "returnReason", value: "" }]);
    expect(complete.mock.calls[0]![0].system).toContain("允许仅对 returnReason 输出空字符串");
    expect(complete.mock.calls[0]![0].system).toContain("currentField 是 returnReason 时，仍可根据学生本轮明确选择修改 returnStep");
    await expect(interpret(actor, { ...context, stageId: 5 })).rejects.toThrow();
    complete.mockResolvedValueOnce({ text: JSON.stringify({ intent: "correct", answers: [{ fieldId: "improvement", value: "" }], reply: "不能空白。" }) });
    await expect(interpret(actor, context)).rejects.toThrow();
  });
  it.each(["clear", "clarify"] as const)("makes native-only review fields available for first-contact %s without activating a clarification", async action => {
    const { service: native, repo, records, guides } = fixture();
    for (let id = 1; id <= 5; id++) {
      const value = input(id);
      value.sourceStageRevisions = id > 1 ? [{ stageId: id - 1, revision: 1 }] : [];
      value.content.draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, id,
        await aidtRoundDigest(aidtRoundPayload(actor.projectId, id, value.content.draft, value.sourceStageRevisions)), id === 4 || id === 5);
      await native.saveWorkshopStage(actor, value);
    }
    const id = randomUUID(), prefix = AIDT_TEST_GROUP_ROUND_PREFIX + id + ":";
    const group = { schemaVersion: 1, id, stage5Revision: 1, designId: "design-a", versionId: "version-a", name: "原生确认测试", archived: false,
      task: "理解路线", participant: "学生", situation: "课前", method: "interview", source: null, sourceLocation: "", material: null,
      evidenceGap: "尚无真人证据", said: "", did: "", interpretation: "", decision: "pending", decisionReason: "保留的改进项", confirmedFromMessageId: "native-message" };
    records.push({ stage: { projectId: actor.projectId, stageId: 6, revision: 1, sourceStageRevisions: [], updatedBy: actor.userId, updatedAt: new Date().toISOString(),
      content: StageContent.parse({ schemaVersion: 1, draft: { fields: { ["testGroup:" + id]: JSON.stringify(group),
        [prefix + "returnReason"]: "原生旧理由", [prefix + "reflectionConfirmed"]: "true" }, ideas: [], selectedIdeaId: "" } }) },
      requestKey: "native-only-seed", actor: actor.userId, operationId: randomUUID() });
    expect(guides.size).toBe(0);
    const complete = vi.fn().mockResolvedValue({ text: JSON.stringify(action === "clear"
      ? { intent: "correct", answers: [{ fieldId: "returnReason", value: "" }], reply: "撤回旧理由。" }
      : { intent: "clarify", answers: [], reply: "你想怎样核对返回理由？" }) });
    const service = new AidtStagesService(repo, () => true, guideDialogueInterpreter({ complete }, "workshop", "text"));
    const result = await service.guide(actor, 6, id, { action: "message", value: action === "clear" ? "不要沿用当前返回理由" : "怎样修改返回理由？", expectedRevision: 0, operationId: randomUUID() });
    expect(JSON.parse(complete.mock.calls[0]![0].user).fields).toEqual(expect.arrayContaining([expect.objectContaining({ id: "returnReason" })]));
    const after = (await native.get(actor, 6)).stage!;
    if (action === "clear") {
      expect(after.revision).toBe(2);
      expect(after.content.draft.fields[prefix + "returnReason"]).toBeUndefined();
      expect(after.content.draft.fields[prefix + "reflectionConfirmed"]).toBe("");
      expect(result.exchanges?.at(-1)?.assistant).toContain("已撤回本次返回理由");
    } else {
      expect(after.revision).toBe(1);
      expect(after.content.draft.fields[prefix + "returnReason"]).toBe("原生旧理由");
      expect(after.content.draft.fields[prefix + "reflectionConfirmed"]).toBe("true");
      expect([...guides.values()][0]?.record.dialogue).toBeUndefined();
      expect(JSON.parse(after.content.draft.fields["testGroup:" + id]!).confirmedFromMessageId).toBe("native-message");
    }
  });
  it("persists a reason-only withdrawal through guide materials and a fresh service reload", async () => {
    const { service: native, repo, records } = fixture();
    for (let id = 1; id <= 5; id++) {
      const value = input(id);
      value.sourceStageRevisions = id > 1 ? [{ stageId: id - 1, revision: 1 }] : [];
      value.content.draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, id,
        await aidtRoundDigest(aidtRoundPayload(actor.projectId, id, value.content.draft, value.sourceStageRevisions)), id === 4 || id === 5);
      await native.saveWorkshopStage(actor, value);
    }
    const id = randomUUID();
    const group = { schemaVersion: 1, id, stage5Revision: 1, designId: "design-a", versionId: "version-a", name: "未测试", archived: false,
      task: "理解路线", participant: "学生", situation: "课前", method: "interview", source: null, sourceLocation: "", material: null,
      evidenceGap: "尚无真人证据", said: "", did: "", interpretation: "", decision: "pending", decisionReason: "先补一次真人测试" };
    records.push({ stage: { projectId: actor.projectId, stageId: 6, revision: 1, sourceStageRevisions: [], updatedBy: actor.userId, updatedAt: new Date().toISOString(),
      content: StageContent.parse({ schemaVersion: 1, draft: { fields: { ["testGroup:" + id]: JSON.stringify(group), ["testMaterials:" + id]: JSON.stringify({ schemaVersion: 1, stage5Revision: 1,
        designId: group.designId, versionId: group.versionId, goal: group.task, task: "找到入口", questions: "你怎样理解路线？", observation: "观察能否指出入口" }) }, ideas: [], selectedIdeaId: "" } }) },
      requestKey: "seed", actor: actor.userId, operationId: randomUUID() });
    const interpret = vi.fn().mockResolvedValueOnce({ intent: "correct", answers: [{ fieldId: "testGoal", value: group.task }, { fieldId: "evidenceGap", value: group.evidenceGap },
      { fieldId: "improvement", value: group.decisionReason }, { fieldId: "understandingChangeStatus", value: "insufficient" },
      { fieldId: "returnStep", value: "2" }, { fieldId: "returnReason", value: "先改清楚提示文案" }], reply: "已记录理由。" })
      .mockResolvedValueOnce({ intent: "correct", answers: [{ fieldId: "returnReason", value: "" }], reply: "旧理由已撤回。" });
    const service = new AidtStagesService(repo, () => true, interpret);
    const first = await service.guide(actor, 6, id, { action: "message", value: "返回第二步，先改清楚提示文案", expectedRevision: 0, operationId: randomUUID() });
    expect(first.phase).toBe("ready");
    const before = (await native.get(actor, 6)).stage!;
    expect(before.content.guideMaterials?.[aidtGuideScopeKey(6, id)]?.returnReason).toBe("先改清楚提示文案");
    const prefix = AIDT_TEST_GROUP_ROUND_PREFIX + id + ":";
    before.content.draft.fields["testGroup:" + id] = JSON.stringify({ ...group, confirmedFromMessageId: "guide:" + first.revision });
    before.content.draft.fields[prefix + "returnReason"] = "先改清楚提示文案";
    before.content.draft.fields[prefix + "reflectionConfirmed"] = "true";
    before.content.draft.fields[prefix + "nextAction"] = "保留的下一步计划";
    before.content.draft.fields.reflectionSourceEntity = id;
    before.content.draft.fields.returnReason = "先改清楚提示文案";
    before.content.draft.fields.reflectionConfirmed = "true";
    const result = await service.guide(actor, 6, id, { action: "message", value: "不要沿用这个理由", expectedRevision: first.revision, operationId: randomUUID() });
    expect(result.confirmed.returnReason).toBeUndefined();
    expect(result.currentField?.id).toBe("returnReason");
    expect(result.suggestedValue).toBeUndefined();
    expect(result.exchanges?.at(-1)?.assistant).toContain("已撤回本次返回理由");
    const after = (await native.get(actor, 6)).stage!;
    expect(after.revision).toBe(before.revision + 1);
    expect(after.content.guideMaterials?.[aidtGuideScopeKey(6, id)]?.returnReason).toBeUndefined();
    expect(guideSuggestion(after, 6, id, "returnReason")).toBeUndefined();
    expect(guideSuggestion(after, 6, id, "improvement")).toBe("先补一次真人测试");
    expect(JSON.parse(after.content.draft.fields["testGroup:" + id]!).confirmedFromMessageId).toBeUndefined();
    expect(after.content.draft.fields[prefix + "returnReason"]).toBeUndefined();
    expect(after.content.draft.fields[prefix + "reflectionConfirmed"]).toBe("");
    expect(after.content.draft.fields[prefix + "nextAction"]).toBe("保留的下一步计划");
    expect(after.content.draft.fields.returnReason).toBeUndefined();
    expect(after.content.draft.fields.reflectionConfirmed).toBe("");
    const reloaded = await new AidtStagesService(repo, () => true).guide(actor, 6, id);
    expect(reloaded.confirmed.returnReason).toBeUndefined();
    expect(reloaded.currentField?.id).toBe("returnReason");
    expect(reloaded.suggestedValue).toBeUndefined();
    // A native-only published reason must also be cleared when no guide answer remains.
    after.content.draft.fields[prefix + "returnReason"] = "只在原生产物中的理由";
    after.content.draft.fields[prefix + "reflectionConfirmed"] = "true";
    after.content.draft.fields["testGroup:" + id] = JSON.stringify({ ...group, confirmedFromMessageId: "native-message" });
    const context = await service.guideNativeContext(actor, 6, id);
    expect(context.fields.find(field => field.id === "understandingChangeStatus")?.choices).toEqual({ insufficient: "证据不足，尚不能判断" });
    expect(context.fields.map(field => field.id)).not.toContain("feedback");
    expect(context.state.exchanges).toBeUndefined();
    const cleared = await service.guideNative(actor, 6, id, {message:"撤回当前理由", operationId:randomUUID(),
      expectedRevision:context.state.revision, expectedArtifactRevision:context.state.artifactRevision, runId:randomUUID(), chatMessageId:randomUUID(),
      interpreted:{intent:"correct", answers:[{fieldId:"returnReason", value:""}], reply:"撤回原生理由。"}});
    expect(cleared.exchanges).toBeUndefined();
    expect(interpret).toHaveBeenCalledTimes(2);
    const nativeCleared = (await native.get(actor, 6)).stage!;
    expect(nativeCleared.revision).toBe(after.revision + 1);
    expect(nativeCleared.content.draft.fields[prefix + "returnReason"]).toBeUndefined();
    expect(nativeCleared.content.draft.fields[prefix + "reflectionConfirmed"]).toBe("");
    expect(nativeCleared.content.draft.fields[prefix + "nextAction"]).toBe("保留的下一步计划");
    expect(guideSuggestion(nativeCleared, 6, id, "improvement")).toBe("先补一次真人测试");
    expect(JSON.parse(nativeCleared.content.draft.fields["testGroup:" + id]!).confirmedFromMessageId).toBeUndefined();
  });
  it("withdraws an entityless legacy return reason and invalidates only its confirmation markers", async () => {
    const { service: native, repo, records } = fixture();
    for (let id = 1; id <= 5; id++) {
      const value = input(id);
      value.sourceStageRevisions = id > 1 ? [{ stageId: id - 1, revision: 1 }] : [];
      value.content.draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, id,
        await aidtRoundDigest(aidtRoundPayload(actor.projectId, id, value.content.draft, value.sourceStageRevisions)), id === 4 || id === 5);
      await native.saveWorkshopStage(actor, value);
    }
    records.push({ stage: { projectId: actor.projectId, stageId: 6, revision: 1, sourceStageRevisions: [], updatedBy: actor.userId, updatedAt: new Date().toISOString(),
      content: StageContent.parse({ schemaVersion: 1, draft: { fields: { returnStep: "5", returnReason: "先改清楚提示文案", reflectionConfirmed: "true",
        roundCompletion: "prior-round", reflection: "保留的改进项", nextAction: "保留的行动计划" }, ideas: [], selectedIdeaId: "" } }) },
      requestKey: "legacy-seed", actor: actor.userId, operationId: randomUUID() });
    const service = new AidtStagesService(repo, () => true, async () => ({ intent: "correct", answers: [{ fieldId: "returnReason", value: "" }], reply: "撤回旧理由。" }));
    const result = await service.guide(actor, 6, undefined, { action: "message", value: "不要沿用旧理由", expectedRevision: 0, operationId: randomUUID() });
    expect(result.confirmed.returnReason).toBeUndefined();
    const after = (await native.get(actor, 6)).stage!;
    expect(after.revision).toBe(2);
    expect(after.content.draft.fields.returnReason).toBeUndefined();
    expect(after.content.draft.fields.reflectionConfirmed).toBe("");
    expect(after.content.draft.fields.roundCompletion).toBeUndefined();
    expect(after.content.draft.fields).toMatchObject({ returnStep: "5", reflection: "保留的改进项", nextAction: "保留的行动计划" });
    expect(guideSuggestion(after, 6, undefined, "returnReason")).toBeUndefined();
    expect((await new AidtStagesService(repo, () => true).guide(actor, 6)).confirmed.returnReason).toBeUndefined();
  });
  it("confirms a report with unchanged retained supplements after GET without an extra chat turn", async () => {
    const { service, repo, records, guides } = fixture();
    const stages: Record<number, SharedStageValue> = {};
    for (let id = 1; id <= 6; id++) {
      const value = input(id);
      value.sourceStageRevisions = id > 1 ? [{ stageId: id - 1, revision: 1 }] : [];
      value.content.draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, id,
        await aidtRoundDigest(aidtRoundPayload(actor.projectId, id, value.content.draft, value.sourceStageRevisions)), id === 4 || id === 5);
      stages[id] = (await service.saveWorkshopStage(actor, value)).stage;
    }
    const supplements = { team: "甲负责访谈", implementation: "已完成草稿", impact: "尚无真人成效证据", reflection: "需要继续验证" };
    const scope = aidtGuideScopeKey(7, "group-report");
    stages[6]!.content.guideMaterials = { [scope]: supplements };
    const oldKey = guideSources(stages, 7);
    await repo.inProject(actor, tx => tx.guide!.append(7, "group-report", { revision: 4, sourceKey: oldKey, confirmed: supplements,
      proposal: { fieldId: "implementation", value: "已过时的提议", artifactRevision: 1 } }, randomUUID(), "old-report-guide"));
    const updated = structuredClone(stages[6]!);
    updated.revision = 2;
    updated.content.draft.fields.reflection = "追加了测试核对";
    updated.content.draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, 6,
      await aidtRoundDigest(aidtRoundPayload(actor.projectId, 6, updated.content.draft, updated.sourceStageRevisions)));
    records.push({ stage: updated, requestKey: "updated-test-source", operationId: randomUUID(), actor: actor.userId });
    const ready = await service.guide(actor, 7, "group-report");
    expect(ready.phase).toBe("ready");
    expect(ready.confirmed).toEqual(supplements);
    expect([...guides.values()][0]?.record.sourceKey).toBe(oldKey); // GET stays read-only.
    const report = { markdown: AIDT_REPORT_CHAPTERS.map(title => "## " + title + "\n本轮核对的内容。").join("\n"),
      sourceStageRevisions: Object.values({ ...stages, 6: updated }).map(stage => ({ stageId: stage.stageId, revision: stage.revision })) };
    const draftWrite = await service.save(actor, { projectId: actor.projectId, stageId: 6, reportEntityId: "group-report", operationId: randomUUID(),
      expectedRevision: 2, sourceStageRevisions: updated.sourceStageRevisions, content: { schemaVersion: 1, draft: updated.content.draft, summaryReport: report } });
    const confirmInput = { projectId: actor.projectId, stageId: 6, reportEntityId: "group-report", operationId: randomUUID(),
      expectedRevision: draftWrite.stage.revision, sourceStageRevisions: updated.sourceStageRevisions,
      content: { schemaVersion: 1 as const, draft: updated.content.draft, summaryReport: { ...report, confirmedAtRevision: draftWrite.stage.revision + 1 } } };
    const head = [...guides.values()][0]!;
    const impact = head.record.confirmed.impact!;
    delete head.record.confirmed.impact;
    await expect(service.save(actor, confirmInput)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_PREREQUISITE" });
    head.record.confirmed.impact = impact;
    const confirmed = await service.save(actor, confirmInput);
    expect(confirmed.stage.content.reports?.["group-report"]?.confirmedAtRevision).toBe(4);
    expect([...guides.values()][0]?.record.sourceKey).toBe(oldKey);
  });
  it("retains report supplements across newer source stages without reviving the old report confirmation", async () => {
    const { service: native, repo, records } = fixture();
    const stages: Record<number, SharedStageValue> = {};
    for (let id = 1; id <= 6; id++) {
      const value = input(id);
      value.sourceStageRevisions = id > 1 ? [{ stageId: id - 1, revision: 1 }] : [];
      value.content.draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, id,
        await aidtRoundDigest(aidtRoundPayload(actor.projectId, id, value.content.draft, value.sourceStageRevisions)), id === 4 || id === 5);
      stages[id] = (await native.saveWorkshopStage(actor, value)).stage;
    }
    const supplements = { team: "甲负责访谈，乙负责整理", implementation: "已完成第一轮草稿", impact: "尚无真人成效证据", reflection: "需要先补测试再作判断" };
    const scope = aidtGuideScopeKey(7, "group-report");
    stages[6]!.content.guideMaterials = { [scope]: supplements };
    const report = { markdown: "# 旧来源的正式报告", sourceStageRevisions: Object.values(stages).map(stage => ({ stageId: stage.stageId, revision: stage.revision })), confirmedAtRevision: 1 };
    stages[6]!.content.reports = { "group-report": report };
    stages[6]!.content.summaryReport = report;
    await repo.inProject(actor, tx => tx.guide!.append(7, "group-report", {
      revision: 4, sourceKey: guideSources(stages, 7), confirmed: { ...supplements, unexpected: "不应继承" },
      proposal: { fieldId: "implementation", value: "旧提议", artifactRevision: 1 },
      exchanges: [{ student: "旧来源发言", assistant: "旧来源回答" }],
    }, randomUUID(), "seed-report-guide"));
    const updated = structuredClone(stages[6]!);
    updated.revision = 2;
    updated.content.draft.fields.reflection = "第六步已追加核对记录";
    updated.content.draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, 6,
      await aidtRoundDigest(aidtRoundPayload(actor.projectId, 6, updated.content.draft, updated.sourceStageRevisions)));
    records.push({ stage: updated, requestKey: "new-stage-six", operationId: randomUUID(), actor: actor.userId });
    const reopened = await native.guide(actor, 7, "group-report");
    expect(reopened.confirmed).toEqual(supplements);
    expect(reopened.proposal).toBeNull();
    expect(reopened.exchanges).toBeUndefined();
    const implementation = supplements.implementation + "；已补充第二轮说明";
    const interpret = vi.fn().mockResolvedValue({ intent: "correct", answers: [{ fieldId: "implementation", value: implementation }], reply: "已补充实施进展，请核对报告。" });
    const service = new AidtStagesService(repo, () => true, interpret);
    const result = await service.guide(actor, 7, "group-report", { action: "message", value: "实施进展补充：已补充第二轮说明。保留原先的实施进展和其他信息。", expectedRevision: reopened.revision, operationId: randomUUID() });
    expect(interpret.mock.calls[0]![1].confirmed).toEqual(supplements);
    expect(result.confirmed).toEqual({ ...supplements, implementation });
    const after = (await native.get(actor, 6)).stage!;
    expect(after.content.guideMaterials?.[scope]).toEqual({ ...supplements, implementation });
    expect(after.content.reports?.["group-report"]?.markdown).toBe(report.markdown);
    expect(after.content.reports?.["group-report"]?.confirmedAtRevision).toBeUndefined();
    expect(after.content.reports?.["group-report"]?.sourceStageRevisions).toEqual(report.sourceStageRevisions);
    expect(after.content.summaryReport?.confirmedAtRevision).toBeUndefined();
    expect((await new AidtStagesService(repo, () => true).guide(actor, 7, "group-report")).confirmed).toEqual(result.confirmed);
  });
  it("allows explicitly unknown prototype beliefs and limits without inventing evidence", async () => {
    const answers = [ { fieldId: "beforeTestBelief", value: "不确定" }, { fieldId: "verificationBasis", value: "尚无证据" },
      { fieldId: "verificationLimits", value: "静态图只能了解理解，不能证实实际行为" }, { fieldId: "task", value: "找到取餐口" } ];
    const complete = vi.fn().mockResolvedValue({ text: JSON.stringify({ intent: "answer", answers, reply: "请核对以上内容后确认验证问题。" }) });
    const result = await guideDialogueInterpreter({ complete }, "workshop", "text")(actor, {
      stageId: 5, fields: [...AIDT_GUIDE_FIELDS[5]], currentField: AIDT_GUIDE_FIELDS[5].find(field => field.id === "beforeTestBelief")!,
      confirmed: {}, proposal: null, waitingFor: null, message: "不确定，尚无证据，静态图只能了解理解，不能证实实际行为。任务是找到取餐口。",
    });
    expect(result.answers).toEqual(answers);
    expect(complete.mock.calls[0]![0].system).toContain("不要求编造预期或研究证据");
    expect(complete.mock.calls[0]![0].system).toContain("记录这些内容不等于已确认验证问题");
  });
  it("passes the linked persona suggestion only for the current HMW question without confirming it", async () => {
    const persona = { id: "p1", name: "受访学生", situation: "课前取餐", behavior: "排队", need: "及时取餐", limits: "时间有限", cardIds: ["c1"], confirmed: true, archived: false };
    const stage: SharedStageValue = { projectId: actor.projectId, stageId: 3, revision: 1,
      updatedBy: actor.userId, updatedAt: new Date().toISOString(), sourceStageRevisions: [],
      content: { schemaVersion: 1, draft: { fields: {
      "definitionPersona:p1": JSON.stringify(persona),
      "definitionHmw:h1": JSON.stringify({ id: "h1", text: "", rationale: "", personaIds: ["p1"], cardIds: ["c1"], confirmed: false, archived: false }),
    }, ideas: [], selectedIdeaId: "" } } };
    const complete = vi.fn().mockResolvedValue({ text: JSON.stringify({ intent: "clarify", answers: [], reply: "请核对已有画像中的场景，是否沿用？" }) });
    const interpret = guideDialogueInterpreter({ complete }, "workshop", "text");
    const confirmed = { targetUser: "受访学生" };
    const fields = [...guideConfig(3, stage, "h1", confirmed).fields];
    const currentField = fields.find(field => !confirmed[field.id as keyof typeof confirmed])!;
    const context = { stageId: 3 as const, fields, currentField, confirmed, proposal: null, waitingFor: null,
      suggestedValue: guideSuggestion(stage, 3, "h1", currentField.id), message: "可以沿用哪些已确认内容？" };
    const result = await interpret(actor, context);
    expect(JSON.parse(complete.mock.calls[0]![0].user)).toMatchObject({ currentField: { id: "scene" }, suggestedValue: persona.situation, confirmed });
    expect(result.answers).toEqual([]);
    expect(confirmed).toEqual({ targetUser: "受访学生" });
    expect(complete.mock.calls[0]![0].system).toContain("学生明确认可它时可收录相应的字段");
  });
  it("resolves the organization's published model and preserves a declined credit charge without saving a turn", async () => {
    const { service: native, repo } = fixture();
    await native.saveWorkshopStage(actor, input());
    const denied = new CreditConsumptionError("credit_required", "user", actor.userId);
    const complete = vi.fn().mockRejectedValue(denied);
    const findAnyPublished = vi.fn().mockResolvedValue({ provider:"workshop", modelId:"organization-model" });
    const service = new AidtStagesService(repo, () => true, guideDialogueInterpreter({ complete }, "workshop", "", { findAnyPublished }));
    await expect(service.guide(actor, 1, undefined, { action:"message", operationId:randomUUID(), expectedRevision:0, value:"夜班护士" })).rejects.toBe(denied);
    expect(findAnyPublished).toHaveBeenCalledWith(actor.orgId);
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({ modelProvider:"workshop", modelId:"organization-model" }));
    expect((await native.guide(actor, 1)).revision).toBe(0);
  });
  it("calls the model outside the transaction and rejects an answer if the artifact changes in flight", async () => {
    const { repo, service: native } = fixture();
    await native.saveWorkshopStage(actor, input());
    const service = new AidtStagesService(repo, () => true, async () => {
      await native.saveWorkshopStage(actor, input(1, 1));
      return { intent: "answer", answers: [{ fieldId: "people", value: "实训班学生" }], reply: "他们遇到了什么？" };
    });
    await expect(service.guide(actor, 1, undefined, { action: "message", operationId: randomUUID(), expectedRevision: 0,
      value: "我们访问了实训班学生。" })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_REVISION_CONFLICT" });
    expect(await native.guide(actor, 1)).toMatchObject({ revision: 0, confirmed: {}, artifactRevision: 2 });
  });
  it("restores a single scoped proposal, rejects stale confirmations and publishes only approved field bytes", async () => {
    const { service, repo, setState } = fixture();
    const id = randomUUID(), other = randomUUID();
    const first = input();
    first.content.draft.fields = Object.fromEntries([id, other].map(key => ["problemEntity:" + key, JSON.stringify({ id: key, title: "研究问题", archived: false })]));
    await service.saveWorkshopStage(actor, first);
    const guid = (command?: AidtGuideCommand) => service.guide(actor, 1, id, command);
    expect((await guid()).currentField?.id).toBe("people");
    const proposal = { expectedRevision: 0, operationId: randomUUID(), action: "propose", fieldId: "people", value: "夜班护士" } as const;
    await expect(guid({ ...proposal, fieldId: "initial" })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    const pending = await guid(proposal);
    expect(pending).toMatchObject({ phase: "reviewing", revision: 1, confirmed: {}, proposal: { value: "夜班护士" } });
    expect(await guid(proposal)).toEqual(pending);
    expect((await service.get(actor, 1)).stage?.revision).toBe(1);
    const resumed = new AidtStagesService(repo, () => true);
    expect(await resumed.guide({ ...actor, userId: "student-b" }, 1, id)).toEqual(pending);
    expect((await resumed.guide(actor, 1, other)).proposal).toBeNull();
    await expect(resumed.guide({ ...actor, projectId: "project-b" }, 1, id)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    await expect(resumed.guide(actor, 1)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    await expect(resumed.guide({ ...actor, userId: "outsider" }, 1, id)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    const second = { ...proposal, operationId: randomUUID(), expectedRevision: 1, value: "新入职的夜班护士" };
    await guid(second);
    const confirm = { expectedRevision: 1, operationId: randomUUID(), fieldId: "people", action: "confirm" } as const;
    await expect(guid(confirm)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_REVISION_CONFLICT" });
    setState({ status: "archived" });
    await expect(guid({ ...confirm, expectedRevision: 2 })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_READONLY" });
    expect((await guid()).proposal?.value).toBe(second.value);
    setState({ status: "active" });
    const accepted = await guid({ ...confirm, expectedRevision: 2 });
    expect(accepted).toMatchObject({ revision: 3, artifactRevision: 2, currentField: { id: "scene" }, confirmed: { people: second.value } });
    const saved = (await service.get(actor, 1)).stage!;
    expect(JSON.parse(saved.content.draft.fields["problemDraft:" + id]!)).toMatchObject({ people: second.value });
    expect(readAidtGuideMaterials(saved, 1, id)).toEqual({ people: second.value });
    expect(readAidtGuideMaterials(saved, 1, other)).toEqual({});
    expect((await service.list(actor)).items[1]?.unlocked).toBe(false);
    // Older clients replace their draft without carrying the server projection.
    await service.saveWorkshopStage(actor, { ...first, expectedRevision: 2, operationId: randomUUID(),
      content: { schemaVersion: 1, draft: saved.content.draft } });
    expect(readAidtGuideMaterials((await service.get(actor, 1)).stage, 1, id)).toEqual({ people: second.value });
  });
  it("checks guide state before accepting a native stage or report confirmation", async () => {
    const { service } = fixture();
    const refs: SaveStageInput["sourceStageRevisions"] = [];
    for (let id = 1; id <= 6; id++) {
      const value = { ...input(id), sourceStageRevisions: refs.slice(-1) };
      value.content.draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, id,
        await aidtRoundDigest(aidtRoundPayload(actor.projectId, id, value.content.draft, value.sourceStageRevisions)), id === 4 || id === 5);
      await service.saveWorkshopStage(actor, value);
      refs.push({ stageId: id, revision: 1 });
    }
    const saveReport = async (markdown: string, confirm: boolean) => {
      const sixth = (await service.get(actor, 6)).stage!;
      const sources = confirm ? sixth.content.summaryReport!.sourceStageRevisions : [...refs.slice(0, 5), { stageId: 6, revision: sixth.revision }];
      return service.saveWorkshopStage(actor, { ...input(6, sixth.revision), sourceStageRevisions: sixth.sourceStageRevisions, content: {
        schemaVersion: 1, draft: sixth.content.draft, summaryReport: { markdown, sourceStageRevisions: sources,
          ...(confirm && { confirmedAtRevision: sixth.revision + 1 }) },
      } });
    };
    const markdown = AIDT_REPORT_CHAPTERS.map((name,i) => "## " + name + "\n\n本组核对的材料 " + i).join("\n\n");
    let guide = await service.guide(actor, 7);
    for (const field of AIDT_GUIDE_FIELDS[7]) {
      guide = await service.guide(actor, 7, undefined, { action: "propose", value: field.label + "的学生说明",
        operationId: randomUUID(), expectedRevision: guide.revision, fieldId: field.id });
      if (field.id === "team") {
        await saveReport(markdown, false);
        await expect(saveReport(markdown, true)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_PREREQUISITE" });
        // Rebase the shown proposal after the unrelated report draft save.
        guide = await service.guide(actor, 7, undefined, { action: "propose", value: guide.proposal!.value, fieldId: field.id,
          operationId: randomUUID(), expectedRevision: guide.revision });
      }
      guide = await service.guide(actor, 7, undefined, { action: "confirm", fieldId: field.id, operationId: randomUUID(), expectedRevision: guide.revision });
    }
    expect(guide.phase).toBe("ready");
    const incomplete = "## 项目背景\n学生的一章";
    await saveReport(incomplete, false);
    await expect(saveReport(incomplete, true)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    await saveReport(markdown, false);
    await saveReport(markdown, true);
    expect((await service.list(actor)).reportConfirmed).toBe(true);
    // Reopening the first-stage discussion relocks every downstream entry point immediately.
    await service.guide(actor, 1, undefined, { action: "propose", value: "另一组真实学生", fieldId: "people", expectedRevision: 0, operationId: randomUUID() });
    expect((await service.list(actor)).reportConfirmed).toBe(false);
    await expect(service.guide(actor, 7)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_PREREQUISITE" });
  });
  it("collects one field from each eligible Step 1 turn and keeps revision and entity scope", async () => {
    const { service, intakeTurns } = fixture();
    const entityId = randomUUID();
    const otherId = randomUUID();
    const archivedId = randomUUID();
    const stage = input();
    stage.content.draft.fields = {
      ["problemEntity:" + entityId]: JSON.stringify({ id: entityId, title: "果农", archived: false }),
      ["problemEntity:" + otherId]: JSON.stringify({ id: otherId, title: "未归档", archived: false }),
      ["problemEntity:" + archivedId]: JSON.stringify({ id: archivedId, title: "已归档", archived: true }),
    };
    await service.save(actor, stage);
    const turns = [{ body: "目标用户是谁？" }];
    intakeTurns.set(aidtEntityThreadId(actor, 1, entityId, "stage"), turns);
    const cursor = () => service.intake(actor, { entityId, stageId: 1 });
    expect(await cursor()).toEqual({ revision: 1, phase: "collecting", nextField: { id: "people", label: "目标用户" } });
    turns.push({ body: "目标用户：" + "字".repeat(651) });
    expect((await cursor()).nextField?.id).toBe("people");
    turns.push({ body: "目标用户是果农\n具体场景：采摘之后" });
    expect((await cursor()).nextField?.id).toBe("scene");
    turns.push({ body: "目标用户是果农" });
    expect((await cursor()).nextField?.id).toBe("scene");
    turns.push(
      { body: "具体场景：采摘之后" },
      { body: "遇到的问题：分拣耗时" },
      { body: "选题理由：错过当天发货时间" },
      { body: "问题来源：果农口头反馈" },
    );
    expect(await cursor()).toEqual({ revision: 1, phase: "reviewing", nextField: null });
    expect((await service.intake(actor, { entityId: otherId, stageId: 1 })).nextField?.id).toBe("people");
    await expect(service.intake(actor, { entityId: archivedId, stageId: 1 })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    await expect(service.intake({ ...actor, userId: "outsider" }, { entityId, stageId: 1 })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    await expect(service.intake({ ...actor, projectId: "project-b" }, { entityId, stageId: 1 })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
  });

  it("opens a historical interview guide only for its verified problem coordinates and an up-to-date directory", async () => {
    const { service } = fixture();
    const problemId = randomUUID(), sibling = randomUUID(), archived = randomUUID(), cardId = randomUUID();
    const title = "自习时间安排";
    const problem = { fields: { initial: title, rewrittenTheme: title, whyWorthStudying: "了解大学生课后如何学习",
      problemSources: '["guess"]', sourceDetails: "小组假设", problemReflectionConfirmed: "true" }, ideas: [], selectedIdeaId: "" };
    const confirmation = aidtRoundConfirmation(actor.projectId, 1, await aidtRoundDigest(aidtRoundPayload(actor.projectId, 1, problem, [])));
    const first = input();
    first.content.draft.fields = { ["problemEntity:" + problemId]: JSON.stringify({ id: problemId, title, archived: false }),
      ["problemDraft:" + problemId]: JSON.stringify({ ...problem.fields, roundCompletion: confirmation }),
      ["problemEntity:" + sibling]: JSON.stringify({ id: sibling, title, archived: false }),
      ["problemDraft:" + sibling]: JSON.stringify(problem.fields),
      ["problemEntity:" + archived]: JSON.stringify({ id: archived, title, archived: true }),
      ["problemDraft:" + archived]: JSON.stringify({ ...problem.fields, roundCompletion: confirmation }) };
    await service.save(actor, first);
    const latest = input(1, 1);
    latest.content.draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, 1, await aidtRoundDigest(aidtRoundPayload(actor.projectId, 1, latest.content.draft, [])));
    await service.save(actor, latest);
    let revision = 0;
    async function card(entity: string | undefined, topic: string, topicRevision: number, stageRevision: number) {
      const request = input(2, revision++);
      request.sourceStageRevisions = [{ stageId: 1, revision: stageRevision }];
      request.content.draft.fields = { ["interviewRecord:" + cardId]: JSON.stringify({ version: 1, id: cardId, code: "U01",
        problemEntityId: entity, topic, topicRevision, goal: "", original: "", adopted: "", guideConfirmed: false, consent: null }) };
      await service.save(actor, request);
      return service.guide(actor, 2, cardId);
    }
    await expect(card(problemId, title, 1, 2)).resolves.toMatchObject({ stageId: 2, phase: "collecting" });
    await expect(service.guide({ ...actor, userId: "outsider" }, 2, cardId)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    await expect(card(problemId, "另一个研究问题", 1, 2)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });
    await expect(card(sibling, title, 1, 2)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });
    await expect(card(archived, title, 1, 2)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });
    await expect(card(undefined, title, 1, 2)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });
    await expect(card(problemId, title, 99, 2)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });
    await expect(card(problemId, title, 1, 1)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });
  });

  it("requires a confirmed predecessor and collects interview evidence only after guide review", async () => {
    const { service, intakeTurns } = fixture();
    const entityId = randomUUID();
    const interview = { version: 1, id: entityId, code: "U01", topicRevision: 1, topic: "午休取餐", goal: "",
      original: "想了解什么：如何判断哪些任务能改期",
      adopted: "", guideConfirmed: false, consent: null };
    const fields = { ["interviewRecord:" + entityId]: JSON.stringify(interview) };
    await service.save(actor, { ...input(2), content: { schemaVersion: 1, draft: { fields, ideas: [], selectedIdeaId: "" } } });
    const cursor = () => service.intake(actor, { entityId, stageId: 2 });
    await expect(cursor()).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_PREREQUISITE" });
    const first = input();
    first.content.draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, 1,
      await aidtRoundDigest(aidtRoundPayload(actor.projectId, 1, first.content.draft, [])), false);
    await service.save(actor, first);

    const turns = [{ body: "想了解什么：如何判断哪些任务能改期" }];
    intakeTurns.set(aidtEntityThreadId(actor, 2, entityId, "stage"), turns);
    expect((await cursor()).nextField?.id).toBe("original");
    turns.push({ body: "访谈对象：算力园区值班主管" });
    expect((await cursor()).nextField?.id).toBe("original");
    turns.push({ body: "想了解什么：如何判断哪些任务能改期" });
    expect((await cursor()).nextField?.id).toBe("original");
    turns.push({ body: "访谈问题初稿：上次你是如何改期的？" });
    expect(await cursor()).toMatchObject({ phase: "reviewing", nextField: null });

    await service.save(actor, { ...input(2, 1), content: { schemaVersion: 1, draft: { fields: {
      ["interviewRecord:" + entityId]: JSON.stringify({ ...interview, guideConfirmed: true, adopted: "能改期的依据是什么？" }),
    }, ideas: [], selectedIdeaId: "" } } });
    expect((await cursor()).nextField?.id).toBe("quote");
    const guide = await service.guide(actor, 2, entityId);
    const prior = await service.get(actor, 2);
    await service.guideNative(actor, 2, entityId, {
      message: "原文：合成访谈记录。\n管理员：午间下课后通常有好几个人一起进来借书。",
      expectedRevision: guide.revision, expectedArtifactRevision: guide.artifactRevision,
      chatMessageId: randomUUID(), runId: randomUUID(), operationId: randomUUID(),
      interpreted: { intent: "answer", answers: [{ fieldId: "participant", value: "管理员" }],
        reply: "已记录访谈对象。", roundAction: "resumeRound" },
    });
    expect(await service.get(actor, 2)).toEqual(prior);
    turns.push({ body: "一句原话：课堂示例。\n（演示资料）" });
    expect((await cursor()).nextField?.id).toBe("quote");
    turns.push({ body: "一句原话：我需要先看交付期限。" });
    expect((await cursor()).nextField?.id).toBe("context");
    turns.push({ body: "当时情境：值班时收到改期请求。" });
    expect(await cursor()).toEqual({ revision: 2, phase: "reviewing", nextField: null });
    expect((await service.get(actor, 2)).stage?.content.draft.discoveryCards).toBeUndefined();
    expect((await service.list(actor)).items[2]?.unlocked).toBe(false);

    const savedGuide = await service.guide(actor, 2, entityId);
    const revised = await service.guideNative(actor, 2, entityId, {
      message: "追加扩展问题：交付期限改变时怎么办？",
      expectedRevision: savedGuide.revision, expectedArtifactRevision: savedGuide.artifactRevision,
      chatMessageId: randomUUID(), runId: randomUUID(), operationId: randomUUID(),
      interpreted: { intent: "clarify", answers: [], reply: "请再说明要怎么改。" },
    });
    expect(revised.proposal?.value).toBe("主要问题\n1、能改期的依据是什么？\n扩展问题\n1、交付期限改变时怎么办？");
    expect(revised.confirmed.interviewQuestions).toBe("能改期的依据是什么？");
    expect(await service.get(actor, 2)).toEqual(prior);
  });

  it("guides each Step 3 card separately and keeps confirmation tied to current saved evidence", async () => {
    const { service, intakeTurns } = fixture();
    const entityId = "persona-a";
    const cardId = randomUUID();
    const persona = { id: entityId, name: "受访果农", situation: "", behavior: "", need: "", limits: "", cardIds: [cardId], confirmed: false, archived: false };
    const definition = input(3);
    definition.sourceStageRevisions = [{ stageId: 2, revision: 1 }];

    await service.save(actor, input(1));
    const evidence = input(2);
    const material = `interviewMaterial:${cardId}:one`;
    Object.assign(evidence.content.draft.fields, {
      [`interviewRecord:${cardId}`]: JSON.stringify({
        version: 1, id: cardId, code: "U01", topicRevision: 1, topic: "分拣", goal: "如何分拣", original: "如何分拣？",
        adopted: "上一次是怎么分拣的？", guideConfirmed: true,
        consent: { observedAt: "2026-12-01T00:00:00.000Z", notes: true, photos: false, audio: true },
      }),
      [material]: JSON.stringify({ name: "U01.wav", mime: "audio/wav", artifactId: "audio", versionId: "v1", runId: "upload", sha256: "a".repeat(64), bytes: 32, projectId: actor.projectId }),
      [`interviewTranscript:${cardId}`]: JSON.stringify({ sourceKey: material, checked: true, text: "分拣耗时", locator: "01:42" }),
      [`interviewConfirmed:${cardId}`]: "true",
    });
    evidence.content.draft.discoveryCards = [{ id: cardId, participantCode: "U01", headline: "分拣耗时", headlineKind: "quote", quote: "分拣耗时", context: "采摘后", sourceRef: "U01.wav · 01:42", photoRef: "" }];
    await service.save(actor, evidence);
    const fields = definition.content.draft.fields;
    Object.assign(fields, {
      definitionEvidenceRevision: "1", definitionPrimaryEntity: "true", surpriseStatus: "none", surpriseConfirmed: "true",
      ["definitionPersona:" + entityId]: JSON.stringify(persona),
      "definitionPersona:archived": JSON.stringify({ ...persona, id: "archived", archived: true }),
      "definitionSurprise:surprise-a": JSON.stringify({ id: "surprise-a", priorBelief: "", observation: "", interpretation: "", unknowns: "", cardIds: [cardId], confirmed: false, archived: false }),
      "definitionHmw:hmw-a": JSON.stringify({ id: "hmw-a", text: "", rationale: "", cardIds: [], personaIds: [entityId], confirmed: false, archived: false }),
    });
    await service.save(actor, definition);

    const cursor = (id = entityId) => service.intake(actor, { entityId: id, stageId: 3 });
    await expect(cursor()).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_PREREQUISITE" });
    const first = input(1, 1);
    const firstDraft = first.content.draft;
    firstDraft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, 1,
      await aidtRoundDigest(aidtRoundPayload(actor.projectId, 1, firstDraft, [])), false);
    await service.save(actor, first);
    await expect(cursor("archived")).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    await expect(service.intake({ ...actor, userId: "outsider" }, { stageId: 3, entityId })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    expect(await cursor("primary-surprise")).toEqual({ revision: 1, phase: "confirmed", nextField: null });
    expect((await cursor("surprise-a")).nextField?.id).toBe("priorBelief");
    intakeTurns.set(aidtEntityThreadId(actor, 3, "surprise-a", "stage"), [{ body: "原先的判断：先分拣后发货" }]);
    expect((await cursor("surprise-a")).nextField?.id).toBe("observation");
    expect((await cursor("hmw-a")).nextField?.id).toBe("hmwText");
    intakeTurns.set(aidtEntityThreadId(actor, 3, "hmw-a", "stage"), [{ body: "HMW 问题：我们如何帮助果农按时发货？" }]);
    expect((await cursor("hmw-a")).phase).toBe("reviewing");

    const turns = [{ body: "核心需求：按时发货" }];
    intakeTurns.set(aidtEntityThreadId(actor, 3, entityId, "stage"), turns);
    expect((await cursor()).nextField?.id).toBe("personaSituation");
    turns.push({ body: "典型情境：采摘后分拣\n用户行为：用手工挑选" });
    expect((await cursor()).nextField?.id).toBe("personaBehavior");
    turns.push({ body: "用户行为：用手工挑选" }, { body: "核心需求：按时发货" });
    expect(await cursor()).toEqual({ revision: 1, phase: "reviewing", nextField: null });
    expect(JSON.parse((await service.get(actor, 3)).stage!.content.draft.fields["definitionPersona:" + entityId]!).situation).toBe("");
    expect((await service.list(actor)).items[3]?.unlocked).toBe(false);

    const savePersona = (expectedRevision: number, cardIds: string[]) => service.save(actor, {
      ...definition, expectedRevision, operationId: randomUUID(), content: { schemaVersion: 1, draft: { ...definition.content.draft, fields: {
        ...fields, ["definitionPersona:" + entityId]: JSON.stringify({ ...persona, situation: "采摘后", behavior: "手工挑选", need: "按时发货", cardIds, confirmed: true }),
      } } },
    });
    await savePersona(1, ["missing-card"]);
    expect((await cursor()).phase).toBe("reviewing");
    await savePersona(2, [cardId]);
    expect((await cursor()).phase).toBe("confirmed");

    await service.save(actor, { ...evidence, operationId: randomUUID(), expectedRevision: 1 });
    await expect(cursor()).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });
    expect(operations.reconcileEntity.in.safeParse({ stageId: 3, entityId, projectId: actor.projectId }).success).toBe(false);
  });

  it("shares countdown control between members of one card and isolates other cards and groups", async () => {
    const { service, setState } = fixture();
    const teammate = { ...actor, userId: "student-b" };
    const otherGroup = { ...actor, projectId: "project-b" };
    for (const member of [actor, otherGroup]) {
      const draft = { ...input(2), projectId: member.projectId };
      for (const id of ["first", "second"]) {
        draft.content.draft.fields["interviewRecord:" + id] = JSON.stringify({ id, code: "U01" });
      }
      await service.save(member, draft);
    }
    await service.cardTimer(actor, 2, "first", { action: "start", durationMs: 60_000 });
    expect((await service.cardTimer(teammate, 2, "first")).timer?.endsAtMs).toBe(61_000);
    expect((await service.cardTimer(teammate, 2, "second")).timer).toBeNull();
    expect((await service.cardTimer(otherGroup, 2, "first")).timer).toBeNull();
    await service.cardTimer(teammate, 2, "first", { action: "pause" });
    await Promise.all([actor, teammate].map(member =>
      service.cardTimer(member, 2, "first", { action: "add", durationMs: 60_000 })));
    expect((await service.cardTimer(actor, 2, "first")).timer).toEqual({ endsAtMs: null, remainingMs: 180_000 });
    await service.cardTimer(teammate, 2, "first", { action: "resume" });
    expect((await service.cardTimer(actor, 2, "first")).timer?.endsAtMs).toBe(181_000);
    await service.cardTimer(teammate, 2, "first", { action: "close" });
    expect((await service.cardTimer(actor, 2, "first")).timer).toBeNull();
    await expect(service.cardTimer({ ...actor, userId: "admin" }, 2, "first")).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    await expect(service.cardTimer(actor, 2, "missing")).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    setState({ status: "archived" });
    await expect(service.cardTimer(actor, 2, "first", { action: "start", durationMs: 60_000 })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_READONLY" });
  });
  it("defaults off with no storage touched",async()=>{const f=fixture();f.fail();await expect(new AidtStagesService(f.repo).get(actor,1)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_NOT_FOUND"});});
  it("stores complete student draft and discovery cards, shared by another member",async()=>{const f=fixture();const v=input(2);v.content.draft.discoveryCards=[{id:"d1",participantCode:"P1",headline:"学生概括",headlineKind:"student-summary",context:"情境",quote:"",sourceRef:"缺口待补",photoRef:""}];await f.service.save(actor,v);expect((await f.service.get({...actor,userId:"student-b"},2)).stage).toMatchObject({revision:1,updatedBy:"student-a",content:v.content});expect(f.records).toHaveLength(1);});
  it("binds ten saved interviews exactly once and retains bindings across actors and renames", async () => {
    const f = fixture();
    const saved = input(2);
    const ids = Array.from({ length: 10 }, () => randomUUID());
    ids.forEach((id, index) => {
      saved.content.draft.fields["interviewRecord:" + id] = JSON.stringify({ version: 1, id, code: "U" + (index + 1) });
    });
    await f.service.save(actor, saved);
    const open = (entityId: string, who = actor) => f.service.entityThread(who, { stageId: 2, entityId, purpose: "stage" });
    const bindings = await Promise.all(ids.map(async id => {
      const [left, right] = await Promise.all([open(id), open(id, { ...actor, userId: "student-b" })]);
      expect(left).toEqual(right);
      return left.threadId;
    }));
    expect(new Set(bindings).size).toBe(10);
    expect(f.entityThreads.size).toBe(10);

    const changed = input(2, 1);
    changed.content.draft.fields = { ...saved.content.draft.fields };
    changed.content.draft.fields["interviewRecord:" + ids[0]!] = JSON.stringify({ version: 1, id: ids[0], code: "U01", displayName: "小林" });
    changed.content.draft.fields["interviewArchived:" + ids[1]!] = "true";
    await f.service.save(actor, changed);
    expect(await open(ids[0]!)).toEqual({ threadId: bindings[0] });
    expect(f.entityThreads.get(bindings[0]!)).toBe("U01 · 小林");
    await expect(open(ids[1]!)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    await expect(open("absent")).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    await expect(open(ids[0]!, { ...actor, userId: "outsider" })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    expect(f.entityThreads.size).toBe(10);
  });
  it("projects only the selected interview fields and withholds unrelated evidence from Skill context", async () => {
    const { service } = fixture();
    const draft = input(2);
    draft.content.draft.fields = {
      "interviewRecord:first": JSON.stringify({ id: "first", code: "U01", original: "原始问题", consent: { notes: true } }),
      "interviewRecord:next": JSON.stringify({ id: "next", code: "U02", original: "另一个人的问题" }),
      "interviewTranscript:first": "需要单独授权的材料",
      guide: "归属不明的历史提纲",
    };
    const { stage } = await service.save(actor, draft);
    expect(aidtSavedEntityContext(stage, "first")).toEqual({
      entityId: "first", fields: { code: "U01", original: "原始问题" }, finding: undefined, checkedExcerpt: undefined,
      activity: { researchKind: "interview", researchKindLabel: "访谈记录", status: "学生访谈记录；区分受访者陈述与学生解释，材料仍须核对。" },
    });
  });
  it("summary has all six stages, missing stages remain revision zero",async()=>{const f=fixture();const out=await f.service.list(actor);expect(out.items).toHaveLength(6);expect(out.items.every(r=>r.revision===0&&r.updatedAt===null)).toBe(true);});
  it("unlocks the next stage only while the persisted confirmation matches", async () => {
    const { service } = fixture();
    const first = input();
    const draft = first.content.draft;
    const digest = await aidtRoundDigest(aidtRoundPayload(actor.projectId, 1, draft, []));
    draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, 1, digest);
    await service.save(actor, first);
    const confirmed = (await service.list(actor)).items;
    expect(confirmed[0]).toMatchObject({ confirmed: true, unlocked: true });
    expect(confirmed[1]).toMatchObject({ confirmed: false, unlocked: true });
    expect(confirmed[2]).toMatchObject({ confirmed: false, unlocked: false });

    const changed = input(1, 1);
    changed.content.draft.fields = { ...draft.fields, initial: "修订后的想法" };
    await service.save(actor, changed);
    const stale = (await service.list(actor)).items;
    expect(stale[0]).toMatchObject({ confirmed: false, unlocked: true });
    expect(stale[1]).toMatchObject({ confirmed: false, unlocked: false });
  });
  it("invalidates a downstream confirmation pinned to a superseded revision", async () => {
    const { service } = fixture();
    async function saveConfirmed(stageId: number, revision: number, sourceStageRevisions: SaveStageInput["sourceStageRevisions"] = []) {
      const value = { ...input(stageId, revision), sourceStageRevisions };
      const draft = value.content.draft;
      const digest = await aidtRoundDigest(aidtRoundPayload(actor.projectId, stageId, draft, sourceStageRevisions));
      draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, stageId, digest);
      await service.save(actor, value);
    }
    await saveConfirmed(1, 0);
    await saveConfirmed(2, 0, [{ stageId: 1, revision: 1 }]);
    expect((await service.list(actor)).items[2]).toMatchObject({ unlocked: true });
    await saveConfirmed(1, 1);
    const result = (await service.list(actor)).items;
    expect(result[0]).toMatchObject({ confirmed: true });
    expect(result[1]).toMatchObject({ confirmed: false, unlocked: true });
    expect(result[2]).toMatchObject({ unlocked: false });
  });
  it("marks a legacy downstream confirmation locked until its predecessors are confirmed", async () => {
    const { service } = fixture();
    const second = input(2);
    const draft = second.content.draft;
    const digest = await aidtRoundDigest(aidtRoundPayload(actor.projectId, 2, draft, []));
    draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, 2, digest);
    await service.save(actor, second);

    const result = await service.list(actor);
    expect(result.items[0]).toMatchObject({ confirmed: false, unlocked: true });
    expect(result.items[1]).toMatchObject({ confirmed: false, unlocked: false });
    expect(result.reportUnlocked).toBe(false);
    expect((await service.get(actor, 2)).stage?.content.draft).toEqual(draft);
  });
  it("rejects out-of-order workshop writes and requires the confirmed previous revision", async () => {
    const { service, records } = fixture();
    const second = input(2);
    await expect(service.saveWorkshopStage(actor, second)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_PREREQUISITE" });
    const first = input();
    const draft = first.content.draft;
    const digest = await aidtRoundDigest(aidtRoundPayload(actor.projectId, 1, draft, []));
    draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, 1, digest);
    await service.saveWorkshopStage(actor, first);
    await expect(service.saveWorkshopStage(actor, second)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });
    expect(records).toHaveLength(1);
    const valid = { ...second, sourceStageRevisions: [{ stageId: 1, revision: 1 }] };
    expect((await service.saveWorkshopStage(actor, valid)).stage.sourceStageRevisions).toEqual(valid.sourceStageRevisions);
    expect((await service.saveWorkshopStage(actor, valid)).replayed).toBe(true);
  });

  it("reports require all six current sources and can be confirmed after saving the draft", async () => {
    const { service } = fixture();
    const refs: SaveStageInput["sourceStageRevisions"] = [];
    let sixth = input(6);
    for (let id = 1; id <= 6; id++) {
      const value = { ...input(id), sourceStageRevisions: refs.slice(-1) };
      const draft = value.content.draft;
      const digest = await aidtRoundDigest(aidtRoundPayload(actor.projectId, id, draft, value.sourceStageRevisions));
      draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, id, digest, id === 4 || id === 5);
      await service.saveWorkshopStage(actor, value);
      refs.push({ stageId: id, revision: 1 });
      if (id === 6) sixth = value;
    }
    const report = { markdown: "# 项目报告", sourceStageRevisions: refs };
    const draft = { ...sixth, expectedRevision: 1, operationId: randomUUID() };
    await expect(service.saveWorkshopStage(actor, {
      ...draft, content: { ...draft.content, summaryReport: { ...report, sourceStageRevisions: refs.slice(0, 5) } },
    })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });
    await expect(service.saveWorkshopStage(actor, {
      ...draft, content: { ...draft.content, summaryReport: report, draft: {
        ...draft.content.draft, fields: { initial: "不能与报告一起覆盖第六步" },
      } },
    })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    await service.saveWorkshopStage(actor, { ...draft, content: { ...draft.content, summaryReport: report } });
    const confirmed = await service.saveWorkshopStage(actor, {
      ...draft, expectedRevision: 2, operationId: randomUUID(),
      content: { ...draft.content, summaryReport: { ...report, confirmedAtRevision: 3 } },
    });
    expect(confirmed.stage.content.summaryReport?.confirmedAtRevision).toBe(3);
    const stageEdit = await service.saveWorkshopStage(actor, {
      ...draft, expectedRevision: 3, operationId: randomUUID(),
      content: { ...draft.content, draft: {
        ...draft.content.draft, fields: { initial: "第六步的记录已更新" },
      } },
    });
    expect(stageEdit.stage.content.summaryReport).toEqual(confirmed.stage.content.summaryReport);
  });

  it("stale revision returns authorized current and preserves prior record",async()=>{const f=fixture();await f.service.save(actor,input());await expect(f.service.save(actor,input())).rejects.toMatchObject({reasonCode:"AIDT_STAGE_REVISION_CONFLICT",current:{revision:1}});expect(f.records).toHaveLength(1);});
  it("serializes simultaneous base-zero writers, exactly one succeeds",async()=>{const f=fixture();const out=await Promise.allSettled([f.service.save(actor,input()),f.service.save({...actor,userId:"student-b"},input())]);expect(out.filter(r=>r.status==="fulfilled")).toHaveLength(1);expect(f.records).toHaveLength(1);});
  it("replays the original revision even after a newer save",async()=>{const f=fixture();const first=input();const saved=await f.service.save(actor,first);await f.service.save(actor,input(1,1));expect(await f.service.save(actor,first)).toEqual({...saved,replayed:true});expect(f.records).toHaveLength(2);});
  it("same actor operation id with other content or stage conflicts",async()=>{const f=fixture();const v=input();await f.service.save(actor,v);await expect(f.service.save(actor,{...v,stageId:2})).rejects.toMatchObject({reasonCode:"AIDT_STAGE_OPERATION_CONFLICT"});});
  it("other actor can use same operation id independently",async()=>{const f=fixture();const v=input();await f.service.save(actor,v);await f.service.save({...actor,userId:"student-b"},{...v,expectedRevision:1});expect(f.records).toHaveLength(2);});
  it.each(["admin","outsider"])("%s without actual project membership cannot read",async userId=>{await expect(fixture().service.get({...actor,userId},1)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_NOT_FOUND"});});
  it("revoked member cannot replay an earlier accepted operation",async()=>{const f=fixture();const v=input();await f.service.save(actor,v);f.members.delete(actor.userId);await expect(f.service.save(actor,v)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_NOT_FOUND"});});
  it.each([{status:"archived"},{orgStatus:"disabled"}])("lifecycle read-only is checked again for retries",async state=>{const f=fixture();const v=input();await f.service.save(actor,v);f.setState(state);await expect(f.service.save(actor,v)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_READONLY"});expect((await f.service.get(actor,1)).stage?.revision).toBe(1);});
  it("non AIDT project and cross project return same inaccessible response",async()=>{const f=fixture();f.setState({aidt:false});await expect(f.service.get(actor,1)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_NOT_FOUND"});await expect(f.service.get({...actor,projectId:"other"},1)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_NOT_FOUND"});});
  it("cross tenant cannot see stage",async()=>{await expect(fixture().service.get({...actor,orgId:toOrgId("org-b")},1)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_NOT_FOUND"});});
  it("validates explicit earlier revision sources, never creates missing material",async()=>{const f=fixture();const v=input(2);v.sourceStageRevisions=[{stageId:1,revision:1}];await expect(f.service.save(actor,v)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_INVALID"});await f.service.save(actor,input());await expect(f.service.save(actor,v)).resolves.toMatchObject({stage:{sourceStageRevisions:v.sourceStageRevisions}});});
  it("pins the actual selected HMW at the authorized historical stage-3 revision", async () => {
    const f = fixture();
    const definition = input(3);
    definition.content.draft.fields = { definitionHmwId: "h-1", hmw: "我们如何理解校园菜单？" };
    await f.service.save(actor, definition);
    const newer = input(3, 1);
    newer.content.draft.fields = { definitionHmwId: "h-2", hmw: "我们如何比较口味？" };
    await f.service.save(actor, newer);
    const ideate = input(4);
    const hmw = { id: "h-1", text: "我们如何理解校园菜单？", revision: 1 };
    ideate.content.draft.fields.ideaHmwSource = JSON.stringify(hmw);
    await expect(f.service.save(actor, ideate)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    ideate.sourceStageRevisions = [{ stageId: 3, revision: 1 }];
    ideate.content.draft.fields.ideaHmwSource = JSON.stringify({ ...hmw, id: "h-2" });
    await expect(f.service.save(actor, ideate)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    ideate.content.draft.fields.ideaHmwSource = JSON.stringify({ ...hmw, text: "篡改文字" });
    await expect(f.service.save(actor, ideate)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    ideate.content.draft.fields.ideaHmwSource = JSON.stringify(hmw);
    const saved = await f.service.save(actor, ideate);
    expect(saved.stage.sourceStageRevisions).toEqual([{ stageId: 3, revision: 1 }]);
  });
  it("pins a chosen confirmed HMW to an independently scoped brainstorming session", async () => {
    const f = fixture();
    const definition = input(3);
    definition.content.draft.fields = {
      definitionHmwId: "one", hmw: "当前选中的 HMW",
      "definitionHmw:two": JSON.stringify({ id: "two", text: "另一个确认的 HMW", confirmed: true, archived: false }),
    };
    await f.service.save(actor, definition);
    const ideate = input(4);
    const id = "brainstorm-a";
    const source = { id: "two", revision: 1, text: "另一个确认的 HMW" };
    const key = "ideaBrainstorm:" + id;
    const session = { id, source, method: "reverse", count: 5, candidates: [] };
    ideate.content.draft.fields[key] = JSON.stringify({ ...session, source: { ...source, text: "篡改原文" } });
    await expect(f.service.save(actor, ideate)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    ideate.content.draft.fields[key] = JSON.stringify(session);
    const { stage } = await f.service.save(actor, ideate);
    const first = await f.service.entityThread(actor, { stageId: 4, entityId: id, purpose: "stage" });
    const peer = await f.service.entityThread({ ...actor, userId: "student-b" }, { stageId: 4, entityId: id, purpose: "stage" });
    expect(first).toEqual(peer);
    expect(aidtSavedEntityContext(stage, id)).toMatchObject({ entityId: id, brainstorm: { method: "逆向思考", hmw: source } });
    const changed = input(4, 1);
    changed.content.draft.fields[key] = JSON.stringify({ ...session, method: "free" });
    await expect(f.service.save(actor, changed)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    const selected = input(4, 1);
    selected.sourceStageRevisions = [{ stageId: 3, revision: 1 }];
    selected.content.draft.fields[key] = JSON.stringify({ ...session, candidates: ["idea-a"] });
    selected.content.draft.fields.ideaHmwSource = JSON.stringify(source);
    selected.content.draft.fields.ideaHandoffIds = JSON.stringify(["idea-a"]);
    selected.content.draft.fields.ideaBrainstormHandoff = JSON.stringify({ sessionId: id, ids: ["idea-a"] });
    selected.content.draft.ideas = [{ id: "idea-a", title: "价格标牌", description: "分别列出价格及样式。" }];
    await expect(f.service.save(actor, selected)).resolves.toMatchObject({ stage: { revision: 2 } });
  });

  it.each([true, false])("advances guided brainstorming one action at a time and starts a new HMW round (old output confirmed: %s)", async (oldOutputConfirmed) => {
    const test = fixture();
    const { service, repo, intakeTurns } = test;
    const id = "brainstorm-guided";
    const key = "ideaBrainstorm:" + id;
    const source = { id: "hmw-1", revision: 1, text: "我们如何帮助果农按时发货？" };
    const session = { id, source, method: "crazy8s-scamper", count: 5, candidates: [], guided: { phase: "sketching", variants: [] } };
    const sketch = { id: "sketch-a", title: "分拣路线", description: "把分拣路线画在作业区。" };
    const variant = { id: "variant-a", title: "分拣与交接", description: "结合分拣路线和交接便签。" };
    const start = input(4);
    start.sourceStageRevisions = [{ stageId: 3, revision: 1 }];
    start.content.draft.fields[key] = JSON.stringify(session);
    await expect(service.save(actor, start)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_PREREQUISITE" });

    const mark = async (stage: SaveStageInput) => {
      const draft = stage.content.draft;
      draft.fields.roundCompletion = aidtRoundConfirmation(actor.projectId, stage.stageId,
        await aidtRoundDigest(aidtRoundPayload(actor.projectId, stage.stageId, draft, stage.sourceStageRevisions)), false);
      await service.save(actor, stage);
    };
    await mark(input(1));
    await mark(input(2));
    const define = input(3);
    Object.assign(define.content.draft.fields, {
      definitionEvidenceRevision: "1", definitionHmwId: source.id, hmw: source.text, surpriseConfirmed: "true", surpriseStatus: "none",
      "definitionPersona:persona-1": JSON.stringify({ id: "persona-1", name: "果农", situation: "采摘后", behavior: "分拣", need: "按时发货", limits: "", cardIds: ["finding1"], confirmed: true, archived: false }),
      [`definitionHmw:${source.id}`]: JSON.stringify({ id: source.id, text: source.text, rationale: "按时发货", cardIds: [], personaIds: ["persona-1"], confirmed: true, archived: false }),
    });
    await service.save(actor, define);
    const save = (expectedRevision: number, draft: AidtUiStageDraft) => service.save(actor, {
      ...start, operationId: randomUUID(), expectedRevision, content: StageContent.parse({ schemaVersion: 1, draft }),
    });
    const current = async () => (await service.get(actor, 4)).stage!;
    const action = async (value: Parameters<typeof applyAidtGuidedBrainstormAction>[2]) => {
      const stage = await current();
      const draft = stage.content.draft;
      const changed = applyAidtGuidedBrainstormAction(draft, id, value);
      expect(changed).not.toBe(draft);
      return save(stage.revision, changed);
    };
    let { stage } = await save(0, start.content.draft);
    const cursor = () => service.intake(actor, { stageId: 4, entityId: id });
    expect(await cursor()).toMatchObject({ phase: "reviewing", nextField: null });
    await expect(action({ kind: "share" })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    await expect(service.cardTimer(actor, 4, id, { action: "start", durationMs: 60_000 }))
      .rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    await service.cardTimer(actor, 4, id, { action: "start", durationMs: 480_000 });
    ({ stage } = await action({ kind: "share" }));
    const turns = [
      { body: "改造点子：先组合两种做法", stageRevision: stage.revision },
      { body: AIDT_CANDIDATE_ACTIONS.ideation + "\n速写点子：请先给候选", stageRevision: stage.revision },
    ];
    intakeTurns.set(aidtEntityThreadId(actor, 4, id, "stage"), turns);
    expect((await cursor()).nextField?.id).toBe("sketchIdea");
    const forged = { ...stage.content.draft, fields: { ...stage.content.draft.fields, [key]: JSON.stringify({
      ...session, candidates: [sketch.id, variant.id], guided: { phase: "selecting", seedIdeaId: sketch.id, dimension: "C", variants: [{ ideaId: variant.id, dimension: "C" }] },
    }) }, ideas: [sketch, variant] };
    await expect(save(stage.revision, forged)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    turns.push({ body: "速写点子：分拣路线｜把分拣路线画在作业区。", stageRevision: stage.revision });
    expect((await cursor()).phase).toBe("reviewing");
    ({ stage } = await action({ kind: "record-sketch", idea: sketch }));
    expect((await cursor()).nextField?.id).toBe("sketchIdea");
    expect(confirmAidtBrainstormSelection(stage.content.draft, id, [sketch.id])).toBe(stage.content.draft);
    ({ stage } = await action({ kind: "choose-seed", ideaId: sketch.id }));
    expect((await cursor()).nextField).toBeNull();
    await expect(save(stage.revision, {
      ...stage.content.draft,
      fields: { ...stage.content.draft.fields, ideaArchivedIds: JSON.stringify([sketch.id]) },
    })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    ({ stage } = await action({ kind: "choose-dimension", dimension: "C" }));
    expect((await cursor()).nextField?.id).toBe("scamperIdea");
    ({ stage } = await action({ kind: "record-variant", idea: variant }));
    ({ stage } = await action({ kind: "finish-variants" }));
    expect(readAidtBrainstorm(stage.content.draft.fields, id)?.guided).toEqual({ phase: "selecting", seedIdeaId: sketch.id, dimension: "C", variants: [{ ideaId: variant.id, dimension: "C" }] });
    expect(confirmAidtBrainstormSelection(stage.content.draft, id, [sketch.id, variant.id])).toBe(stage.content.draft);
    ({ stage } = await save(stage.revision, {
      ...stage.content.draft,
      fields: { ...stage.content.draft.fields, ideaArchivedIds: JSON.stringify([sketch.id]) },
    }));
    ({ stage } = await save(stage.revision, confirmAidtBrainstormSelection(stage.content.draft, id, [variant.id])));
    expect((await service.list(actor)).items[4]?.unlocked).toBe(false);
    expect((await cursor()).phase).toBe("reviewing");
    const { state: nativeGuide, fields } = await service.guideNativeContext(actor, 4, id);
    expect(nativeGuide.revision).toBe(0);
    expect(fields.find(field => field.id === "selectedIdea")?.choices).toEqual({ [variant.title]: variant.title });
    expect(fields.find(field => field.id === "dimension")?.choices).toHaveProperty("C");
    expect((await current()).revision).toBe(stage.revision);
    const chosen = stage.content.draft;
    const selectedIds = [variant.id];
    expect(confirmAidtBrainstormCompletion(chosen, id, selectedIds, actor.projectId)).toBe(chosen);
    const completionKey = aidtBrainstormRoundCompletionKey(id);
    if (oldOutputConfirmed) {
      const ready = confirmAidtIdeaFromChat({
        ...chosen,
        fields: { ...chosen.fields, [`ideaFile:${variant.id}`]: JSON.stringify({
          projectId: actor.projectId, runId: "run1", artifactId: "asset1", versionId: "v1",
          name: "点子示意.png", mime: "image/png", sha256: "a".repeat(64), bytes: 4096,
        }) },
      }, variant.id, "结合分拣路线和交接便签。把交接时间与路线一起展示。");
      const classified = confirmAidtBrainstormClassification(ready, id, selectedIds, {
        ideaClassificationTags: JSON.stringify({ [variant.id]: ["easy"] }),
        ideaClassificationReasons: JSON.stringify({ [variant.id]: "已有交接便签可复用" }),
        ideaClassificationConfirmed: "true",
      });
      ({ stage } = await save(stage.revision, classified));
      const complete = confirmAidtBrainstormCompletion(stage.content.draft, id, selectedIds, actor.projectId);
      expect(complete).not.toBe(stage.content.draft);
      const snapshot = JSON.parse(complete.fields[completionKey]!);
      expect(snapshot.sheets.map((sheet: { id: string }) => sheet.id)).toEqual(selectedIds);
      await expect(save(stage.revision, {
        ...complete, fields: { ...complete.fields, [completionKey]: JSON.stringify({ ...snapshot, title: "未经过确认的覆盖" }) },
      })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
      const { [completionKey]: _unused, ...withoutSnapshot } = complete.fields;
      ({ stage } = await save(stage.revision, { ...complete, fields: withoutSnapshot }));
      expect((await service.list(actor)).items[4]?.unlocked).toBe(false);
      const confirmed = confirmAidtBrainstormCompletion(stage.content.draft, id, selectedIds, actor.projectId);
      ({ stage } = await save(stage.revision, confirmed));
      expect(await cursor()).toMatchObject({ phase: "confirmed", nextField: null });
    }
    if (oldOutputConfirmed) {
      // An actual completed checkpoint survives a later round's HMW change and history metadata edits.
      const confirmed = Object.fromEntries(AIDT_GUIDE_FIELDS[4].map(field=>[field.id,field.label+"的学生说明"]));
      await repo.inProject(actor,tx=>tx.guide!.append(4,id,{revision:14,sourceKey:"[[1,1],[2,1],[3,1]]",confirmed,proposal:null},randomUUID(),"fixture"));
    }
    const oldOutput = stage.content.draft.fields;
    expect(Boolean(oldOutput[completionKey])).toBe(oldOutputConfirmed);
    expect((await service.list(actor)).items[4]?.unlocked).toBe(oldOutputConfirmed);
    if (oldOutputConfirmed) await verifyGuidedPrototype(test, stage, id, variant.id);

    const revisedSource = { id: "hmw-2", revision: 2, text: "我们如何帮助果农约定新的发货时段？" };
    const revisedDefinition = input(3, 1);
    revisedDefinition.content.draft.fields = {
      ...define.content.draft.fields, definitionHmwId: revisedSource.id, hmw: revisedSource.text,
      [`definitionHmw:${revisedSource.id}`]: JSON.stringify({ id: revisedSource.id, text: revisedSource.text, rationale: "约定发货时段", cardIds: [], personaIds: ["persona-1"], confirmed: true, archived: false }),
    };
    await service.save(actor, revisedDefinition);
    expect((await service.list(actor)).items[4]?.unlocked).toBe(false);

    const latestRefs = [{ stageId: 3, revision: revisedSource.revision }];
    const persist = (draft: AidtUiStageDraft, sourceStageRevisions = latestRefs) => service.saveWorkshopStage(actor, {
      ...start, operationId: randomUUID(), expectedRevision: stage.revision, sourceStageRevisions,
      content: StageContent.parse({ schemaVersion: 1, draft }),
    });
    let savedDraft = stage.content.draft;
    const historical = readAidtBrainstorm(savedDraft.fields, id)!;
    await expect(persist({ ...savedDraft, ideas: savedDraft.ideas.map(idea => idea.id === variant.id
      ? { ...idea, description: "旧场次不能写入新的点子描述。" } : idea) }))
      .rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });
    ({ stage } = await persist({ ...savedDraft, fields: { ...savedDraft.fields,
      [key]: JSON.stringify({ ...historical, title: "原始发货场次" }), [`cardTags:${id}`]: JSON.stringify(["历史命题"]),
    } }, stage.sourceStageRevisions));
    expect(readAidtBrainstorm(stage.content.draft.fields, id)?.title).toBe("原始发货场次");
    expect((await service.list(actor)).items[4]?.unlocked).toBe(false);
    await expect(service.cardTimer(actor, 4, id, { action: "pause" }))
      .rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });

    savedDraft = stage.content.draft;
    const newId = "brainstorm-revised";
    const proposed = { ...savedDraft, fields: { ...savedDraft.fields,
      [`ideaBrainstorm:${newId}`]: JSON.stringify({ ...session, id: newId, source: revisedSource }),
    } };
    await expect(persist(proposed, stage.sourceStageRevisions)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });
    await expect(persist({ ...proposed, fields: { ...proposed.fields, ideaSheetIds: "[]" } }))
      .rejects.toMatchObject({ reasonCode: "AIDT_STAGE_SOURCE_STALE" });
    ({ stage } = await persist(proposed));
    expect(stage.sourceStageRevisions).toEqual(latestRefs);
    expect(stage.content.draft.fields.ideaHmwSource).toBe(oldOutput.ideaHmwSource);
    expect(stage.content.draft.fields.ideaHandoffIds).toBe(oldOutput.ideaHandoffIds);
    expect(stage.content.draft.fields[completionKey]).toBe(oldOutput[completionKey]);
    expect((await service.list(actor)).items[4]?.unlocked).toBe(false);
    await expect(service.intake(actor, { stageId: 4, entityId: newId }))
      .resolves.toMatchObject({ phase: "reviewing", nextField: null });
    await service.cardTimer(actor, 4, newId, { action: "start", durationMs: 480_000 });
    const sharing = applyAidtGuidedBrainstormAction(stage.content.draft, newId, { kind: "share" });
    ({ stage } = await persist(sharing));
    await expect(service.intake(actor, { stageId: 4, entityId: newId }))
      .resolves.toMatchObject({ phase: "collecting", nextField: { id: "sketchIdea" } });

    savedDraft = stage.content.draft;
    ({ stage } = await persist({ ...savedDraft, fields: { ...savedDraft.fields,
      [key]: JSON.stringify({ ...readAidtBrainstorm(savedDraft.fields, id)!, archived: true }),
    } }, stage.sourceStageRevisions));
    expect(readAidtBrainstorm(stage.content.draft.fields, id)?.archived).toBe(true);
    expect(stage.content.draft.fields[completionKey]).toBe(oldOutput[completionKey]);
    expect((await service.list(actor)).items[4]?.unlocked).toBe(false);
  });
  it("validates each idea against its own confirmed HMW at the pinned historical revision", async () => {
    const f = fixture();
    const first = { id: "selected", text: "如何选口味？", revision: 1 };
    const other = { id: "other", text: "如何知晓等候时间？", revision: 1 };
    const definition = input(3);
    definition.content.draft.fields = { definitionHmwId: first.id, hmw: first.text };
    for (const hmw of [first, other]) {
      definition.content.draft.fields["definitionHmw:" + hmw.id] = JSON.stringify({ ...hmw, confirmed: true, archived: false });
    }
    await f.service.save(actor, definition);
    const changed = input(3, 1);
    changed.content.draft.fields["definitionHmw:other"] = JSON.stringify({ ...other, confirmed: true, archived: true });
    await f.service.save(actor, changed);
    const ideas = input(4);
    ideas.sourceStageRevisions = [{ stageId: 3, revision: 1 }];
    ideas.content.draft.ideas = [{ id: "a", title: "点子 A", description: "" }, { id: "b", title: "点子 B", description: "" }];
    ideas.content.draft.fields = { ideaHmwSource: JSON.stringify(other), "ideaHmwSource:a": JSON.stringify(first) };
    const fields = ideas.content.draft.fields;
    for (const bad of [{ ...other, revision: 2 }, { ...other, text: "篡改" }, { ...other, id: "missing" }]) {
      fields["ideaHmwSource:b"] = JSON.stringify(bad);
      await expect(f.service.save(actor, ideas)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    }
    fields["ideaHmwSource:b"] = JSON.stringify(other);
    fields["ideaHmwSource:unknown"] = JSON.stringify(first);
    await expect(f.service.save(actor, ideas)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    delete fields["ideaHmwSource:unknown"];
    await expect(f.service.save(actor, ideas)).resolves.toMatchObject({ stage: { content: { draft: { fields } } } });
  });
  it("history is immutable and paginates descending without overlap",async()=>{const f=fixture();for(let n=0;n<3;n++)await f.service.save(actor,input(1,n));const page=await f.service.history(actor,1,undefined,2);expect(page.items.map(r=>r.revision)).toEqual([3,2]);expect(page.nextBeforeRevision).toBe(2);expect((await f.service.history(actor,1,page.nextBeforeRevision!,2)).items.map(r=>r.revision)).toEqual([1]);});
  it("writes the last PostgreSQL integer revision and rejects another append before storage",async()=>{
    const f=fixture(),max=2147483647,prior=input(1,max-2);
    const stage={projectId:actor.projectId,stageId:1,revision:max-1,content:prior.content,sourceStageRevisions:[],updatedBy:actor.userId,updatedAt:new Date().toISOString()};
    f.records.push({stage,requestKey:"synthetic-boundary-fixture",operationId:prior.operationId,actor:actor.userId});
    expect((await f.service.save(actor,input(1,max-1))).stage.revision).toBe(max);
    const storage=vi.spyOn(f.repo,"inProject");
    expect(()=>f.service.save(actor,input(1,max))).toThrowError("AIDT_STAGE_INVALID");
    expect(storage).not.toHaveBeenCalled();expect(f.records).toHaveLength(2);
  });
  it("rejects out-of-range history, draft sources and report sources before any storage",()=>{
    const f=fixture(),storage=vi.spyOn(f.repo,"inProject"),revision=2147483648;
    expect(()=>f.service.history(actor,1,revision)).toThrowError("AIDT_STAGE_INVALID");
    expect(()=>f.service.save(actor,{...input(2),sourceStageRevisions:[{stageId:1,revision}]})).toThrowError("AIDT_STAGE_INVALID");
    const report=input(6);report.content.summaryReport={markdown:"学生报告",sourceStageRevisions:[{stageId:1,revision}]};
    expect(()=>f.service.save(actor,report)).toThrowError("AIDT_STAGE_INVALID");
    expect(storage).not.toHaveBeenCalled();expect(f.records).toHaveLength(0);
  });
  it("accepts an authorized sent project image reference, rejects unverifiable private references",async()=>{const f=fixture();const v=input(4);v.content.draft.ideas=[{id:"i",title:"点子",description:"说明",imageAttachment:{attachmentId:"private-or-other-project",threadId:"plenary",name:"photo.png"}}];await expect(f.service.save(actor,v)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_INVALID"});v.content.draft.ideas[0]!.imageAttachment!.attachmentId="sent-image";expect((await f.service.save(actor,v)).stage.content.draft.ideas[0]!.imageAttachment).toEqual(v.content.draft.ideas[0]!.imageAttachment);});
  it("restores an authorized discovery-card photo reference without changing evidence status",async()=>{const f=fixture();const v=input(2);v.content.draft.discoveryCards=[{id:"p1",participantCode:"P1",headline:"学生概括",headlineKind:"student-summary",context:"待核对",quote:"",sourceRef:"",photoRef:"",photoAttachment:{attachmentId:"sent-image",threadId:"plenary",name:"photo.png"}}];await f.service.save(actor,v);expect((await f.service.get({...actor,userId:"student-b"},2)).stage?.content.draft.discoveryCards).toEqual(v.content.draft.discoveryCards);});
  it.each([{attachmentId:"other-project-image",threadId:"plenary",name:"photo.png"},{attachmentId:"sent-image",threadId:"private-thread",name:"photo.png"},{attachmentId:"sent-image",threadId:"plenary",name:"forged.png"}])("rejects non-shared discovery-card photo reference %o",async photoAttachment=>{const f=fixture();const v=input(2);v.content.draft.discoveryCards=[{id:"p1",participantCode:"P1",headline:"",headlineKind:"quote",context:"",quote:"",sourceRef:"",photoRef:"",photoAttachment}];await expect(f.service.save(actor,v)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_INVALID"});expect(f.records).toHaveLength(0);});
  it("saves one editable stage-six report with actual source history including stage six",async()=>{const f=fixture();await f.service.save(actor,input(1));await f.service.save(actor,input(6));const v=input(6,1);v.content.summaryReport={markdown:"# 小组研究档案\n学生整理，测试材料仍有缺口。",sourceStageRevisions:[{stageId:1,revision:1},{stageId:6,revision:1}]};await f.service.save(actor,v);expect((await f.service.get({...actor,userId:"student-b"},6)).stage?.content.summaryReport).toEqual(v.content.summaryReport);expect((await f.service.history(actor,6)).items[1]!.content).not.toHaveProperty("summaryReport");const next=input(6,2);next.content.summaryReport={...v.content.summaryReport,markdown:"学生修订后的研究档案"};await f.service.save({...actor,userId:"student-b"},next);expect((await f.service.history(actor,6)).items.map(r=>r.revision)).toEqual([3,2,1]);});
  it("does not save a report with fabricated stage revision sources",async()=>{const f=fixture();const v=input(6);v.content.summaryReport={markdown:"待核对",sourceStageRevisions:[{stageId:1,revision:99}]};await expect(f.service.save(actor,v)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_INVALID"});expect(f.records).toHaveLength(0);});
  it("report cannot cite its not-yet-created revision",async()=>{const f=fixture();const v=input(6);v.content.summaryReport={markdown:"待补材料",sourceStageRevisions:[{stageId:6,revision:1}]};await expect(f.service.save(actor,v)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_INVALID"});});
  it("reused report operation with changed markdown conflicts and protects original",async()=>{const f=fixture();const v=input(6);v.content.summaryReport={markdown:"原文",sourceStageRevisions:[]};await f.service.save(actor,v);await expect(f.service.save(actor,{...v,content:{...v.content,summaryReport:{markdown:"覆盖",sourceStageRevisions:[]}}})).rejects.toMatchObject({reasonCode:"AIDT_STAGE_OPERATION_CONFLICT"});expect((await f.service.get(actor,6)).stage?.content.summaryReport?.markdown).toBe("原文");});
  it("oversized direct service request returns explicit 413 reason before storage",()=>{const v=input();v.content.draft.fields=Object.fromEntries(Array.from({length:20},(_,i)=>[String(i),"中".repeat(6000)]));expect(()=>fixture().service.save(actor,v)).toThrowError("AIDT_STAGE_TOO_LARGE");});
  it("dependency outage is unavailable, never an empty state",async()=>{const f=fixture();f.fail();await expect(f.service.list(actor)).rejects.toMatchObject({reasonCode:"AIDT_STAGE_UNAVAILABLE"});});
});
describe("shared stage contract",()=>{
  it.each([
    ["source revision",(revision:number)=>SourceStageRevision.safeParse({stageId:1,revision}).success],
    ["saved revision",(revision:number)=>SharedStage.safeParse({projectId:actor.projectId,stageId:1,revision,content:input().content,sourceStageRevisions:[],updatedBy:actor.userId,updatedAt:"2026-11-17T00:00:00.000Z"}).success],
    ["stage summary",(revision:number)=>StageSummary.safeParse({stageId:1,revision,updatedBy:null,updatedAt:null}).success],
    ["history cursor",(beforeRevision:number)=>operations.history.in.safeParse({projectId:actor.projectId,stageId:1,beforeRevision}).success],
    ["next history cursor",(nextBeforeRevision:number)=>operations.history.out.safeParse({items:[],nextBeforeRevision}).success],
    ["draft source",(revision:number)=>SaveInput.safeParse({...input(2),sourceStageRevisions:[{stageId:1,revision}]}).success],
    ["report source",(revision:number)=>SaveInput.safeParse({...input(6),content:{...input(6).content,summaryReport:{markdown:"学生报告",sourceStageRevisions:[{stageId:1,revision}]}}}).success],
  ] as const)("accepts the PostgreSQL maximum and rejects overflow for %s",(_name,accepts)=>{expect(accepts(2147483647)).toBe(true);expect(accepts(2147483648)).toBe(false);});
  it("reserves one integer revision for save and preserves the initial zero revision",()=>{
    expect(SaveInput.safeParse(input(1,0)).success).toBe(true);
    expect(SaveInput.safeParse(input(1,2147483646)).success).toBe(true);
    expect(SaveInput.safeParse(input(1,2147483647)).success).toBe(false);
    expect(SaveInput.safeParse(input(1,2147483648)).success).toBe(false);
    expect(StageSummary.safeParse({stageId:1,revision:0,updatedBy:null,updatedAt:null}).success).toBe(true);
    expect(SourceStageRevision.safeParse({stageId:1,revision:0}).success).toBe(false);
  });
  it("allows incomplete student drafts without stage completion fields",()=>{expect(StageContent.parse({schemaVersion:1,draft:{fields:{},ideas:[],selectedIdeaId:""}})).not.toHaveProperty("confirmed");});
  it.each(["data:image/png;base64,abc","blob:https://test/uuid"])("rejects unuploaded image %s",image=>{const v=input();expect(SaveInput.safeParse({...v,content:{...v.content,draft:{...v.content.draft,ideas:[{id:"i",title:"点子",description:"说明",image}]}}}).success).toBe(false);});
  it("rejects arbitrary image URL until a sent attachment reference is selected",()=>{const v=input();expect(SaveInput.safeParse({...v,content:{...v.content,draft:{...v.content.draft,ideas:[{id:"i",title:"",description:"",image:"https://elsewhere/image.png"}]}}}).success).toBe(false);});
  it("rejects unsupported keys, invalid source stage, oversized text and non UUID",()=>{expect(SaveInput.safeParse({...input(),operationId:"made-up"}).success).toBe(false);expect(SaveInput.safeParse({...input(),confirmed:true}).success).toBe(false);expect(SaveInput.safeParse({...input(),sourceStageRevisions:[{stageId:1,revision:1}]}).success).toBe(false);const v=input();v.content.draft.fields.initial="x".repeat(6001);expect(SaveInput.safeParse(v).success).toBe(false);});
  it("rejects excess UTF8 bytes even when character count is below limit",()=>{const v=input();v.content.draft.fields=Object.fromEntries(Array.from({length:20},(_,i)=>[String(i),"中".repeat(6000)]));expect(SaveInput.safeParse(v).success).toBe(false);});
  it("allows old content without a report and rejects report on any stage before six",()=>{expect(SaveInput.safeParse(input(6)).success).toBe(true);for(let stageId=1;stageId<6;stageId++){const v=input(stageId);v.content.summaryReport={markdown:"报告",sourceStageRevisions:[]};expect(SaveInput.safeParse(v).success).toBe(false);}});
  it("limits report text and rejects duplicate or more than six source stages",()=>{const v=input(6);v.content.summaryReport={markdown:"x".repeat(100001),sourceStageRevisions:[]};expect(SaveInput.safeParse(v).success).toBe(false);v.content.summaryReport={markdown:"报告",sourceStageRevisions:[{stageId:1,revision:1},{stageId:1,revision:2}]};expect(SaveInput.safeParse(v).success).toBe(false);v.content.summaryReport.sourceStageRevisions=Array.from({length:7},(_,i)=>({stageId:(i%6)+1,revision:1}));expect(SaveInput.safeParse(v).success).toBe(false);});
  it("caps history pagination to 100",()=>{expect(operations.history.in.safeParse({projectId:actor.projectId,stageId:1,limit:101}).success).toBe(false);});
});

describe("AIDT report entity receipts", () => {
  it("isolates report drafts and freezes one exact revision per confirmation", async () => {
    const { service } = fixture();
    await service.save(actor, input());
    const stageSix = input(6);
    await service.save(actor, stageSix);
    const sourceStageRevisions = [{ stageId: 1, revision: 1 }];
    const reportA = { markdown: "# 小组报告 A", sourceStageRevisions };
    const reportB = { markdown: "# 小组报告 B", sourceStageRevisions };
    const saveReport = (reportEntityId: string, expectedRevision: number, summaryReport: NonNullable<SaveStageInput["content"]["summaryReport"]>) =>
      service.save(actor, { ...stageSix, operationId: randomUUID(), reportEntityId, expectedRevision, content: { ...stageSix.content, summaryReport } });

    await expect(saveReport("report-a", 1, { ...reportA, confirmedAtRevision: 2 })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    await saveReport("report-a", 1, reportA);
    await saveReport("report-b", 2, reportB);
    await expect(saveReport("report-a", 3, { ...reportB, confirmedAtRevision: 4 })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
    const confirmedA = { ...reportA, confirmedAtRevision: 4 };
    await expect(saveReport("report-a", 3, confirmedA)).resolves.toMatchObject({
      stage: { revision: 4, content: { reports: { "report-a": confirmedA, "report-b": reportB } } },
    });

    const learningContent = draftForStageSix();
    const nextLearning = await service.save(actor, { ...input(6, 4), content: learningContent });
    expect(nextLearning.stage.content.reports).toEqual({ "report-a": confirmedA, "report-b": reportB });
    const editedA = { ...reportA, markdown: "# A 的后续草稿" };
    const saved = await service.save(actor, {
      ...input(6, 5), reportEntityId: "report-a", content: { ...learningContent, summaryReport: editedA },
    });
    expect(saved.stage.content.reports).toEqual({ "report-a": editedA, "report-b": reportB });
    expect(saved.stage.content.summaryReport).toBeUndefined();
    const history = await service.history({ ...actor, userId: "student-b" }, 6, 5, 1);
    expect(history.items[0]?.content.reports?.["report-a"]).toEqual(confirmedA);
    expect(history.items[0]?.content.reports?.["report-b"]).toEqual(reportB);
  });

  it("rejects report-only writes that simultaneously change a learning draft", async () => {
    const { service } = fixture();
    await service.save(actor, input(6));
    await expect(service.save(actor, {
      ...input(6, 1),
      reportEntityId: "new-report",
      content: { ...draftForStageSix(), summaryReport: { markdown: "# Report", sourceStageRevisions: [] } },
    })).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_INVALID" });
  });
});
function draftForStageSix(): SaveStageInput["content"] {
  return { schemaVersion: 1, draft: { fields: { reflection: "迭代反馈" }, ideas: [], selectedIdeaId: "" } };
}
