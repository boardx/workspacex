import { describe, expect, it } from "vitest";
import { CloudAidtWorkshopStore } from "@/lib/aidt/cloud-aidt-store";

function workshop() {
  const store = new CloudAidtWorkshopStore();
  const { id, steps, artifacts } = store.create({ title: "访谈练习" }).workshop;
  const input = (value: string, lang = "zh") => store.addStepMessage(id, 1, value, lang)!;
  const topic = (value: string) => store.addStepMessage(id, 0, "自拟命题：" + value);
  const guide = () => steps[1]!.guideDraft!;
  return { id, store, steps, artifacts, input, topic, guide };
}

describe("AIDT scene-based interview guide", () => {
  it("handles a spoken request before and after confirmation without creating another participant", () => {
    const { store, id, steps, guide, input } = workshop();
    const step = steps[1]!;
    store.addStepMessage(id, 0, "目标用户：创业者，具体场景：创新创业，遇到的问题：验证付费假设");
    store.applyStepAction(id, 0, { action: "choose_topic", index: 0 });
    input("你先帮我生成一些访谈问题");
    expect(step.fields["访谈对象"]).toBe("创业者");
    expect(step.fields["想了解什么"]).toBe(steps[0]!.chosen);
    const first = guide();
    store.applyStepAction(id, 1, { action: "confirm_guide" });
    const active = step.activeInterviewId;
    Object.assign(step.interviews[0]!, { transcript: "客户要求先试用", selectedQuote: "先试用", context: "报价时" });
    const records = structuredClone(step.interviews);
    for (const note of ["客户说请帮我生成访谈问题", "一句原话：重新生成访谈问题", "不要重新生成访谈问题", "你写访谈问题，我来拍照。"]) {
      input(note);
      expect(step.ready).toBe(true);
      expect(guide()).toEqual(first);
    }
    expect(input("我重新生成一份。 新的访谈问题。").reply).toContain("V2");
    const second = guide();
    expect(second.主要问题).not.toEqual(first.主要问题);
    expect(second.扩展问题).not.toEqual(first.扩展问题);
    expect(second.主要问题).toMatch(/客户|报价|付费/);
    expect(step).toMatchObject({ ready: false, canConfirm: false, guideVersion: 2 });
    expect(input("帮我重新生成一份新的访谈问题。").reply).toContain("V3");
    expect(guide()).not.toEqual(second);
    store.applyStepAction(id, 1, { action: "confirm_guide" });
    expect(step).toMatchObject({ ready: true, canConfirm: true, activeInterviewId: active });
    expect(step.interviews).toEqual(records);
    expect(input("我需要重新生成访谈问题").reply).toContain("V4");
    store.applyStepAction(id, 1, { action: "confirm_guide" });
    store.applyStepAction(id, 1, { action: "confirm_step" });
    const locked = guide();
    input("请重新生成访谈问题");
    expect(step.confirmed).toBe(true);
    expect(guide()).toEqual(locked);
  });

  it("keeps a legacy single interview visible after regenerating and confirming the guide", () => {
    const { id, store, input, steps } = workshop();
    const step = steps[1]!;
    Object.assign(step, {
      ready: true, activeInterviewId: "legacy", interviews: undefined,
      fields: { 访谈对象: "教师", 用户原话: "我会核对答案", 主要行为: "翻书", 当时情境: "备课" },
      interviewTranscript: "我会核对答案，再选例题。", interviewQuotes: ["我会核对答案"],
      discoveryPhoto: "data:image/png;base64,AA==",
    });
    input("重新生成访谈问题");
    store.applyStepAction(id, 1, { action: "confirm_guide" });
    expect(step).toMatchObject({
      activeInterviewId: "legacy", canConfirm: true,
      interviews: [{
        id: "legacy", interviewee: "教师", selectedQuote: "我会核对答案", behavior: "翻书", context: "备课",
        transcript: "我会核对答案，再选例题。", quoteOptions: ["我会核对答案"], photoDataUrl: "data:image/png;base64,AA==",
      }],
    });
  });

  it("recovers a legacy command in the brief, accepts a focus, and preserves student questions", () => {
    const { id, store, input, steps, guide } = workshop();
    store.addStepMessage(id, 0, "目标用户：初中教师，具体场景：备课，遇到的问题：选择教学材料");
    const step = steps[1]!;
    step.fields["访谈对象"] = "你先帮我生成一些访谈问题";
    step.studentQuestion = "是谁推荐了这份材料？";
    step.ready = true;
    input("重新生成访谈提纲，追问怎样修改例题");
    expect(step.fields["访谈对象"]).toBe("初中教师");
    expect(guide().主要问题).toContain(step.studentQuestion);
    expect(guide().主要问题).toContain("修改例题");
    expect(JSON.stringify(guide())).not.toMatch(/生成访谈|访谈问题/);
  });

  it("can request another set for an unlisted topic in English", () => {
    const { input, guide, steps } = workshop();
    input("Interviewee: Artists; Interview Goal: plein air painting", "en");
    const first = guide();
    steps[1]!.ready = true;
    input("Please regenerate the interview questions.", "en");
    expect(guide().主要问题).not.toEqual(first.主要问题);
    expect(guide().扩展问题).not.toEqual(first.扩展问题);
    expect(guide().主要问题).toContain("plein air painting");
  });

  it("uses the selected research question, even with the same audience and project", () => {
    const { store, id, steps, guide, input } = workshop();
    store.addStepMessage(id, 0, "目标用户：创业者，具体场景：创新创业，遇到的问题：商业模式与增长飞轮");
    const drafts = [0, 1, 2].map(index => {
      store.applyStepAction(id, 0, { action: "choose_topic", index });
      expect(input("访谈对象：创业者").aiPowered).toBe(false);
      expect(guide().主要问题).not.toContain(steps[0]!.chosen!);
      return guide();
    });
    expect(drafts[0]!.主要问题).toMatch(/价格.*对方/);
    expect(drafts[0]!.扩展问题).toMatch(/口头认可.*实际购买/);
    expect(drafts[1]!.主要问题).toContain("第一次打开");
    expect(drafts[1]!.扩展问题).toContain("操作记录");
    expect(drafts[2]!.主要问题).toContain("复购");
    expect(drafts[2]!.扩展问题).toContain("推荐");
    expect(steps[1]!.guideVersion).toBe(3);
    input("访谈对象：潜在客户，想了解什么：付费意愿");
    expect(guide().主要问题).toContain("买还是不买");
    expect(guide().扩展问题).toContain("比较");
    expect(guide().主要问题).not.toContain("潜在客户");
  });

  it("supports separate turns, honors goals and student questions, and keeps confirmed guides stable", () => {
    const { store, id, input, steps, guide, artifacts } = workshop();
    store.addStepMessage(id, 0, "果农，凌晨在收购站排队，不知道还要等多久");
    store.applyStepAction(id, 0, { action: "choose_topic", index: 0 });
    input("果农");
    expect(guide().主要问题).toContain("过磅");
    expect(guide().扩展问题).toContain("果子");
    input("想了解什么：如何判断采摘时间");
    input("学生拟题：上次是谁告诉你可以发车了？");
    expect(steps[1]!.fields).toMatchObject({ 访谈对象: "果农", 想了解什么: "如何判断采摘时间" });
    expect(guide().主要问题).toContain("判断采摘时间");
    expect(guide().主要问题).toContain("上次是谁告诉你可以发车了？");
    const before = guide();
    store.saveArtifact(id, 1, "自行编辑的问题");
    store.applyStepAction(id, 1, { action: "confirm_guide" });
    input("这是受访者的回答");
    expect(artifacts.drafts[1]).toBe("自行编辑的问题");
    expect(artifacts.saved[1]).toBe(artifacts.drafts[1]);
    expect(guide()).toEqual(before);
  });

  it("grounds both sections in a previously unseen activity and distinguishes custom topics", () => {
    const { store, id, input, topic, guide } = workshop();
    store.addStepMessage(id, 0, "目标用户：体验者，具体场景：使用助行器，遇到的问题：看不见前轮");
    topic("体验者在弯道转身时如何避免轮胎打滑？");
    input("我们想采访体验者，想了解如何观察地面情况");
    expect(guide().主要问题).toMatch(/弯道转身.*轮胎打滑/);
    expect(guide().扩展问题).toContain("看不见前轮");
    topic("体验者在狭窄走廊中如何操控方向盘？");
    input("想了解什么：如何观察地面情况");
    expect(guide().主要问题).toMatch(/狭窄走廊.*操控方向盘/);
    expect(guide().扩展问题).toContain("方向盘");
    expect(guide().主要问题).not.toContain("轮胎打滑");
  });

  it("also drafts from the planning discussion without treating its transcript as a person's name", () => {
    const { id, store, steps, guide } = workshop();
    const transcript = "访谈对象：初中教师，想了解什么：教师如何筛选和修改AI生成的教案";
    store.applyStepAction(id, 1, { action: "summarize_activity", transcript });
    expect(steps[1]!.activityLogs.at(-1)?.transcript).toBe(transcript);
    expect(steps[1]!.fields["访谈对象"]).toBe("初中教师");
    expect(guide().主要问题).toMatch(/你是怎么筛选和修改AI生成的教案/);
    expect(guide().扩展问题).toContain("学生");
  });

  it("uses the English interview goal when drafting in English", () => {
    const { input, guide } = workshop();
    input("Interviewee: Bus riders; Interview Goal: waiting at a bus stop", "en");
    expect(guide().主要问题).toMatch(/station/);
    expect(guide().扩展问题).toContain("arrival");
  });
});
