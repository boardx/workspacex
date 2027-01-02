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

describe("revising a workshop one turn at a time", () => {
  it("revises the interview brief, then records only the active participant's own evidence", () => {
    const { ws, say } = setup();
    const s = ws.steps[1]!;
    say(1, "访谈对象：老师");
    expect(say(1, "访谈目标改为备课流程")).toContain("备课流程");
    say(1, "访谈对象改为初中老师");
    say(1, "你上次备课时先做了什么？");
    say(1, "第一个");
    say(1, "请确认提纲");
    expect(s.fields).toMatchObject({ 访谈对象: "初中老师", 想了解什么: "备课流程" });
    expect(s.studentQuestion).toBe("你上次备课时先做了什么？");
    expect(s.guideDraft?.主要问题).toContain("你上次备课时先做了什么");
    const store = new CloudAidtWorkshopStore(ws);
    store.applyStepAction(ws.id, 1, { action: "confirm_guide" });
    store.applyStepAction(ws.id, 1, { action: "add_interview" });
    const first = structuredClone(s.interviews[0]);
    Object.assign(s.interviews[1]!, { transcript: "我先找教材。", context: "在教室" });
    expect(say(1, "一句原话：我先找教案")).toContain("没有找到");
    expect(s.interviews[1]!.selectedQuote).toBe("");
    say(1, "一句原话：我先找教材");
    expect(store.addStepMessage(ws.id, 1, "观察到的行为改为翻书")?.generateDiscoveryCard).toBe(true);
    expect(s.interviews[0]).toEqual(first);
    expect(s.interviews[1]).toMatchObject({ selectedQuote: "我先找教材", behavior: "翻书", context: "在教室" });
    expect(s.fields["一句原话"]).toBe("");
  });

  it("updates the active persona, then requires a new choice only after the HMW changes", () => {
    const { ws, say } = setup();
    const s = ws.steps[2]!;
    const draft = { id: "1", name: "王老师", role: "老师", scene: "办公室", coreNeed: "找课件",
      outcome: "准时下课", barrier: "资源少", summary: "教师", details: { 目标和需求: ["找课件", "准时下课"] } };
    s.personaCandidates = [draft, { ...structuredClone(draft), id: "2" }];
    s.activePersonaId = draft.id;
    say(2, "核心需求改为快速找到合适的教材");
    expect(s.personaDetails?.["目标和需求"]).toEqual(["快速找到合适的教材", "准时下课"]);
    expect(s.personaCandidates[1]!.coreNeed).toBe("找课件");
    Object.assign(s, { personaConfirmed: true, personaChosen: "王老师", hmwChoice: "如何找到教材？", canConfirm: true });
    s.fields["HMW问题"] = s.hmwChoice!;
    say(2, "设计问题改为如何找到教材？");
    expect(s.canConfirm).toBe(true);
    say(2, "设计问题改为我们如何帮助老师更快备课？");
    say(2, "第二个");
    expect(s).toMatchObject({ hmwChoice: null, canConfirm: false, hmwOriginal: "我们如何帮助老师更快备课？" });
    expect(s.fields["HMW问题"]).toBeUndefined();
    expect(new Set(s.hmwRewrites).size).toBe(3);
    expect(s.hmwRewrites.every(q => q.includes("老师更快备课"))).toBe(true);
  });

  it("distinguishes replacement from a new idea and leaves existing votes alone", () => {
    const { ws, say } = setup();
    say(3, "备课日历");
    say(3, "教材夹");
    say(3, "上一个点子改为共享教案夹");
    expect(ws.steps[3]!.ideas.sketches).toEqual(["备课日历", "共享教案夹"]);
    say(3, "Change the last idea to Shared notes", "en");
    const ideas = ws.steps[3]!.ideas;
    expect(ideas.sketches).toEqual(["备课日历", "Shared notes"]);
    ideas.phase = "scamper";
    ideas.method = "S";
    say(3, "替换提醒渠道");
    say(3, "加入提醒");
    say(3, "上一个点子改为提醒备课");
    expect(ideas.variants).toEqual([{ method: "S", detail: "替换提醒渠道" }, { method: "S", detail: "提醒备课" }]);
    ideas.votes = { "Shared notes": 1 };
    expect(say(3, "上一个点子改为错题本")).toContain("投票");
    expect(ideas.sketches).toEqual(["备课日历", "Shared notes"]);
    expect(ideas.votes).toEqual({ "Shared notes": 1 });
  });

  it("keeps prototype edits on target and doesn't replay obsolete versions to a model", () => {
    const { ws, say } = setup();
    say(4, "看课表");
    say(4, "展示图说明：页面右上角有搜索框");
    const message = "原型用途改为搜索教案";
    expect(say(4, message)).toContain("搜索教案");
    expect(managedTask(ws, 4, "message", { message })!.prompt).not.toContain("看课表");
    for (const question of ["这个怎么改？", "能帮我吗？", "什么是目标用户？", "帮我看看行吗？",
      "第一步是什么意思？", "测试目标改为检查备课", "原型用途改为老师备课可以吗？"]) {
      say(4, question);
      expect(ws.steps[4]!.notes.at(-1)?.guideOnly).toBe(true);
    }
    expect(ws.steps[4]!.fields).toEqual({ 原型用途: "搜索教案", 展示图说明: "页面右上角有搜索框" });
  });

  it.each(["问题", "△ 操作卡点", "Friction"])("classifies observations as %s and keeps the goal and improvement separate", label => {
    const { ws, say } = setup();
    const s = ws.steps[5]!;
    say(5, "看课表");
    say(5, "测试目标改为能否独立查找教案");
    expect(s.fields["现场反馈"]).toBeUndefined();
    say(5, "老师反复查看菜单");
    expect(s.canConfirm).toBe(false);
    expect(say(5, label)).toContain("老师反复查看菜单");
    expect(s.feedbackGrid?.negative).toBe("老师反复查看菜单");
    say(5, "本轮改进：突出搜索框");
    say(5, "本轮改进改为把搜索框移到首屏");
    expect(say(5, "现场反馈改为猜测")).toContain("格子");
    expect(s.canConfirm).toBe(true);
    expect(s.fields).toMatchObject({ 测试目标: "能否独立查找教案", 现场反馈: "老师反复查看菜单", 本轮改进: "把搜索框移到首屏" });
    expect(s.feedbackGrid?.negative).toBe("老师反复查看菜单");
  });
});
