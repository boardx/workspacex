import { describe, expect, it } from "vitest";
import { CloudAidtWorkshopStore, createStarterWorkshop } from "@/lib/aidt/cloud-aidt-store";
import { managedTask, managedTopicTask } from "@/lib/aidt/group-managed-task";

function group() {
  const ws = createStarterWorkshop();
  const store = new CloudAidtWorkshopStore(ws);
  const say = (input: string, lang = "zh") => store.addStepMessage(ws.id, 0, input, lang)!.reply;
  const choose = () => store.applyStepAction(ws.id, 0, { action: "choose_topic", index: 1 });
  return { ws, step: ws.steps[0]!, say, choose };
}

describe("Step 01 facilitation", () => {
  it("answers the three reported questions, then helps the group identify a genuine incident", () => {
    const { step, say, choose, ws } = group();
    expect(say("你好吗？")).toContain("你好");
    expect(say("你可以做什么")).toContain("引导师");
    expect(say("用户是什么意思？")).toMatch(/亲身经历.*学生.*师傅/);
    expect(step.notes.every(n => n.guideOnly && !n.aiPowered)).toBe(true);
    expect(step).toMatchObject({ fields: {}, chosen: null, ready: false, canConfirm: false, candidates: null });
    expect(say("学生")).toMatch(/学生.*具体场景/);
    expect(say("请问，什么叫场景？")).toContain("学生");
    expect(step.fields).toEqual({ 目标用户: "学生" });
    expect(say("午休在食堂排队")).toContain("遇到的问题");
    expect(say("能举个例子吗？")).toContain("午休在食堂排队");
    expect(step.candidates).toBeNull();
    expect(say("不知道要等多久")).toContain("猜想");
    expect(step.fields).toEqual({ 目标用户: "学生", 具体场景: "午休在食堂排队", 遇到的问题: "不知道要等多久" });
    expect(new Set(step.candidates).size).toBe(3);
    expect(step.candidates?.join("")).not.toMatch(/你好|师傅|什么意思|可以做什么|例子|举个/);
    const options = [...step.candidates!];
    expect(say("三个命题有什么区别？")).toContain("候选命题");
    expect(step.candidates).toEqual(options);
    choose();
    for (const confirmed of [false, true]) {
      step.confirmed = confirmed;
      const before = structuredClone({ ...step, notes: [], report: ws.report });
      expect(say("什么是痛点？")).toContain(confirmed ? "已确认" : "问题方向卡");
      expect({ ...step, notes: [], report: ws.report }).toEqual(before);
    }
    const revise = managedTask(ws, 0, "regenerate_candidates", { feedback: "聚焦时间" })!;
    expect(revise.prompt).toContain("不知道要等多久");
    expect(revise.prompt).not.toMatch(/你好|举个例子|痛点|什么意思/);
  });

  it.each(["请问用户指的是什么", "我不知道怎么填", "请解释一下", "帮我举个例子", "你觉得呢？", "你们是怎么工作的？",
    "什么是设计思维？", "我不知道该说什么", "我也不知道", "What can you do?", "Hello!", "Hi there!", "Hello there",
    "What does user mean?", "How do I start?", "   ", "？？？"])(
    "keeps a conversation turn out of the brief: %s", input => {
      const { say, step } = group();
      expect(say(input, /[a-z]/i.test(input) ? "en" : "zh")).not.toContain("已记录");
      expect(step.notes[0]).toMatchObject({ guideOnly: true, value: input });
      expect(step.fields).toEqual({});
      expect(step.candidates).toBeNull();
    });

  it("requires facts from the current turn and a complete brief before accepting managed candidates", () => {
    const { ws, step } = group();
    const message = "刚上中学的孩子午休去食堂，每次都要排很久";
    const task = managedTopicTask(ws, { message })!;
    const fields = { 目标用户: "刚上中学的孩子", 具体场景: "午休去食堂", 遇到的问题: "排很久" };
    const candidates = ["排队时做了哪些事？", "如何挑选队伍？", "等不及时怎么办？"];
    const reply = "听起来时间很紧。";
    const apply = (facts: Record<string, string>, options = candidates) =>
      task.apply(JSON.stringify({ reply, fields: facts, candidates: options }), "org-model");
    expect(() => apply({ ...fields, 目标用户: "餐厅员工" })).toThrow();
    expect(() => apply({ 目标用户: fields.目标用户 })).toThrow();
    expect(() => apply(fields, ["重复", "重复", "重复"])).toThrow();
    expect(step.fields).toEqual({});
    expect(step.notes).toHaveLength(0);
    apply(fields);
    expect(step).toMatchObject({ fields, candidates, chosen: null, ready: false, canConfirm: false });
  });

  it("distinguishes spoken questions without punctuation from a reported difficulty", () => {
    const { step, say } = group();
    expect(say("在不在啊")).toContain("你好");
    expect(say("说说你能做什么")).toContain("引导师");
    expect(say("这里的用户指的是谁")).toContain("亲身经历");
    expect(step.fields).toEqual({});
    expect(step.candidates).toBeNull();
    say("目标用户是指老人");
    say("具体场景是指医院挂号");
    say("我不知道怎么填写医保表");
    expect(step.fields).toEqual({ 目标用户: "老人", 具体场景: "医院挂号", 遇到的问题: "我不知道怎么填写医保表" });
    expect(step.candidates).toHaveLength(3);
  });

  it("leaves legacy facts and candidates intact when only a prefix sounds like help", () => {
    const ws = createStarterWorkshop();
    const step = ws.steps[0]!;
    const value = "我不知道该怎么换乘地铁";
    step.fields = { 目标用户: "游客", 具体场景: "火车站", 遇到的问题: value };
    step.notes = [{ value, aiPowered: false, timestamp: ws.updatedAt,
      reply: `已收到「${value}」。请比较三个方向，选择一个能在现场观察和验证的命题。` }];
    step.candidates = ["换乘方式", "找站台", "咨询路线"];
    const before = structuredClone(step);
    expect(new CloudAidtWorkshopStore(ws).get(ws.id)!.steps[0]).toEqual(before);
  });

  it("keeps a mixed greeting and actual statement, explicit quotations and custom questions usable", () => {
    const { step, say } = group();
    say("你好，我想帮助学生在食堂排队时不知道要等多久。");
    expect(step.fields).toEqual({ 目标用户: "学生", 具体场景: "食堂排队", 遇到的问题: "不知道要等多久" });
    say("遇到的问题：不知道该问谁？");
    expect(step.fields["遇到的问题"]).toBe("不知道该问谁？");
    say("自拟命题：学生如何判断自己来不来得及吃饭？");
    expect(step.canConfirm).toBe(true);
    expect(step.chosen).toBe("学生如何判断自己来不来得及吃饭？");
    say("谢谢");
    expect(step.chosen).toBe("学生如何判断自己来不来得及吃饭？");
  });

  it("does not make an unstructured English chat sentence a complete research brief", () => {
    const { step, say } = group();
    say("There are very long queues every day", "en");
    expect(step.candidates).toBeNull();
    expect(step.fields["目标用户"]).toBeUndefined();
    expect(say("What is a user?", "en")).toContain("first-hand");
  });

  it("repairs only auto-recorded, unselected legacy drafts and retains the conversation", () => {
    const old = createStarterWorkshop();
    const step = old.steps[0]!;
    const messages = ["你好吗？", "你可以做什么", "用户是什么意思？"];
    const replies = [
      "已记录「你好吗？」。请补充「具体场景」。",
      "已记录「你好吗？ · 你可以做什么」。请补充「遇到的问题」。",
      "已收到「用户是什么意思？」。请比较三个方向，选择一个能在现场观察和验证的命题。",
    ];
    step.notes = messages.map((value, i) => ({ value, aiPowered: false, reply: replies[i]!, timestamp: old.updatedAt }));
    step.fields = { 目标用户: messages[0]!, 具体场景: messages[1]!, 遇到的问题: messages[2]! };
    step.candidates = ["a", "b", "c"];
    const chosen = structuredClone(old);
    chosen.steps[0]!.chosen = "a";
    const changed = structuredClone(old);
    changed.steps[0]!.fields["目标用户"] = "学生";
    function reload(data: typeof old) { return new CloudAidtWorkshopStore(data).get(data.id)!.steps[0]!; }
    expect(reload(chosen).candidates).toEqual(["a", "b", "c"]);
    expect(reload(changed).fields).toEqual({ 目标用户: "学生" });
    expect(reload(old)).toMatchObject({ fields: {}, candidates: null, chosen: null });
    expect(step.notes.map(n => n.value)).toEqual(messages);
    expect(step.notes.every(n => n.guideOnly)).toBe(true);
    expect(reload(old).fields).toEqual({});
  });
});
