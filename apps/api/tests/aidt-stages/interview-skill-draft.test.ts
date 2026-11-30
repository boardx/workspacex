import { describe, expect, it } from "vitest";
import { AIDT_DEMO_TURN_MARKER, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { aidtSavedEntityContext } from "../../src/application/aidt-stages/entity-thread";
import { projectInterviewSkillDraft } from "../../src/application/aidt-stages/interview-skill-draft";

type Draft = SharedStageValue["content"]["draft"];
const id = "15c7b5e2-9d0e-4b10-bc47-000000000001", second = "15c7b5e2-9d0e-4b10-bc47-000000000002";
const key = "interviewRecord:" + id;
const row = { version: 1, id, code: "U01", original: "", adopted: "", guideConfirmed: false, topic: "茶饮", goal: "", tags: ["学生"], consent: null };
const base: Draft = { fields: { [key]: JSON.stringify(row), ["interviewRecord:" + second]: JSON.stringify({ ...row, id: second, code: "U02" }) }, selectedIdeaId: "", ideas: [] };
const guideTurn = { messageId: "m01", user: "平时怎样选择饮品？", assistant: "### 访谈问题清单（草稿）\n研究重点：了解选择过程\n- 最近一次看菜单是什么时候？\n- 当时先看了什么？" };

describe("S2 durable Skill output", () => {
  it("projects only the current interview and records the exact student original with an unconfirmed draft", () => {
    const after = projectInterviewSkillDraft(base, id, guideTurn)!;
    expect(JSON.parse(after.fields[key]!)).toMatchObject({ original: guideTurn.user, goal: "了解选择过程", tags: ["学生"], guideConfirmed: false, adopted: "最近一次看菜单是什么时候？\n当时先看了什么？" });
    expect(after.fields["interviewRecord:" + second]).toEqual(base.fields["interviewRecord:" + second]);
    expect(projectInterviewSkillDraft(after, id, guideTurn)).toBeNull();
  });
  it("does not capture greetings as original interview questions", () => {
    expect(projectInterviewSkillDraft(base, id, { ...guideTurn, user: "你好！", assistant: "你好，先说说想了解什么。" })).toBeNull();
  });
  it.each([
    "访谈对象：怎么排队的学生", "想了解什么：学生在菜单前需要哪些信息",
    "访谈目标：了解为什么需要改期？", "想了解什么？", "访谈问题初稿：", "访谈问题初稿？",
  ])("does not treat guided background or a blank label as the original question: %s", user => {
    expect(projectInterviewSkillDraft(base, id, { ...guideTurn, user })).toBeNull();
  });
  it.each(["访谈问题初稿：你上次是怎样选择饮品的？", "受访者如何选择饮品？"])(
    "still saves a labeled or natural student-authored question: %s", user => {
      const next = projectInterviewSkillDraft(base, id, { ...guideTurn, user });
      expect(JSON.parse(next!.fields[key]!)).toMatchObject({ original: user });
    });
  it("keeps marked demo context and observations out of participant evidence", () => {
    const fields = { ...base.fields, [key]: JSON.stringify({ ...row, original: "真实问题", guideConfirmed: true, consent: { notes: true } }) };
    const context = "午休十二点在学校食堂", headline = "停在菜单前比较字样";
    expect(projectInterviewSkillDraft({ ...base, fields }, id, {
      messageId: "demo", user: `当时情境：${context}\n${headline}\n${AIDT_DEMO_TURN_MARKER}`,
      assistant: `### 人物发现卡（草稿）\n一句发现：${headline}\n具体情况：${context}`,
    })).toBeNull();
  });
  it("allows a real question to replace an old draft that only contains interview background", () => {
    const original = "想了解什么：学生在菜单前需要哪些信息";
    const draft = { ...base, fields: { ...base.fields, [key]: JSON.stringify({ ...row, original }) } };
    expect(projectInterviewSkillDraft(draft, id, { ...guideTurn, user: "可以给提纲建议吗" })).toBeNull();
    const next = projectInterviewSkillDraft(draft, id, guideTurn);
    expect(JSON.parse(next!.fields[key]!)).toMatchObject({ original: guideTurn.user });
    const mixed = original + "\n当时你先看了哪些信息？";
    const kept = projectInterviewSkillDraft({ ...base, fields: { ...base.fields, [key]: JSON.stringify({ ...row, original: mixed }) } }, id, guideTurn);
    expect(JSON.parse(kept!.fields[key]!)).toMatchObject({ original: mixed });
  });
  it("persists only the student's opening questions during clarification and drafts the guide in a later turn", () => {
    const opening = projectInterviewSkillDraft(base, id, { ...guideTurn, assistant: "打算了解哪类受访者的经历？" })!;
    expect(JSON.parse(opening.fields[key]!)).toMatchObject({ original: guideTurn.user, adopted: "", guideConfirmed: false });
    const next = projectInterviewSkillDraft(opening, id, { ...guideTurn, messageId: "follow-up", user: "这次访谈是午休只有十分钟的学生。" })!;
    expect(JSON.parse(next.fields[key]!)).toMatchObject({ original: guideTurn.user, guideConfirmed: false });
    expect(JSON.parse(next.fields[key]!).adopted).not.toBe("");
    expect(next.fields["interviewRecord:" + second]).toEqual(base.fields["interviewRecord:" + second]);
  });
  it.each(["你好？", "怎么使用这个工具？", "请帮我生成访谈提纲", "帮我优化问题？"])("does not treat a greeting or a request for coaching as an interview question: %s", user => {
    expect(projectInterviewSkillDraft(base, id, { ...guideTurn, user })).toBeNull();
  });
  it("preserves a human-confirmed guide and an archived entity", () => {
    const completed = { ...base, fields: { ...base.fields, [key]: JSON.stringify({ ...row, original: "原题", adopted: "学生最终稿", guideConfirmed: true }) } };
    expect(projectInterviewSkillDraft(completed, id, guideTurn)).toBeNull();
    expect(projectInterviewSkillDraft({ ...base, fields: { ...base.fields, ["interviewArchived:" + id]: "true" } }, id, guideTurn)).toBeNull();
  });
  it("carries only this interview's consented, checked excerpt into the Skill and the durable sourced draft", () => {
    const sourceKey = "interviewMaterial:" + id + ":one";
    const transcript = { sourceKey, checked: true, text: "我看不出口味差别。", locator: "01:42" };
    const source = { projectId: "group", artifactId: "audio", versionId: "v1", mime: "audio/wav", name: "U01.wav" };
    const fields = { ...base.fields, [key]: JSON.stringify({ ...row, consent: { notes: true, audio: true } }),
      ["interviewTranscript:" + id]: JSON.stringify(transcript), [sourceKey]: JSON.stringify(source),
      ["captured:" + sourceKey]: JSON.stringify({ draftTranscript: "未核对的整段转写" }) };
    const stage: SharedStageValue = { stageId: 2, revision: 3, projectId: "group", updatedBy: "member", updatedAt: new Date().toISOString(),
      sourceStageRevisions: [], content: { schemaVersion: 1, draft: { ...base, fields } } };
    const context = (nextFields = fields, entity = id) => JSON.stringify(aidtSavedEntityContext({ ...stage,
      content: { ...stage.content, draft: { ...base, fields: nextFields } } }, entity));
    expect(context()).toContain(transcript.text);
    expect(context()).not.toContain("未核对");
    expect(context(fields, second)).not.toContain(transcript.text);
    for (const changed of [
      { [key]: JSON.stringify({ ...row, consent: { notes: false, audio: true } }) },
      { [key]: JSON.stringify({ ...row, consent: { notes: true, audio: false } }) },
      { [sourceKey]: JSON.stringify({ ...source, projectId: "another" }) },
      { ["interviewTranscript:" + id]: JSON.stringify({ ...transcript, checked: false }) },
      { ["interviewArchived:" + id]: "true" },
    ]) expect(context({ ...fields, ...changed })).not.toContain(transcript.text);
    const next = projectInterviewSkillDraft(stage.content.draft, id, { projectId: "group", user: "整理成卡片", messageId: "m03",
      verifiedFindingText: ["比较口味"], assistant: "### 人物发现卡（草稿）\n一句发现：比较口味\n受访者原话：" + transcript.text })!;
    expect(next.discoveryCards).toMatchObject([{ id, headline: "比较口味", quote: transcript.text, sourceRef: "U01.wav · 01:42" }]);
    expect(next.fields["interviewConfirmed:" + id]).not.toBe("true");
  });
  it("only projects student-attributable findings after consent; an unverified quote never enters output", () => {
    const fields = { ...base.fields, [key]: JSON.stringify({ ...row, original: "原题", consent: { notes: true } }) };
    const turn = { messageId: "m02", user: "我观察到他停在菜单前比较字样。", assistant: "### 人物发现卡（草稿）\n一句发现：停在菜单前比较字样\n具体情况：排队超过二十分钟\n受访者原话：我不喜欢奶茶" };
    const after = projectInterviewSkillDraft({ ...base, fields }, id, turn)!;
    expect(after.discoveryCards).toMatchObject([{ id, headlineKind: "student-summary", headline: "停在菜单前比较字样", context: "", quote: "" }]);
    expect(after.fields["interviewConfirmed:" + id]).not.toBe("true");
    expect(projectInterviewSkillDraft({ ...base, fields: { ...fields, ["interviewConfirmed:" + id]: "true" } }, id, turn)).toBeNull();
    expect(projectInterviewSkillDraft({ ...base, fields: { ...fields, [key]: JSON.stringify({ ...row, original: "原题" }) } }, id, turn)).toBeNull();
  });
});
