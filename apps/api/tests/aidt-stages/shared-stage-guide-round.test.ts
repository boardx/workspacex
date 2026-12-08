import { describe, expect, it } from "vitest";
import { AIDT_GUIDE_FIELDS, AidtGuideCommand, AidtNativeGuideTurn, type AidtGuideField } from "@repo/contracts/aidt-workshop/guide";
import { runAidtGuide } from "../../src/application/aidt-stages/save-workflow";
import { authorizedRoundIntent, roundInstruction } from "../../src/application/aidt-stages/guide-round";

describe("workshop round graph", () => {
  it.each([1,2,3,4,5,6,7] as const)("closes and reopens an incomplete stage %s without publishing or inventing answers", async stageId => {
    const input = { stageId, artifactRevision: 4, record: {revision: 0, sourceKey:"source", confirmed:{}, proposal:null},
      config: () => ({fields:AIDT_GUIDE_FIELDS[stageId],waiting:() => null}) };
    let result = await runAidtGuide(input);
    for (const [action, phase] of [["requestEnd","choosing"],["endDirect","review"],["confirmRound","closed"],["resumeRound",undefined]] as const) {
      result = await runAidtGuide({...input, record:result.record, command:AidtGuideCommand.parse({
        action, expectedRevision:result.record.revision, expectedArtifactRevision:4, operationId:crypto.randomUUID() })});
      expect(result.view.round?.phase).toBe(phase);
      if (phase) expect(result.view.round?.missing).toContain(AIDT_GUIDE_FIELDS[stageId][0].id);
      expect(result.view.confirmed).toEqual({});
      expect(result.view.phase).not.toBe("ready");
    }
  });
  it.each([
    [1, "scene", "sourceUncertainty"], [2, "goal", "quote"], [3, "hmwText", "observation"],
    [4, "usage", "selectedIdea"], [5, "task", "verificationBasis"], [6, "testGoal", "feedback"], [7, "reflection", "impact"],
  ] as const)("keeps inferred stage %s plans separate from facts, including blocked fields", async (stageId, planned, factual) => {
    const record = { revision: 0, sourceKey: "source", confirmed: {}, proposal: null };
    const fields: readonly AidtGuideField[] = AIDT_GUIDE_FIELDS[stageId];
    const config = () => ({ fields, waiting: (field: AidtGuideField) => field.id === factual ? "请先核对现场来源。" : null });
    const options = { stageId, config, record, artifactRevision: 4, roundBinding: { artifactRevision: 4, evidenceKey: null } };
    const turn = (value: string, expectedRevision: number) =>
      AidtGuideCommand.parse({ action: "message", value, expectedRevision, expectedArtifactRevision: 4, operationId: crypto.randomUUID() });
    const suggestion = { fieldId: planned, value: "可以请团队比较两个备选设计。" };
    const dialogue = { intent: "clarify" as const, answers: [], reply: "请核对。", roundAction: "inferMissing" as const,
      suggestions: [suggestion, {fieldId: factual, value: "未经核实的现场记录"}] };
    const review = await runAidtGuide({ ...options, command: turn("请推理补充剩余信息", 0), dialogue });
    expect(review.view.round).toMatchObject({ phase: "review", mode: "infer", suggestions: [suggestion], blockers: ["请先核对现场来源。"] });
    expect(review.view.round?.missing).toEqual(expect.arrayContaining([planned, factual]));
    expect(review.view.confirmed).toEqual({});
    const confirmed = await runAidtGuide({...options, record: review.record, command: AidtGuideCommand.parse({
      action: "confirmRound", expectedRevision: review.record.revision, expectedArtifactRevision: 4, operationId: crypto.randomUUID(),
    })});
    expect(confirmed.view.confirmed).toEqual({});
    expect(confirmed.view.round).toMatchObject({phase: "closed", suggestions: [suggestion]});
  });
  it("reviews a direct end instruction on the first turn and waits for confirmation", async () => {
    const result = await runAidtGuide({
      stageId: 1, artifactRevision: 4, record: {revision:0, sourceKey:"source", confirmed:{}, proposal:null},
      config:() => ({fields:AIDT_GUIDE_FIELDS[1],waiting:() => null}),
      command:AidtGuideCommand.parse({action:"message", value:"直接结束本轮", expectedRevision:0, expectedArtifactRevision:4, operationId:crypto.randomUUID()}),
      dialogue:{intent:"clarify", answers:[], reply:"请核对。", roundAction:"endDirect"},
    });
    expect(result.view.round).toMatchObject({phase:"review", mode:"direct", missing:AIDT_GUIDE_FIELDS[1].map(field => field.id), suggestions:[]});
    expect(result.view.confirmed).toEqual({});
  });
  it("accepts a withdrawn return reason only in native answers", () => {
    const turn = {operationId: crypto.randomUUID(), expectedRevision: 1, expectedArtifactRevision: 1,
      chatMessageId: "m", runId: "r", message: "撤回当前理由"};
    const interpreted = {intent:"correct", reply:"已撤回。", answers:[{fieldId:"returnReason", value:""}]};
    expect(AidtNativeGuideTurn.safeParse({...turn, interpreted}).success).toBe(true);
    expect(AidtNativeGuideTurn.safeParse({...turn, interpreted:{...interpreted, answers:[{fieldId:"returnStep",value:""}]}}).success).toBe(false);
    expect(AidtNativeGuideTurn.safeParse({...turn, interpreted:{...interpreted, suggestions:interpreted.answers}}).success).toBe(false);
  });
  it("retains a long native chat input while keeping extracted fields and legacy commands bounded", () => {
    const message = "访谈记录\n".repeat(600) + "最后一段";
    const scope = {operationId:crypto.randomUUID(), expectedRevision:1, expectedArtifactRevision:1};
    const turn = {...scope, message, chatMessageId:"m", runId:"r", interpreted:{intent:"clarify", answers:[], reply:"请说明来源。"}};
    expect(AidtNativeGuideTurn.parse(turn).message).toBe(message);
    expect(AidtNativeGuideTurn.safeParse({...turn, interpreted:{...turn.interpreted, answers:[{fieldId:"people",value:message}]}}).success).toBe(false);
    expect(AidtGuideCommand.safeParse({...scope, action:"message", value:message}).success).toBe(false);
  });
  it("excludes ambiguous mentions and model confirmations", () => {
    for (const message of ["不要结束本轮","可以结束本轮吗？","他说‘结束本轮’","结束本轮是什么意思","这轮先到这里，我不想结束本轮","如果说这轮先到这里，我想结束本轮"]) expect(roundInstruction(message)).toBeUndefined();
    for (const message of ["什么时候结束本轮", "能不能结束", "如果结束本轮我会错过什么", "他说“结束本轮”"]) {
      expect(authorizedRoundIntent(message, "requestEnd")).toBe(false);
    }
    expect(roundInstruction("请推理补充剩余信息")).toBe("inferMissing");
    expect(roundInstruction("直接结束本轮")).toBe("endDirect");
    expect(roundInstruction("请结束本轮")).toBe("requestEnd");
    expect(roundInstruction("这轮先到这里，我想结束本轮。")).toBe("requestEnd");
    expect(authorizedRoundIntent("这轮先到这里，我想结束本轮。","endDirect")).toBe(false);
    expect(AidtNativeGuideTurn.safeParse({operationId:crypto.randomUUID(),expectedRevision:1,expectedArtifactRevision:1,
      chatMessageId:"m",runId:"r",message:"直接结束",interpreted:{intent:"clarify",answers:[],reply:"好",roundAction:"confirmRound"}}).success).toBe(false);
  });
});
