import { describe, expect, it } from "vitest";
import { CloudAidtWorkshopStore, createStarterWorkshop } from "@/lib/aidt/cloud-aidt-store";
import { managedTask, managedTopicTask } from "@/lib/aidt/group-managed-task";

const turns = ["你哈后", "未来的教学", "如何更好的做贝壳", "备课", "是老师的用户", "不是“你哈后”，用户是老师"];
const corrected = { 目标用户: "老师", 具体场景: "未来的教学", 遇到的问题: "备课" };
function start(ws = createStarterWorkshop()) {
  const store = new CloudAidtWorkshopStore(ws);
  const say = (message: string) => store.addStepMessage(ws.id, 0, message, "zh")!.reply;
  const revise = (feedback: string) => store.applyStepAction(ws.id, 0, { action: "regenerate_candidates", feedback });
  return { ws, step: ws.steps[0]!, say, revise };
}
function oldDraft() {
  const ws = createStarterWorkshop();
  const step = ws.steps[0]!;
  step.fields = { 目标用户: "你哈后", 具体场景: "未来的教学", 遇到的问题: "如何更好的做贝壳" };
  step.notes = turns.slice(0, 3).map(value => ({ value, reply: "请继续", timestamp: ws.updatedAt, aiPowered: false }));
  step.candidates = ["你哈后做贝壳？", "你哈后怎样做贝壳？", "你哈后上次做贝壳？"];
  return ws;
}

describe("Step 01 corrections", () => {
  it("understands the reported conversation without creating a person from a greeting or a theme", () => {
    const { step, say, ws } = start();
    expect(say(turns[0]!)).toContain("你好");
    expect(step.notes[0]?.guideOnly).toBe(true);
    expect(step.fields).toEqual({});
    expect(say(turns[1]!)).toMatch(/未来的教学.*谁/);
    expect(step.fields).toEqual({ 具体场景: "未来的教学" });
    expect(say(turns[2]!)).toContain("目标用户");
    expect(step.candidates).toBeNull();
    expect(say(turns[3]!)).toContain("备课");
    expect(step.fields).toEqual({ 具体场景: "未来的教学", 遇到的问题: "备课" });
    expect(step.candidates).toBeNull();
    for (const input of turns.slice(4)) {
      expect(say(input)).toContain("老师");
      expect(step.notes.at(-1)?.guideOnly).toBeFalsy();
      expect(step.fields).toEqual(corrected);
      expect(new Set(step.candidates).size).toBe(3);
      for (const q of step.candidates!) {
        expect(q).toContain("老师");
        expect(q).toContain("备课");
        expect(q).not.toMatch(/你哈后|贝壳|用户是/);
      }
    }
    expect(step.notes.map(n => n.value)).toEqual(turns);
    expect(start(structuredClone(ws)).step).toMatchObject({ fields: corrected, chosen: null, canConfirm: false });
  });

  it("repairs an existing unselected draft through chat and keeps discarded material out of regeneration", () => {
    const { ws, step, say, revise } = start(oldDraft());
    say("备课");
    expect(step.fields["遇到的问题"]).toBe("备课");
    expect(say("不是“你哈后”，用户是老师")).toContain("老师");
    expect(step.fields).toEqual(corrected);
    const task = managedTask(ws, 0, "message", { message: turns[5] })!;
    expect(task.prompt).not.toMatch(/你哈后|贝壳/);
    expect(task.prompt).toContain("老师");
    expect(task.prompt).toContain("备课");
    revise("更简洁，更短，更口语");
    expect(step.fields).toEqual(corrected);
    revise("");
    expect(step.candidates?.every(q => q.includes("老师") && q.includes("备课"))).toBe(true);
    expect(managedTask(ws, 0, "regenerate_candidates", {})!.prompt).not.toMatch(/你哈后|贝壳/);
    expect(step.notes[0]?.value).toBe("你哈后");
  });

  it("accepts independent field corrections in feedback and compound chat turns", () => {
    const { step, say, revise, ws } = start(oldDraft());
    revise("不是贝壳，是备课");
    revise("用户是老师");
    expect(step.fields).toEqual(corrected);
    expect(step.candidates?.every(q => q.includes("老师") && q.includes("备课"))).toBe(true);
    expect(managedTask(ws, 0, "regenerate_candidates", { feedback: "不是你哈后，用户是老师" })!.prompt).not.toContain("你哈后");
    say("场景改为教研会，问题改为时间不够");
    expect(step.fields).toEqual({ 目标用户: "老师", 具体场景: "教研会", 遇到的问题: "时间不够" });
    expect(step.candidates?.join("")).not.toMatch(/备课|未来的教学/);
  });

  it("asks for clarification instead of saving speculative roles and situations", () => {
    const { step, say } = start();
    for (const input of ["用户是不是老师", "场景是不是教学", "问题是不是备课"]) say(input);
    expect(step.fields).toEqual({});
    expect(step.candidates).toBeNull();
  });

  it("does not infer a correction from a question, an unrelated remark or an arbitrary short word", () => {
    const { step, say } = start(oldDraft());
    const prior = structuredClone(step);
    expect(say("不太对")).toContain("调整");
    for (const input of ["备课", "用户是老师吗？", "你觉得用户是老师吗", "举个例子", "换一个"]) say(input);
    expect(step.fields).toEqual(prior.fields);
    expect(step.candidates).toEqual(prior.candidates);
    expect(step.notes.slice(3).every(n => n.guideOnly)).toBe(true);
  });

  it("uses the explicitly named field even when another field is missing, without positional model guesses", () => {
    const { step, say, ws } = start();
    for (const message of ["未来的教学", "如何更好地做实验", "备课", "用户是老师"]) {
      expect(managedTopicTask(ws, { message })).toBeNull();
      say(message);
    }
    expect(step.fields).toEqual(corrected);
    const group = start();
    group.say("学生");
    group.say("目标用户改为老师");
    expect(group.step.fields).toEqual({ 目标用户: "老师" });
  });

  it.each([true, false])("keeps chosen cards intact until explicitly reopened, confirmed=%s", confirmed => {
    const { step, say } = start(oldDraft());
    step.chosen = step.candidates![0]!;
    step.ready = step.canConfirm = true;
    step.confirmed = confirmed;
    const prior = structuredClone(step);
    say("不是你哈后，用户是老师");
    say("目标用户：老师");
    expect({ ...step, notes: prior.notes }).toEqual(prior);
  });
});
