import { describe, expect, it } from "vitest";
import { CloudAidtWorkshopStore, createStarterWorkshop } from "@/lib/aidt/cloud-aidt-store";
import { managedTask } from "@/lib/aidt/group-managed-task";

function setup() {
  const ws = createStarterWorkshop();
  const store = new CloudAidtWorkshopStore(ws);
  const say = (index: number, message: string, lang = "zh") => store.addStepMessage(ws.id, index, message, lang)!.reply;
  return { ws, say };
}

describe("workshop facilitator turns", () => {
  it.each([
    [1, "怎么做访谈？", "访谈"], [2, "HMW 是什么？", "HMW"], [3, "能给个例子吗？", "示例"],
    [4, "我该怎么做原型？", "原型"], [5, "下一步做什么？", "测试"],
  ] as const)("keeps a request for guidance off the card at index %i", (index, question, expected) => {
    const { ws, say } = setup();
    const step = ws.steps[index]!;
    const before = structuredClone(step);
    const reply = say(index, question);
    expect(reply).toContain(expected);
    expect(reply.match(/？/gu)?.length ?? 0).toBeLessThanOrEqual(1);
    expect(step).toEqual({ ...before, notes: [expect.objectContaining({ value: question, guideOnly: true, reply })] });
  });

  it("keeps real questions, including labelled feedback, as workshop material", () => {
    const { ws, say } = setup();
    say(1, "学生拟题：你上次如何安排访谈？");
    expect(ws.steps[1]!.studentQuestion).toBe("你上次如何安排访谈？");
    ws.steps[2]!.personaConfirmed = true;
    const hmw = "我们如何帮助乘客提前知道发车时间？";
    say(2, hmw);
    expect(ws.steps[2]!.hmwOriginal).toBe(hmw);
    say(3, "在站台加一块倒计时牌怎么样？");
    expect(ws.steps[3]!.ideas.sketches).toEqual(["在站台加一块倒计时牌怎么样？"]);
    say(5, "用户能否在十秒内找到发车时间？");
    say(5, "现场反馈：我该怎么找到下一班车？");
    expect(ws.steps[5]!.fields).toMatchObject({ 测试目标: "用户能否在十秒内找到发车时间？", 现场反馈: "我该怎么找到下一班车？" });
    say(5, "受访者问我该怎么写反馈？");
    expect(ws.steps[5]!.fields["现场反馈"]).toBe("受访者问我该怎么写反馈？");
  });

  it("distinguishes an open request for help from the answer to that follow-up", () => {
    const { ws, say } = setup();
    say(1, "我们如何开展访谈？");
    expect(ws.steps[1]!.guideDraft).toBeNull();
    say(4, "这里应该怎么填？");
    expect(ws.steps[4]!.fields).toEqual({});
    say(4, "Prototype Purpose: Compare route times", "en");
    expect(ws.steps[4]!.fields).toEqual({ 原型用途: "Compare route times" });
    say(5, "Testing Goal: Can the rider read the timetable?", "en");
    expect(ws.steps[5]!.fields).toEqual({ 测试目标: "Can the rider read the timetable?" });
  });

  it("keeps an English HMW example separate from an actual student draft", () => {
    const { ws, say } = setup();
    ws.steps[2]!.personaConfirmed = true;
    const draft = "How might we help passengers find the next train?";
    say(2, draft, "en");
    const before = structuredClone(ws.steps[2]!.hmwRewrites);
    const reply = say(2, "Could you give me an HMW example?", "en");
    expect(reply).toMatch(/example/i);
    expect(reply).not.toContain("Suggested next moves");
    expect(ws.steps[2]).toMatchObject({ hmwOriginal: draft, hmwRewrites: before });
  });

  it("asks for the missing item without copying an answer across unrelated fields", () => {
    const { ws, say } = setup();
    expect(say(1, "公交乘客")).toContain("访谈目标");
    say(2, "能在站外确认下一班车还有多久");
    expect(ws.steps[2]!.fields).toEqual({ 核心需求: "能在站外确认下一班车还有多久" });
    expect(say(4, "原型用途：查下一班车")).toContain("草图");
    expect(ws.steps[4]!.fields).toEqual({ 原型用途: "查下一班车" });
    say(4, "展示图说明：倒计时显示在站点下方");
    expect(ws.steps[4]!.fields).toEqual({ 原型用途: "查下一班车", 展示图说明: "倒计时显示在站点下方" });
    expect(say(5, "现场反馈：乘客看了两次手表")).toContain("测试目标");
    expect(ws.steps[5]!.fields["测试目标"]).toBeUndefined();
    expect(ws.steps[5]!.fields["现场反馈"]).toBe("乘客看了两次手表");
    expect(say(5, "测试目标：独立查出等待时间")).toContain("哪一格");
    expect(ws.steps[5]!.canConfirm).toBe(false);
  });

  it("uses only the current and confirmed upstream material for coaching", () => {
    const { ws, say } = setup();
    ws.steps[2]!.hmwChoice = "如何让乘客看清发车时间？";
    ws.steps[1]!.fields["一句原话"] = "无关原话";
    ws.steps[4]!.fields["原型用途"] = "后续原型";
    const message = "先试一个电子时刻表";
    say(3, message);
    const task = () => managedTask(ws, 3, "message", { message })!;
    expect(task().prompt).not.toMatch(/如何让乘客|无关原话|后续原型/);
    ws.steps[2]!.confirmed = true;
    expect(task().prompt).toContain("乘客");
    expect(task().prompt).not.toMatch(/无关原话|后续原型/);
  });

  it("protects confirmed work when the group returns with a question", () => {
    const { ws, say } = setup();
    for (const [index, step] of ws.steps.entries()) {
      step.confirmed = true;
      step.fields = { 现场反馈: "原文" };
      const before = structuredClone(step);
      say(index, "下一步怎么做？");
      expect(step).toEqual({ ...before, notes: [expect.objectContaining({ guideOnly: true })] });
    }
  });
});
