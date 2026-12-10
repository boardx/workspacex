import { randomUUID } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import { type SharedStageValue } from "@repo/contracts/aidt-stages";
import { AIDT_GUIDE_FIELDS, type AidtGuideStage, type AidtGuideCommand } from "@repo/contracts/aidt-workshop/guide";
import { AIDT_GUIDED_BRAINSTORM_METHOD, readAidtBrainstorm, type AidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { confirmAidtIdeaFromChat, isAidtIdeaChatConfirmed } from "@repo/contracts/aidt-workshop/aidt-idea-chat";
import { applyAidtGuidedBrainstormAction, confirmAidtBrainstormSelection, createAidtBrainstorm } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { emptyGuideDraft, guideConfig, applyGuideField, guideSuggestion } from "../../src/application/aidt-stages/guide-artifacts";
import { confirmedScopes } from "../../src/application/aidt-stages/guide-enrollment";
import { applyGuideBrainstorm } from "../../src/application/aidt-stages/guide-brainstorm";
import { authorizedProblemAction, problemGuideInstruction } from "../../src/application/aidt-stages/guide-problem";
import { explicitInterviewTurn, recoverInterviewOutline } from "../../src/application/aidt-stages/guide-interview";
import type { AidtInterview } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { navigateDiscovery, selectedInterviewQuote, type GuideRecord } from "../../src/application/aidt-stages/guide-workflow";
import { deferReportDetail, guideDialogueInterpreter } from "../../src/application/aidt-stages/guide-dialogue";
import { toOrgId } from "../../src/domain/org-id";
import { confirmAidtVerificationQuestion, isVerificationQuestionConfirmed } from "@repo/contracts/aidt-workshop/aidt-verification-loop";
import { aidtPrototypePreparationError, readAidtPrototypeEntityDraft, updateAidtPrototypeEntityDraft } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { aidtTestMaterialsKey, hasAidtTestMaterials, readAidtTestMaterials } from "@repo/contracts/aidt-workshop/aidt-test-materials";
import { readAidtTestGroups } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { runAidtGuide } from "../../src/application/aidt-stages/save-workflow";

const ninePanels = Array.from({ length: 9 }, (_, index) => `${index + 1}. 午休找餐位的第 ${index + 1} 个场景`).join("\n");
describe("configured workshop graphs", () => {
  it("defers only the current report detail on an explicit student request", () => {
    const team = AIDT_GUIDE_FIELDS[7][0];
    expect(deferReportDetail(7, team, "标为待补。")?.answers).toEqual([{ fieldId: "team", value: "待补" }]);
    expect(deferReportDetail(7, team, "可以标为待补吗？")).toBeUndefined();
    expect(deferReportDetail(7, null, "标为待补")).toBeUndefined();
    expect(deferReportDetail(6, team, "标为待补")).toBeUndefined();
  });

  it("accepts only the student-selected sentence of the current transcript", () => {
    const transcript = "我以前走西门。后来我绕了远路。";
    expect(selectedInterviewQuote("选第二句", "后来我绕了远路。", transcript)).toBe(true);
    expect(selectedInterviewQuote("选第二句", "我以前走西门。", transcript)).toBe(false);
    expect(selectedInterviewQuote("你替我推测一下", "我以前走西门。", transcript)).toBe(false);
  });
  it("revisits a skipped discovery question while retaining student answers and honest review gaps", async () => {
    const fields = ["quote", "context", "observationFinding"].map(id => AIDT_GUIDE_FIELDS[2].find(field => field.id === id)!);
    const config = { fields, waiting: () => null };
    const record: GuideRecord = { revision: 1, sourceKey: "source", confirmed: { quote: "我绕了远路" }, proposal: null };
    const skipped = navigateDiscovery(record, config, "先跳过这项")!;
    expect(skipped.confirmed).toEqual(record.confirmed);
    const input = { stageId: 2 as const, config: () => config, artifactRevision: 1 };
    expect((await runAidtGuide({ ...input, record: skipped })).view.currentField?.id).toBe("observationFinding");
    const back = navigateDiscovery(skipped, config, "返回上一步")!;
    expect((await runAidtGuide({ ...input, record: back })).view.currentField?.id).toBe("context");
    const review = await runAidtGuide({ ...input, record: skipped, command: {
      action: "endDirect", expectedRevision: skipped.revision, expectedArtifactRevision: 1, operationId: randomUUID(),
    } });
    expect(review.view.round?.missing).toEqual(["context", "observationFinding"]);
  });
  it("distinguishes affirmative problem draft or skip requests from questions, examples and corrections", () => {
    for (const text of ["直接确认，不够的信息直接推理", "缺的信息直接推理", "请直接进入下一步吧"]) {
      expect(problemGuideInstruction(text), text).toBe("draft");
    }
    for (const text of ["跳过这个问题", "请先跳过这道题吧", "暂时略过这项"]) {
      expect(problemGuideInstruction(text), text).toBe("skip");
    }
    expect(authorizedProblemAction("不用问了，剩余信息你来补齐", { kind: "draft", studentWords: "剩余信息你来补齐" })).toBe(true);
    expect(authorizedProblemAction("不要跳过问题", { kind: "skip", studentWords: "不要跳过问题" })).toBe(false);
    expect(authorizedProblemAction("不要擅自推断", { kind: "draft", studentWords: "不要擅自推断" })).toBe(false);
    expect(authorizedProblemAction("北京退休人员", { kind: "draft", studentWords: "北京退休人员" })).toBe(false);
    expect(authorizedProblemAction("这个问题先跳过", { kind: "skip", studentWords: "这个问题先跳过" })).toBe(true);
    for (const text of ["不要直接确认", "先别跳过这个问题", "能直接进入下一步吗？", "直接确认，不要推理",
      "他建议“跳过这个问题”", "如果信息不够，是不是直接推理？", "帮我补充", "直接进入下一步是什么意思",
      "不够的信息直接推理，但别补场景", "直接确认？", "用户说直接确认"]) {
      expect(problemGuideInstruction(text), text).toBeUndefined();
    }
  });
  it("recovers only the newest applicable student list and recognizes completed confirmations", () => {
    const value = "1、图书馆哪些书更多人借？\n2、图书馆设计多大合适？";
    const interview: AidtInterview = { version:1,id:randomUUID(),code:"U01",participantRole:"图书管理员",goal:"借阅和空间",
      topic:"图书馆",topicRevision:1,original:"想了解什么：哪些书多人借",adopted:"",guideConfirmed:false,consent:null };
    const record: GuideRecord = { revision:5, sourceKey:"source", confirmed:{participant:interview.participantRole!,goal:interview.goal}, proposal:null,
      exchanges:[{student:value,assistant:"请在访谈提纲中核对问题。"},{student:"已确认",assistant:"请先核对。" }] };
    expect(recoverInterviewOutline(record, interview)).toBe(value);
    expect(recoverInterviewOutline({ ...record, exchanges:[{student:value,assistant:"可改成：\n1、以前去过哪里？"},{student:"已确认",assistant:"请核对。"}] }, interview)).toBeUndefined();
    expect(recoverInterviewOutline(record, {...interview,adopted:"先前在编辑器中采用的另一份提纲"})).toBeUndefined();
    for (const message of ["已确认", "已经确认了", "我确认了", "确认好了"]) {
      const field = AIDT_GUIDE_FIELDS[2].find(item=>item.id==="interviewQuestions")!;
      expect(explicitInterviewTurn({stageId:2,fields:[field],currentField:field,waitingFor:null,confirmed:record.confirmed,
        message,proposal:{fieldId:field.id,value}})).toMatchObject({approveInterviewQuestions:true,answers:[{fieldId:field.id,value}]});
    }
  });
  it("returns the approved outline for editing while evidence is awaiting review", () => {
    const value = "1、哪类书借得多？\n2、现有座位哪里不够用？";
    const field = AIDT_GUIDE_FIELDS[2].find(item => item.id === "interviewQuestions")!;
    const context = { stageId: 2 as const, fields: [field], currentField: null,
      confirmed: { participant: "管理员", goal: "座位管理", interviewQuestions: value },
      proposal: null, waitingFor: "请核对材料", message: "回到访谈提纲" };
    expect(explicitInterviewTurn(context)).toMatchObject({ answers: [{ fieldId: field.id, value }] });
    expect(explicitInterviewTurn({ ...context, message: "加几个扩展问题" })).toBeUndefined();
  });
  it.each(["扩展问题", "### **扩展问题**", "【扩展问题】"])("recovers displayed follow-ups under %s without copying chat commentary", heading => {
    const field = AIDT_GUIDE_FIELDS[2].find(item => item.id === "interviewQuestions")!;
    const prior = `主要问题\n1、您当时做了什么？\n2、结果如何？\n${heading}\n3、哪些指标最重要？\n4、有什么限制？\n5、下一步有什么计划？`;
    const context = { stageId: 2 as const, fields: [field], currentField: null, proposal: null, waitingFor: null,
      confirmed: { goal: "了解充电规划", interviewQuestions: "1、您当时做了什么？\n2、结果如何？" },
      exchanges: [{ student: "再加几个问题", assistant: prior + "\n确认吗？" }],
      message: "主要问题和扩展问题都要有3条，序号都是从1 开始 " };
    const revised = explicitInterviewTurn(context)?.answers[0]?.value;
    expect(revised?.split("扩展问题\n")[1]).toBe("1、哪些指标最重要？\n2、有什么限制？\n3、下一步有什么计划？");
    expect(explicitInterviewTurn({ ...context, message: context.message + "，第四题改为问收入" })).toBeUndefined();
    expect(explicitInterviewTurn({ ...context, observation: true })).toBeUndefined();
  });
  it("keeps the group's version of a problem until its original is changed", () => {
    const draft = { ...emptyGuideDraft(), fields: { initial: "原问题", rewrittenTheme: "小组修订的问题", problemDirectionId: "selected" } };
    expect(applyGuideField(1, draft, undefined, "initial", "原问题", {}).fields).toMatchObject({ rewrittenTheme: "小组修订的问题", problemDirectionId: "selected" });
    expect(applyGuideField(1, draft, undefined, "initial", "已改变的问题", {}).fields).toMatchObject({ rewrittenTheme: "", problemDirectionId: "" });
  });
  it("records primary surprise decisions from the conversation and only asks for a finding when one exists", () => {
    const id = "primary-surprise";
    const base = { ...emptyGuideDraft(), fields: { definitionPrimaryEntity: "true", surpriseConfirmed: "true" } };
    const stage: SharedStageValue = { projectId: "p", stageId: 3, revision: 1, sourceStageRevisions: [], updatedAt: new Date().toISOString(),
      updatedBy: "student", content: { schemaVersion: 1, draft: { ...base, ideas: [] } } };
    const fields = (values: Record<string, string>) => guideConfig(3, stage, id, values, true).fields.map(field => field.id);
    expect(fields({})).toEqual(["priorBelief", "surpriseStatus", "observation"]);
    expect(fields({ surpriseStatus: "none" })).toEqual(["surpriseStatus"]);
    expect(fields({ surpriseStatus: "found" })).toContain("observation");
    const next = applyGuideField(3, base, id, "surpriseStatus", "none", {});
    expect(next.fields).toMatchObject({ surpriseStatus: "none", surpriseConfirmed: "" });
    expect(next.fields.surprisingFinding).toBeUndefined();
  });
  it("can fingerprint the explicit no-surprise native confirmation without optional narratives",async () => {
    const stage: SharedStageValue = { projectId:"p",stageId:3,revision:1,sourceStageRevisions:[],updatedAt:new Date().toISOString(),updatedBy:"student",
      content:{schemaVersion:1,draft:{ideas:[],selectedIdeaId:"",fields:{definitionPrimaryEntity:"true",surpriseConfirmed:"true",surpriseStatus:"none"}}} };
    expect((await confirmedScopes(stage,{})).get("primary-surprise")).toContain("none");
  });
  it.each([1,2,3,4,5,6,7] as AidtGuideStage[])("waits for a field-specific confirmation throughout stage %s", async stageId => {
    let record: GuideRecord = { revision: 0, sourceKey: "[]", confirmed: {}, proposal: null };
    const run = (command?: AidtGuideCommand) => runAidtGuide({ stageId, config: confirmed => guideConfig(stageId, null, undefined, confirmed), record, artifactRevision: 9, command });
    let { view } = await run();
    const collected: string[] = [];
    while (view.currentField) {
      const field = view.currentField, value = field.id === "prototypeType" ? "九宫格故事板" : field.id === "storyboard" ? ninePanels : "学生提供的" + field.label;
      const proposed = await run({ action: "propose", fieldId: field.id, value, expectedRevision: record.revision, operationId: randomUUID() });
      record = proposed.record;
      expect(proposed.view.phase).toBe("reviewing");
      expect((await run()).view.proposal).toEqual({ fieldId: field.id, value });
      expect(record.confirmed[field.id]).toBeUndefined();
      const confirmed = await run({ action: "confirm", fieldId: field.id, expectedRevision: record.revision, operationId: randomUUID() });
      record = confirmed.record;
      view = confirmed.view;
      collected.push(field.id);
      expect(record.confirmed[field.id]).toBe(value);
    }
    expect(view.phase).toBe("ready");
    expect(collected.length).toBeGreaterThan(2);
    if (stageId === 5) expect(collected).toContain("storyboard");
    expect(collected[0]).toBe(AIDT_GUIDE_FIELDS[stageId][0]!.id);
  });
  it.each([1,2,3,4,5,6,7] as AidtGuideStage[])("routes a conversational answer through stage %s and restores it", async stageId => {
    const field = AIDT_GUIDE_FIELDS[stageId][0]!;
    const value = "小组在校园里实际观察到的情况";
    const record: GuideRecord = { revision: 0, sourceKey: "[]", confirmed: {}, proposal: null };
    const config = (confirmed: Record<string,string>) => guideConfig(stageId, null, undefined, confirmed);
    const answer = await runAidtGuide({ stageId, config, record, artifactRevision: 1,
      command: { operationId: randomUUID(), expectedRevision: 0, action: "message", value },
      dialogue: { intent: "answer", answers: [{ fieldId: field.id, value }], reply: "还有哪些细节？" } });
    expect(answer.view.confirmed[field.id]).toBe(value);
    const resumed = await runAidtGuide({ stageId, config, record: answer.record, artifactRevision: 1 });
    expect(resumed.view).toEqual(answer.view);
    expect(resumed.view.exchanges).toEqual([{ student: value, assistant: "还有哪些细节？" }]);
  });
  it("discards a dependent proposal when its prerequisite changes in conversation", async () => {
    const record: GuideRecord = { revision: 3, sourceKey: "[]",
      confirmed: { purpose: "帮助新生找路", visualBrief: "校园路线", prototypeType: "九宫格故事板", verificationQuestion: "是否看得懂路线？", beforeTestBelief: "不确定", verificationBasis: "尚无证据", verificationLimits: "只能了解理解", task: "找到校门" },
      proposal: { fieldId: "storyboard", value: ninePanels, artifactRevision: 9 } };
    const result = await runAidtGuide({ stageId: 5, record, artifactRevision: 9,
      config: confirmed => guideConfig(5, null, undefined, confirmed),
      command: { action: "message", value: "改成设施示意图", expectedRevision: 3, operationId: randomUUID() },
      dialogue: { intent: "correct", answers: [{ fieldId: "prototypeType", value: "设施示意图" }], reply: "已改成设施示意图。" } });
    expect(result.record.proposal).toBeNull();
    expect(result.view).toMatchObject({ phase: "ready", currentField: null, proposal: null });
  });
  it("retains an unrelated proposal during a correction and accepts a fresh dependent answer", async () => {
    const record: GuideRecord = { revision: 3, sourceKey: "[]",
      confirmed: { purpose: "帮助新生找路", visualBrief: "校园路线", prototypeType: "设施示意图" },
      proposal: { fieldId: "purpose", value: "帮助老师找路", artifactRevision: 9 } };
    const run = (answers: { fieldId: string; value: string }[]) => runAidtGuide({ stageId: 5, record, artifactRevision: 9,
      config: confirmed => guideConfig(5, null, undefined, confirmed),
      command: { action: "message", value: "改成九宫格故事板", expectedRevision: 3, operationId: randomUUID() },
      dialogue: { intent: "correct", answers, reply: "收到修订。" } });
    const changed = await run([{ fieldId: "prototypeType", value: "九宫格故事板" }]);
    expect(changed.record.proposal).toEqual(record.proposal);
    const complete = await run([{ fieldId: "prototypeType", value: "九宫格故事板" }, { fieldId: "storyboard", value: ninePanels }]);
    expect(complete.record.confirmed.storyboard).toBe(ninePanels);
    expect(complete.record.proposal).toEqual(record.proposal);
  });
  it("collects the prototype verification question without native confirmation and preserves legacy confirmed cards", async () => {
    const id = randomUUID();
    const question = "学生能否理解取餐路线？";
    const native = updateAidtPrototypeEntityDraft(emptyGuideDraft(), id, old => ({ ...old, fields: { purpose: "展示路线", verificationQuestion: question } }));
    const stage = (draft: ReturnType<typeof emptyGuideDraft>) => ({ stageId: 5, content: { draft } }) as SharedStageValue;
    expect(guideConfig(5, stage(native), id, {}).fields.map(field => field.id)).toContain("verificationQuestion");
    expect(guideSuggestion(stage(native), 5, id, "verificationQuestion")).toBe(question);
    const corrected = applyGuideField(5, native, id, "verificationQuestion", "用户能否找到取餐口？", {});
    const entity = readAidtPrototypeEntityDraft(corrected, id)!;
    expect(entity.fields.verificationQuestion).toBe("用户能否找到取餐口？");
    expect(isVerificationQuestionConfirmed(entity)).toBe(false);
    const prepared = [
      ["beforeTestBelief", "不确定"], ["verificationBasis", "尚无证据"],
      ["verificationLimits", "静态图只能了解理解，不能证实实际行为"], ["task", "找到取餐口"],
      ["prototypeType", "设施示意图"], ["purpose", "课前在食堂取餐"],
    ].reduce((draft, [field, value]) => applyGuideField(5, draft, id, field!, value!, {}), corrected);
    for (const field of ["beforeTestBelief", "verificationBasis", "verificationLimits", "task"]) {
      expect(guideSuggestion(stage(prepared), 5, id, field)).toBe(readAidtPrototypeEntityDraft(prepared, id)!.fields[field]);
    }
    expect(aidtPrototypePreparationError(readAidtPrototypeEntityDraft(prepared, id)!)).toBeTruthy();
    const confirmed = updateAidtPrototypeEntityDraft(prepared, id, old => confirmAidtVerificationQuestion(old)!);
    expect(aidtPrototypePreparationError(readAidtPrototypeEntityDraft(confirmed, id)!)).toBeNull();
    for (const field of ["verificationQuestion", "beforeTestBelief", "verificationBasis", "verificationLimits", "task"]) {
      expect(guideConfig(5, stage(confirmed), id, {}).fields.map(item => item.id)).not.toContain(field);
    }
    expect(guideConfig(5, stage(confirmed), id, { verificationQuestion: question }).fields.map(field => field.id)).toContain("verificationQuestion");
    const record: GuideRecord = { revision: 0, sourceKey: "source", proposal: null, confirmed: { purpose: "展示路线", visualBrief: "设施示意", prototypeType: "设施示意图" } };
    expect((await runAidtGuide({ stageId: 5, record, artifactRevision: 1, config: values => guideConfig(5, stage(confirmed), id, values) })).view.phase).toBe("ready");
    const pending = await runAidtGuide({ stageId: 5, record, artifactRevision: 1, config: values => guideConfig(5, stage(native), id, values) });
    expect(pending.view).toMatchObject({ phase: "collecting", currentField: { id: "verificationQuestion" } });
  });
  it("collects test materials without fabricating a native record and retains only matching legacy sources", async () => {
    const id = randomUUID();
    const group = { schemaVersion: 1, id, stage5Revision: 2, designId: "design-a", versionId: "version-a", name: "本轮测试", archived: false,
      task: "理解路线", participant: "学生", situation: "课前", method: "interview", source: null, sourceLocation: "", material: null,
      said: "", did: "", interpretation: "", decision: "pending", decisionReason: "" };
    const draft = { ...emptyGuideDraft(), fields: { ["testGroup:" + id]: JSON.stringify(group) } };
    const stage = (draft: ReturnType<typeof emptyGuideDraft>) => ({ stageId: 6, content: { draft } }) as SharedStageValue;
    const answers = { testGoal: group.task, testTask: "找到取餐口", testQuestions: "你怎样理解这条路线？", testObservation: "观察是否能指出入口" };
    const config = (draft: ReturnType<typeof emptyGuideDraft>, confirmed: Record<string, string>) => guideConfig(6, stage(draft), id, confirmed);
    expect(config(draft, { testGoal: group.task }).fields.map(field => field.id)).toContain("testTask");
    const partial = applyGuideField(6, draft, id, "testTask", answers.testTask, {});
    expect(readAidtTestMaterials(partial, readAidtTestGroups(partial.fields)[0]!)).toBeNull();
    expect(config(partial, answers).waiting(config(partial, answers).fields.find(field => field.id === "feedback")!)).toContain("确认测试材料");
    const material = { schemaVersion: 1, stage5Revision: 2, designId: "design-a", versionId: "version-a", goal: group.task,
      task: answers.testTask, questions: answers.testQuestions, observation: answers.testObservation };
    const saved = { ...draft, fields: { ...draft.fields, [aidtTestMaterialsKey(id)]: JSON.stringify(material) } };
    const nativeGroup = readAidtTestGroups(saved.fields)[0]!;
    expect(hasAidtTestMaterials(saved, nativeGroup, group.task)).toBe(true);
    expect(applyGuideField(6, saved, id, "testGoal", group.task, {})).toBe(saved);
    for (const field of ["testTask", "testQuestions", "testObservation"]) {
      expect(config(saved, { testGoal: group.task }).fields.map(item => item.id)).not.toContain(field);
      expect(config(saved, answers).fields.map(item => item.id)).toContain(field);
      expect(guideSuggestion(stage(saved), 6, id, field)).toBe(answers[field as keyof typeof answers]);
      expect(applyGuideField(6, saved, id, field, answers[field as keyof typeof answers], {})).toBe(saved);
      expect(readAidtTestMaterials(applyGuideField(6, saved, id, field, "修订后的内容", {}), nativeGroup)).toBeNull();
    }
    const turn = (turnAnswers: { fieldId: string; value: string }[]) => runAidtGuide({ stageId: 6,
      record: { revision: 0, sourceKey: "source", proposal: null, confirmed: answers }, artifactRevision: 1,
      config: confirmed => config(saved, confirmed),
      command: { action: "message", value: "更新测试计划与反馈", expectedRevision: 0, operationId: randomUUID() },
      dialogue: { intent: "correct", answers: turnAnswers, reply: "请核对测试材料。" } });
    await expect(turn([{ fieldId: "testTask", value: "找到另一处出口" }, { fieldId: "feedback", value: "能够理解出口" }])).rejects.toThrow("AIDT_STAGE_INVALID");
    const revised = await turn([{ fieldId: "testTask", value: "找到另一处出口" }]);
    expect(revised.view.waitingFor).toContain("确认测试材料");
    const unchanged = await turn([{ fieldId: "testTask", value: answers.testTask }, { fieldId: "feedback", value: "能够理解入口" }]);
    expect(unchanged.record.confirmed.feedback).toBe("能够理解入口");
    const wrongSource = { ...saved, fields: { ...saved.fields, [aidtTestMaterialsKey(id)]: JSON.stringify({ ...material, versionId: "other-version" }) } };
    expect(config(wrongSource, { testGoal: group.task }).fields.map(item => item.id)).toContain("testTask");
    expect(guideSuggestion(stage(wrongSource), 6, id, "testTask")).toBeUndefined();
    const record: GuideRecord = { revision: 1, sourceKey: "source", proposal: null,
      confirmed: { ...answers, feedback: "旧反馈", improvement: "旧改进" } };
    const result = await runAidtGuide({ stageId: 6, record, artifactRevision: 1, config: () => config(saved, answers),
      command: { action: "message", value: "更改目标", expectedRevision: 1, operationId: randomUUID() },
      dialogue: { intent: "correct", answers: [{ fieldId: "testGoal", value: "确认是否看懂入口" }], reply: "请重新核对测试材料。" } });
    expect(result.record.confirmed).toEqual({ testGoal: "确认是否看懂入口" });
  });
  it("keeps valid test reflections when insufficient evidence makes a same-turn belief inapplicable", async () => {
    const id = randomUUID();
    const group = { schemaVersion: 1, id, stage5Revision: 2, designId: "design-a", versionId: "version-a", name: "待真人验证", archived: false,
      task: "理解路线", participant: "学生", situation: "课前", method: "interview", source: null, sourceLocation: "", material: null,
      evidenceGap: "尚未进行真人测试", said: "", did: "", interpretation: "", decision: "pending", decisionReason: "" };
    const materials = { schemaVersion: 1, stage5Revision: 2, designId: group.designId, versionId: group.versionId,
      goal: group.task, task: "找到入口", questions: "你怎样理解路线？", observation: "观察是否能指出入口" };
    const draft = { ...emptyGuideDraft(), fields: { ["testGroup:" + id]: JSON.stringify(group), [aidtTestMaterialsKey(id)]: JSON.stringify(materials) } };
    const stage = { stageId: 6, content: { draft } } as SharedStageValue;
    const record: GuideRecord = { revision: 0, sourceKey: "source", confirmed: { testGoal: group.task }, proposal: null };
    const answers = [ { fieldId: "evidenceGap", value: "还没有真人测试，不能确定是否减少等待" },
      { fieldId: "improvement", value: "先补一次真人测试" }, { fieldId: "understandingChangeStatus", value: "insufficient" },
      { fieldId: "afterTestBelief", value: "只能说设想，不能断言减少等待" }, { fieldId: "returnStep", value: "5" },
      { fieldId: "returnReason", value: "修改原型后再验证" } ];
    const message = "尚未真人测试，先补测试；证据不足。只能说设想不能断言减少等待，先返回第五步修改原型。";
    const run = (values = answers, source = stage) => runAidtGuide({ stageId: 6, record, artifactRevision: 1,
      config: confirmed => guideConfig(6, source, id, confirmed, true),
      command: { action: "message", value: message, expectedRevision: 0, operationId: randomUUID() },
      dialogue: { intent: "answer", answers: values, reply: "已记录本轮判断与返回计划。" } });
    const result = await run();
    expect(result.view.phase).toBe("ready");
    expect(result.record.confirmed).toMatchObject({ understandingChangeStatus: "insufficient", returnStep: "5", improvement: "先补一次真人测试" });
    expect(result.record.confirmed.afterTestBelief).toBeUndefined();
    expect(result.record.exchanges?.[0]?.student).toBe(message);
    expect(result.record.exchanges?.[0]?.assistant).toContain("未将测试后看法写入");
    await expect(run([...answers, { fieldId: "unknown", value: "不可接受" }])).rejects.toThrow("AIDT_STAGE_INVALID");
    await expect(run(answers.map(item => item.fieldId === "returnStep" ? { ...item, value: "9" } : item))).rejects.toThrow("AIDT_STAGE_INVALID");
    await expect(run(answers, { ...stage, content: { ...stage.content, draft: { ...stage.content.draft, fields: { ["testGroup:" + id]: JSON.stringify(group) } } } })).rejects.toThrow("AIDT_STAGE_INVALID");
  });
  it("does not restore an old return reason copied by the model when the student changes steps", async () => {
    const oldReason = "先把提示卡的示意文案改清楚";
    const record: GuideRecord = { revision: 0, sourceKey: "source", proposal: null,
      confirmed: { returnStep: "5", returnReason: oldReason } };
    const run = (message: string, reason = oldReason) => runAidtGuide({ stageId: 6, record, artifactRevision: 1,
      config: confirmed => ({ fields: AIDT_GUIDE_FIELDS[6].filter(field => ["returnStep", "returnReason"].includes(field.id)), waiting: () => null }),
      command: { action: "message", value: message, expectedRevision: 0, operationId: randomUUID() },
      dialogue: { intent: "correct", answers: [{ fieldId: "returnStep", value: "2" }, { fieldId: "returnReason", value: reason }], reply: "已更新返回步骤。" } });
    const changed = await run("优先返回第二步。");
    expect(changed.record.confirmed).toEqual({ returnStep: "2" });
    expect(changed.view.currentField?.id).toBe("returnReason");
    expect(changed.record.exchanges?.[0]?.assistant).toContain("请重新确认返回理由");
    const fresh = await run("优先返回第二步，需要补访谈证据。", "需要补访谈证据");
    expect(fresh.record.confirmed.returnReason).toBe("需要补访谈证据");
    expect(fresh.view.phase).toBe("ready");
    const literal = await run("优先返回第二步，理由还是：" + oldReason);
    expect(literal.record.confirmed.returnReason).toBeUndefined();
    expect(literal.view.currentField?.id).toBe("returnReason");
    expect(literal.record.exchanges?.[0]?.assistant).toContain("请重新确认返回理由");
    const rejected = await run("优先返回第二步，不要沿用『" + oldReason + "』这个理由。");
    expect(rejected.record.confirmed.returnReason).toBeUndefined();
    expect(rejected.view.currentField?.id).toBe("returnReason");
    const reiterated = await runAidtGuide({ stageId: 6, record: changed.record, artifactRevision: 1,
      config: () => ({ fields: AIDT_GUIDE_FIELDS[6].filter(field => ["returnStep", "returnReason"].includes(field.id)), waiting: () => null }),
      command: { action: "message", value: oldReason, expectedRevision: changed.record.revision, operationId: randomUUID() },
      dialogue: { intent: "answer", answers: [{ fieldId: "returnReason", value: oldReason }], reply: "已记录新的返回理由。" } });
    expect(reiterated.record.confirmed.returnReason).toBe(oldReason);
  });
  it("clears only the known stage-six return reason while keeping the chosen step", async () => {
    const record: GuideRecord = { revision: 0, sourceKey: "source", proposal: null, confirmed: { returnStep: "2", returnReason: "先改清楚提示文案" } };
    const run = (fieldId: string) => runAidtGuide({ stageId: 6, record, artifactRevision: 1,
      config: () => ({ fields: AIDT_GUIDE_FIELDS[6].filter(field => ["returnStep", "returnReason"].includes(field.id)), waiting: () => null }),
      command: { action: "message", value: "不要沿用这个理由", expectedRevision: 0, operationId: randomUUID() },
      dialogue: { intent: "correct", answers: [{ fieldId, value: "" }], reply: "旧理由已撤回。" } });
    const result = await run("returnReason");
    expect(result.record.confirmed).toEqual({ returnStep: "2" });
    expect(result.view.currentField?.id).toBe("returnReason");
    expect(result.record.exchanges?.at(-1)?.assistant).toContain("已撤回本次返回理由");
    await expect(run("improvement")).rejects.toThrow("AIDT_STAGE_INVALID");
    await expect(run("unknown")).rejects.toThrow("AIDT_STAGE_INVALID");
  });
  it("requires nine nonempty storyboard panels in reading order on proposal and confirmation", async () => {
    const stageId = 5, confirmed = { purpose: "给学生看", visualBrief: "展示场景变化", prototypeType: "九宫格故事板", verificationQuestion: "是否看得懂路线？", beforeTestBelief: "不确定", verificationBasis: "尚无证据", verificationLimits: "只能了解理解", task: "找到校门" };
    const empty: GuideRecord = { revision: 3, sourceKey: "[]", confirmed, proposal: null };
    const run = (record: GuideRecord, command?: AidtGuideCommand) => runAidtGuide({ stageId, record, command, artifactRevision: 9, config: values => guideConfig(stageId, null, undefined, values) });
    const propose = (value: string) => ({ operationId: randomUUID(), action: "propose" as const, expectedRevision: 3, fieldId: "storyboard", value });
    const approve = { operationId: randomUUID(), action: "confirm" as const, expectedRevision: 4, fieldId: "storyboard" };
    for (const invalid of ["一张图概括整个故事", Array.from({ length: 9 }, (_, i) => i + 1).join("\n"), ninePanels.replace("8. ", "7. "), ninePanels.replace(/9\. .+$/u, "9.")]) {
      await expect(run(empty, propose(invalid))).rejects.toThrow();
      await expect(run({ ...empty, revision: 4, proposal: { value: invalid, fieldId: "storyboard", artifactRevision: 9 } }, approve)).rejects.toThrow();
    }
    for (const value of [ninePanels, ninePanels.replace(/^\d+\. /gmu, "")]) {
      const proposed = await run(empty, propose(value));
      const result = await run(proposed.record, approve);
      expect(result.view.phase).toBe("ready");
      expect(result.record.confirmed.storyboard).toBe(value);
    }
  });
  it("applies one student sketch and variant to the real scoped method and waits for its native vote", () => {
    const id = "brainstorm-" + randomUUID(), sketch = "排队看板提前显示窗口等待人数", variant = "排队看板与线上预约合并，减少无效排队";
    const session: AidtBrainstorm = { id, method: AIDT_GUIDED_BRAINSTORM_METHOD, count: 5, candidates: [],
      source: { id: "hmw-1", revision: 2, text: "如何减少等候" }, guided: { phase: "sharing", variants: [] } };
    const draft = createAidtBrainstorm(emptyGuideDraft(), session);
    const shared = applyGuideBrainstorm(draft, id, "sketchIdea", sketch);
    expect(shared.ideas.map(idea => idea.description)).toEqual([sketch]);
    expect(() => applyGuideBrainstorm(shared, id, "seedIdea", "别的场次的点子")).toThrow();
    const seed = applyGuideBrainstorm(shared, id, "seedIdea", sketch);
    const selected = applyGuideBrainstorm(seed, id, "dimension", "组合");
    const withVariant = applyGuideBrainstorm(selected, id, "scamperIdea", variant);
    expect(readAidtBrainstorm(withVariant.fields, id)?.guided).toMatchObject({ phase: "scamper", dimension: "C", variants: [{ ideaId: withVariant.ideas[1]!.id, dimension: "C" }] });
    expect(() => applyGuideBrainstorm(withVariant, id, "selectedIdea", variant)).toThrow();
    const config = guideConfig(4, { stageId: 4, content: { draft: withVariant } } as SharedStageValue, id, {});
    expect(config.waiting(config.fields.find(field => field.id === "selectedIdea")!)).toContain("投票");
  });
  it("offers exact native titles after ideation closes while keeping active creation free", async () => {
    const id = "brainstorm-" + randomUUID();
    const session: AidtBrainstorm = { id, method: AIDT_GUIDED_BRAINSTORM_METHOD, count: 5, candidates: [],
      source: { id: "hmw-1", revision: 2, text: "如何减少等候" }, guided: { phase: "sharing", variants: [] } };
    const config = (draft: ReturnType<typeof emptyGuideDraft>) => guideConfig(4, { stageId: 4, content: { draft } } as SharedStageValue, id, {});
    const choices = (draft: ReturnType<typeof emptyGuideDraft>, field: string) => config(draft).fields.find(f => f.id === field)?.choices;
    const shared = applyGuideBrainstorm(createAidtBrainstorm(emptyGuideDraft(), session), id, "sketchIdea", "排队看板提前显示窗口等待人数");
    expect(choices(shared, "sketchIdea")).toBeUndefined();
    const dimension = applyGuideBrainstorm(applyGuideBrainstorm(shared, id, "seedIdea", "排队看板提前显示窗口等待人数"), id, "dimension", "组合");
    const variant = applyGuideBrainstorm(dimension, id, "scamperIdea", "预约与看板组合减少无效排队");
    expect(choices(variant, "scamperIdea")).toBeUndefined();
    const selecting = applyAidtGuidedBrainstormAction(variant, id, { kind: "finish-variants" });
    const selected = confirmAidtBrainstormSelection(selecting, id, [selecting.ideas[1]!.id]);
    expect(choices(selected, "sketchIdea")).toEqual({ "排队看板提前显示窗口等待人数": "排队看板提前显示窗口等待人数" });
    expect(choices(selected, "seedIdea")).toEqual({ "排队看板提前显示窗口等待人数": "排队看板提前显示窗口等待人数" });
    expect(choices(selected, "scamperIdea")).toEqual({ "预约与看板组合减少无效排队": "预约与看板组合减少无效排队" });
    expect(choices(selected, "selectedIdea")).toEqual({ "预约与看板组合减少无效排队": "预约与看板组合减少无效排队" });
    expect(choices(selected, "dimension")).toEqual({ C: "组合" });
    const answers = [ { fieldId: "sketchIdea", value: "排队看板提前显示窗口等待人数" }, { fieldId: "seedIdea", value: "排队看板提前显示窗口等待人数" },
      { fieldId: "dimension", value: "C" }, { fieldId: "scamperIdea", value: "预约与看板组合减少无效排队" }, { fieldId: "selectedIdea", value: "预约与看板组合减少无效排队" } ];
    const record: GuideRecord = { revision: 0, sourceKey: "source", confirmed: {}, proposal: null };
    const result = await runAidtGuide({ stageId: 4, record, artifactRevision: 9, config: () => config(selected),
      command: { action: "message", value: "核对刚才选的方案", expectedRevision: 0, operationId: randomUUID() },
      dialogue: { intent: "answer", answers, reply: "请核对使用过程。" } });
    expect(result.view.currentField?.id).toBe("usage");
    const complete = vi.fn().mockResolvedValue({ text: JSON.stringify({ intent: "answer", answers, reply: "请核对使用过程。" }) });
    await guideDialogueInterpreter({ complete }, "workshop", "text")({ orgId: toOrgId("org-test"), userId: "student", projectId: "project" },
      { stageId: 4, fields: [...config(selected).fields], currentField: config(selected).fields[0]!, confirmed: {}, proposal: null, waitingFor: null, message: "沿用已有的点子和选定方案" });
    expect(JSON.parse(complete.mock.calls[0]![0].user).fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "selectedIdea", choices: { "预约与看板组合减少无效排队": "预约与看板组合减少无效排队" } }),
      expect.objectContaining({ id: "dimension", choices: { C: "组合" } }),
    ]));
    for (const answer of answers) expect(() => applyGuideBrainstorm(selected, id, answer.fieldId, answer.value)).not.toThrow();
  });
  it("collects missing native persona behavior and restores a pre-existing behavior without adding a gate", () => {
    const id = randomUUID(), key = "definitionPersona:" + id;
    const draft = { ...emptyGuideDraft(), fields: { [key]: JSON.stringify({
      id, name: "上学的学生", situation: "到校前", behavior: "", need: "快速找到校门", limits: "", archived: false, confirmed: false, cardIds: ["A1"],
    }) } };
    const stage = { stageId: 3, content: { draft } } as SharedStageValue;
    expect(guideConfig(3, stage, id, {}).fields.map(f => f.id)).toContain("personaBehavior");
    const behavior = "先停在路口查看路牌";
    const updated = applyGuideField(3, draft, id, "personaBehavior", behavior, {});
    expect(JSON.parse(updated.fields[key]!)).toMatchObject({ behavior, confirmed: false });
    const legacy = { stageId: 3, content: { draft:updated } } as SharedStageValue;
    expect(guideConfig(3, legacy, id, {}).fields.map(f => f.id)).not.toContain("personaBehavior");
  });
  it("suggests only the current HMW field from its unique confirmed active persona", () => {
    const persona = { id: "p1", name: "时间受限的学生", situation: "课前取餐", behavior: "等待", need: "及时取餐", limits: "排队时间不确定", archived: false, confirmed: true, cardIds: ["c1"] };
    const hmw = { id: "h1", text: "我们如何帮助学生及时取餐？", rationale: "", personaIds: ["p1"], cardIds: ["c1"], confirmed: false, archived: false };
    const stage = (p = persona, h = hmw) => ({ stageId: 3, content: { draft: { ...emptyGuideDraft(), fields: {
      ["definitionPersona:" + p.id]: JSON.stringify(p), ["definitionHmw:" + h.id]: JSON.stringify(h),
    } } } }) as SharedStageValue;
    for (const [field, expected] of Object.entries({ targetUser: persona.name, scene: persona.situation, obstacle: persona.limits, outcome: persona.need })) {
      expect(guideSuggestion(stage(), 3, "h1", field)).toBe(expected);
      expect(guideSuggestion(stage({ ...persona, confirmed: false }), 3, "h1", field)).toBeUndefined();
      expect(guideSuggestion(stage({ ...persona, archived: true }), 3, "h1", field)).toBeUndefined();
      expect(guideSuggestion(stage(persona, { ...hmw, personaIds: [] }), 3, "h1", field)).toBeUndefined();
      expect(guideSuggestion(stage(persona, { ...hmw, personaIds: ["missing"] }), 3, "h1", field)).toBeUndefined();
      expect(guideSuggestion(stage(persona, { ...hmw, personaIds: ["p1", "p2"] }), 3, "h1", field)).toBeUndefined();
      expect(guideSuggestion(stage(persona, { ...hmw, archived: true }), 3, "h1", field)).toBeUndefined();
    }
    expect(guideSuggestion(stage(), 3, "h1", "hmwText")).toBe(hmw.text);
    expect(guideSuggestion(stage(), 3, "h1", "personaBehavior")).toBeUndefined();
    expect(guideSuggestion(stage(), 3, "other", "targetUser")).toBeUndefined();
  });
  it("reopens an approved idea when the proposed verification goal changes", () => {
    const id = randomUUID(), description = "学生打开实训排班表。夜班同学可以在上面查看接送车时间。";
    const before = confirmAidtIdeaFromChat({ ...emptyGuideDraft(), ideas: [{ id, title:"夜班班车", description }] }, id, description);
    expect(isAidtIdeaChatConfirmed(before, id)).toBe(true);
    const after = applyGuideField(4, before, id, "verificationGoal", "验证学生能否找到最后一班车", {});
    expect(isAidtIdeaChatConfirmed(after, id)).toBe(false);
  });
  it("preserves supported native source choices and rejects unknown categories", () => {
    const updated = applyGuideField(1, emptyGuideDraft(), undefined, "problemSources", "亲自观察、听到抱怨", {});
    expect(JSON.parse(updated.fields.problemSources!)).toEqual(["observation", "complaint"]);
    expect(() => applyGuideField(1, updated, undefined, "problemSources", "未知分类", {})).toThrow();
  });
});
