import { randomUUID } from "node:crypto";
import { describe, it, expect } from "vitest";
import { type SharedStageValue } from "@repo/contracts/aidt-stages";
import { AIDT_GUIDE_FIELDS, type AidtGuideStage, type AidtGuideCommand } from "@repo/contracts/aidt-workshop/guide";
import { AIDT_GUIDED_BRAINSTORM_METHOD, readAidtBrainstorm, type AidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { confirmAidtIdeaFromChat, isAidtIdeaChatConfirmed } from "@repo/contracts/aidt-workshop/aidt-idea-chat";
import { createAidtBrainstorm } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { emptyGuideDraft, guideConfig, applyGuideField } from "../../src/application/aidt-stages/guide-artifacts";
import { confirmedScopes } from "../../src/application/aidt-stages/guide-enrollment";
import { applyGuideBrainstorm } from "../../src/application/aidt-stages/guide-brainstorm";
import { explicitInterviewTurn, recoverInterviewOutline } from "../../src/application/aidt-stages/guide-interview";
import type { AidtInterview } from "@repo/contracts/aidt-workshop/aidt-interviews";
import type { GuideRecord } from "../../src/application/aidt-stages/guide-workflow";
import { runAidtGuide } from "../../src/application/aidt-stages/save-workflow";

const ninePanels = Array.from({ length: 9 }, (_, index) => `${index + 1}. 午休找餐位的第 ${index + 1} 个场景`).join("\n");
describe("configured workshop graphs", () => {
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
  it("requires nine nonempty storyboard panels in reading order on proposal and confirmation", async () => {
    const stageId = 5, confirmed = { purpose: "给学生看", visualBrief: "展示场景变化", prototypeType: "九宫格故事板" };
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
