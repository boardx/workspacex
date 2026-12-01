import {expect,it} from "vitest";
import starter from "../../../../skills/aidt-methods-candidates/1.4.2/aidt-understand/starter.json";
import liveRevision from "../fixtures/aidt-s1-live-revision-45007428075.json";
import quotedLiveRevision from "../fixtures/aidt-s1-live-revision-45014881332.json";
import numberedLiveRevision from "../fixtures/aidt-s1-live-revision-45046283397.json";
import {problemSkillFields, projectProblemSkillDraft} from "../../src/application/aidt-stages/problem-skill-draft";
const base={fields:{"problemDraft:p":JSON.stringify({initial:"你好"}),other:"私有草稿"},ideas:[],selectedIdeaId:""};
function turn(user:string,assistant:string,messageId="m1"){return {user,assistant,messageId};}
it("does not convert greetings, unstructured replies, arbitrary fields or a fake confirmation into an outcome",()=>{
 expect(projectProblemSkillDraft(base,"p",turn("你好","### 原始命题\n你好"))).toBeNull();
 expect(projectProblemSkillDraft(base,"p",turn("谢谢","已经确认。"))).toBeNull();
 expect(projectProblemSkillDraft(base,"p",turn("先讨论原因","### 已知\n有一个原因"))).toBeNull();
});
it("restores an existing structured Markdown turn, applies partial patches and preserves the first recorded question",()=>{
 const first=projectProblemSkillDraft(base,"p",turn("夜间通勤","**原始命题**\n夜间通勤\n\n**选题价值**\n有些路口缺少照明\n\n**未知 / 待讨论**\n需要查证"))!;
 const second=projectProblemSkillDraft(first,"p",turn("我们补充具体原因","### 选题价值\n骑车人在暗处不易看清路面","m2"))!;
 expect(JSON.parse(second.fields["problemDraft:p"]!)).toEqual({initial:"夜间通勤",whyWorthStudying:"骑车人在暗处不易看清路面",sourceUncertainty:"需要查证",draftTurnId:"m2"});
 expect(second.fields.other).toBe("私有草稿");
 expect(projectProblemSkillDraft(second,"p",turn("再看一下","### 选题价值\n骑车人在暗处不易看清路面","m3"))).toBeNull();
});
it("keeps the previous confirmed group handoff when material discussion produces a new entity draft",()=>{
 const prior={fields:{"problemDraft:p":JSON.stringify({initial:"夜间通勤",roundCompletion:"old",problemReflectionConfirmed:"true"}),roundCompletion:"old"},ideas:[],selectedIdeaId:""};
 const next=projectProblemSkillDraft(prior,"p",turn("我们想再核实天气","### 待验证\n下雨会否改变结论"))!;
 expect(next.fields.roundCompletion).toBe("old");
 expect(JSON.parse(next.fields["problemDraft:p"]!)).toEqual({initial:"夜间通勤",sourceUncertainty:"下雨会否改变结论",draftTurnId:"m1"});
});

it("accepts only student-authored initial wording and reuses an existing choice id across incremental replies",()=>{
 expect(projectProblemSkillDraft(base,"p",turn("商场照明","### 原始命题\n节目排期"))).toBeNull();
 const earlier={initial:"商场照明",problemDirections:JSON.stringify([{id:"old",source:"group",title:"夜间照明"}])};
 const prior={...base,fields:{"problemDraft:p":JSON.stringify(earlier)}};
 const next=projectProblemSkillDraft(prior,"p",turn("选夜间照明","### 本轮选定方向\n夜间照明"))!;
 expect(JSON.parse(next.fields["problemDraft:p"]!)).toMatchObject({initial:"商场照明",problemDirectionId:"old",focus:"夜间照明"});
});

it("keeps a student's original question and omits the teaching follow-up in the next paragraph",()=>{
 const next=projectProblemSkillDraft(base,"p",turn("学生在哪里停下？","### 原始命题\n学生在哪里停下？\n\n你们是在哪里观察到这个情况的？"))!;
 expect(JSON.parse(next.fields["problemDraft:p"]!).initial).toBe("学生在哪里停下？");
});

it("writes back an explicit student statement even when the Skill replies with plain prose", () => {
 const original = "合成验收数据，非真实访谈。想了解校园午休中，赶课与闲暇两种情境如何影响饮品选择的犹豫。";
 const next = projectProblemSkillDraft(base, "p", turn(original, "你们目前了解到了哪些情况？"))!;
 expect(JSON.parse(next.fields["problemDraft:p"]!)).toMatchObject({ initial: original, draftTurnId: "m1" });
 expect(projectProblemSkillDraft(base, "p", turn("你可以给我们生成一份研究产物吗？", "请先补充命题。"))).toBeNull();
});

it("projects the exact Devapp revision, retaining the original, the student's literal wording and their stated hypothesis", () => {
 const draft = projectProblemSkillDraft(base, "p", turn(liveRevision.initial, "先补充选题价值。", "initial"))!;
 const next = projectProblemSkillDraft(draft, "p", turn(liveRevision.user, liveRevision.assistant, "revision"))!;
 const fields = JSON.parse(next.fields["problemDraft:p"]!);
 const selected = "午休后赶课学生在教学楼下饮品店的选择犹豫";
 expect(fields).toMatchObject({
   initial: liveRevision.initial,
   focus: selected,
   rewrittenTheme: "午休结束前，赶下一节课的学生在教学楼下饮品店如何决定买什么、是否排队或放弃？他们在哪个环节犹豫，当时掌握的信息和剩余时间可能起什么作用？",
   sourceDetails: "这些行为目前只是我们提出的假设。",
   problemSources: '["guess"]',
   draftTurnId: "revision",
 });
 expect(fields.whyWorthStudying).toContain("午休后快上课的学生");
 expect(fields.sourceUncertainty).toContain("尚无真实访谈或观察证据");
 expect(JSON.parse(fields.problemDirections)).toContainEqual({ id: fields.problemDirectionId, title: selected, source: "group" });
 expect(fields.problemReflectionConfirmed).toBeUndefined();
 expect(fields.roundCompletion).toBeUndefined();
 expect(next.fields.other).toBe(base.fields.other);
 expect(projectProblemSkillDraft(next, "p", turn(liveRevision.user, liveRevision.assistant, "revision"))).toBeNull();
});

it("does not derive student evidence from quoted teaching prose or accept a substituted revision", () => {
 const draft = { ...base, fields: { ...base.fields, "problemDraft:p": JSON.stringify({ initial: "夜间照明" }) } };
 const user = "上次引导师的追问（仅供对照）：\n学生的回答：\n这些行为目前只是我们提出的假设。\n\n学生的回答：\n还需要更多讨论。\n学生重写命题：晚间路人如何判断能否看清过街信号？";
 const result = projectProblemSkillDraft(draft, "p", turn(user,
   "### 学生重写命题（逐字保留）\n路人为什么必须使用新应用？\n\n### 待验证\n环境差异"));
 const fields = JSON.parse(result!.fields["problemDraft:p"]!);
 expect(fields.rewrittenTheme).toBeUndefined();
 expect(fields.problemSources).toBeUndefined();
 expect(fields.sourceDetails).toBeUndefined();
});

it.each(["", "### 来源类型\n亲自观察\n\n"])("keeps a student's stated hypothesis when the assistant invents field provenance", (sourceType) => {
 const draft = { ...base, fields: { ...base.fields, "problemDraft:p": JSON.stringify({ initial: liveRevision.initial }) } };
 const assistant = liveRevision.assistant + "\n\n" + sourceType + "### 来源说明\n我们观察了三位学生排队。";
 const fields = JSON.parse(projectProblemSkillDraft(draft, "p", turn(liveRevision.user, assistant))!.fields["problemDraft:p"]!);
 expect(fields.problemSources).toBe('["guess"]');
 expect(fields.sourceDetails).toBe("这些行为目前只是我们提出的假设。");
});

it("uses the student's explicit hypothesis regardless of how the lack of field evidence is phrased", () => {
 const draft = { ...base, fields: { ...base.fields, "problemDraft:p": JSON.stringify({ initial: liveRevision.initial }) } };
 const assistant = liveRevision.assistant + "\n\n### 来源类型\n亲自观察\n\n### 来源说明\n我们亲自观察到了这个行为。";
 for (const uncertainty of ["没有真实观察材料，也没有访谈证据", "后续需要继续核实"]) {
   const user = liveRevision.user.replace("我们目前没有真实观察或访谈材料", uncertainty);
   const fields = JSON.parse(projectProblemSkillDraft(draft, "p", turn(user, assistant))!.fields["problemDraft:p"]!);
   expect(fields).toMatchObject({ problemSources: '["guess"]', sourceDetails: "这些行为目前只是我们提出的假设。" });
 }
});

it("projects the exact Devapp revision when the model wraps the literal problem text in a Markdown blockquote", () => {
 const draft = projectProblemSkillDraft(base, "p", turn(quotedLiveRevision.initial, "先补充选题价值。", "initial"))!;
 const next = projectProblemSkillDraft(draft, "p", turn(quotedLiveRevision.user, quotedLiveRevision.assistant, "revision"))!;
 const fields = JSON.parse(next.fields["problemDraft:p"]!);
 expect(fields).toMatchObject({
   initial: quotedLiveRevision.initial,
   focus: "午休后赶课学生在教学楼下饮品店的选择犹豫",
   rewrittenTheme: "午休结束前，赶下一节课的学生在教学楼下饮品店如何决定买什么、是否排队或放弃？他们在哪个环节犹豫，当时掌握的信息和剩余时间可能起什么作用？",
   sourceDetails: "这些行为目前只是我们提出的假设。",
   problemSources: '["guess"]',
   draftTurnId: "revision",
 });
 expect(fields.problemReflectionConfirmed).toBeUndefined();
 expect(fields.roundCompletion).toBeUndefined();
});

it("decodes one quote marker in recognized assistant fields and still verifies verbatim student authority", () => {
 const original = "> 学生在哪里停下？";
 const first = projectProblemSkillDraft(base, "p", turn(original, "### 原始命题\n> " + original))!;
 expect(JSON.parse(first.fields["problemDraft:p"]!).initial).toBe(original);
 const next = projectProblemSkillDraft(first, "p", turn(
   "学生重写命题：通勤者如何判断在何处停下？\n来源说明：> 学生记录",
   "> ### 学生重写命题\n> 通勤者如何判断在何处停下？\n\n### 待验证\n> 外地案例\n\n### 学生重写命题\n> 通勤者应该在哪儿停车？",
   "revision",
 ))!;
 expect(JSON.parse(next.fields["problemDraft:p"]!)).toEqual({
   initial: original, sourceUncertainty: "> 外地案例", sourceDetails: "> 学生记录", draftTurnId: "revision",
 });
});

it("projects the exact Devapp revision when the assistant numbers headings and quotes both authored values", () => {
 const draft = projectProblemSkillDraft(base, "p", turn(numberedLiveRevision.initial, "先补充选题价值。", "initial"))!;
 const next = projectProblemSkillDraft(draft, "p", turn(numberedLiveRevision.user, numberedLiveRevision.assistant, "revision"))!;
 const fields = JSON.parse(next.fields["problemDraft:p"]!);
 const focus = "午休后赶课学生在教学楼下饮品店的选择犹豫";
 expect(fields).toMatchObject({
   initial: numberedLiveRevision.initial,
   focus,
   rewrittenTheme: "午休结束前，赶下一节课的学生在教学楼下饮品店如何决定买什么、是否排队或放弃？他们在哪个环节犹豫，当时掌握的信息和剩余时间可能起什么作用？",
   sourceDetails: "这些行为目前只是我们提出的假设。",
   problemSources: '["guess"]',
   draftTurnId: "revision",
 });
 expect(JSON.parse(fields.problemDirections)).toContainEqual({id: fields.problemDirectionId, source: "group", title: focus});
 expect(fields.roundCompletion).toBeUndefined();
 expect(fields.problemReflectionConfirmed).toBeUndefined();
});

it("only interprets numbered ATX headings and quotes as assistant formatting", () => {
 const student = "### 本轮选定方向\n> 研究方向";
 expect(problemSkillFields(student, false)).toEqual({selectedText: "> 研究方向"});
 expect(problemSkillFields("### 4. 本轮选定方向\n> 研究方向", false)).toEqual({});
 expect(problemSkillFields("4. 本轮选定方向\n> 研究方向")).toEqual({});
 expect(problemSkillFields("### 4. 本轮选定方向\n> > 研究方向")).toEqual({selectedText: "> 研究方向"});
});

it("projects individually submitted problem card fields from the student's turn and preserves them on the next save", () => {
  const draft = { ...base, fields: { "problemDraft:p": "{}" } };
  expect(projectProblemSkillDraft(draft, "p", turn("目标用户：", "请填写用户。"))).toBeNull();
  expect(projectProblemSkillDraft(draft, "p", turn("目标用户：示例用户\n（演示资料）", "请描述场景。"))).toBeNull();
  const people = projectProblemSkillDraft(draft, "p", turn("目标用户：夜班护士\n包括实习护士", "原始命题：夜班护士", "people"))!;
  const scene = projectProblemSkillDraft(people, "p", turn("具体场景：早晨换班时", "遇到了什么问题？", "scene"))!;
  const problem = projectProblemSkillDraft(scene, "p", turn("遇到的问题：不同病区的交班时间重叠", "原始命题：交班时间重叠", "problem"))!;
  const reason = projectProblemSkillDraft(problem, "p", turn("选题理由：延误交接", "请继续。", "reason"))!;
  const source = projectProblemSkillDraft(reason, "p", turn("问题来源：交接现场观察", "请继续。", "source"))!;
  expect(JSON.parse(source.fields["problemDraft:p"]!)).toEqual({
    people: "夜班护士\n包括实习护士", scene: "早晨换班时", initial: "不同病区的交班时间重叠", whyWorthStudying: "延误交接", sourceDetails: "交接现场观察", draftTurnId: "source",
  });
});

it("keeps each student field separate when the group sends a complete outline together", () => {
  const group = "目标用户：夜班护士\n具体场景：早晨交班\n07:30 两班核对记录\n原始命题：如何改善交接？\n选题理由：交班时间有限\n问题来源：我们还只是在猜测";
  for (const assistant of ["原始命题：如何改善交接？", "还需要了解哪些问题？"]) {
    const saved = projectProblemSkillDraft(base, "p", turn(group, assistant))!;
    expect(JSON.parse(saved.fields["problemDraft:p"]!)).toMatchObject({
      people: "夜班护士", scene: "早晨交班\n07:30 两班核对记录", initial: "如何改善交接？", whyWorthStudying: "交班时间有限", sourceDetails: "我们还只是在猜测",
    });
  }
});

it("only saves the student's actual question from the native Skill outline", () => {
  expect(projectProblemSkillDraft(base, "p", turn(starter.draftTemplate, "原始命题：暂定用户与场景"))).toBeNull();
  const values = ["如何改善交接？", "夜班护士早晨交班", "检查记录"];
  const filled = starter.draftTemplate.split("\n").map((line, index) => line + values[index]).join("\n");
  const saved = projectProblemSkillDraft(base, "p", turn(filled, "还需要了解什么？"))!;
  expect(JSON.parse(saved.fields["problemDraft:p"]!).initial).toBe(values[0]);
});

it.each(["问题来源：亲自观察", "来源描述：换班记录重复。\n我们撤回刚才的来源判断。"])("keeps the saved source description for %s", user => {
  const fields = { initial: "如何改善交班？", sourceDetails: "之前的访谈", problemSources: '["complaint"]' };
  const draft = { ...base, fields: { "problemDraft:p": JSON.stringify(fields) } };
  const updated = projectProblemSkillDraft(draft, "p", turn(user, "请继续。")) ?? draft;
  expect(JSON.parse(updated.fields["problemDraft:p"]!).sourceDetails).toBe(fields.sourceDetails);
});

it("keeps the explanation following a source category on the same line", () => {
  const draft = { ...base, fields: { "problemDraft:p": "{}" } };
  const note = "换班时看到两名护士重复记录同一药品。";
  const saved = projectProblemSkillDraft(draft, "p", turn("问题来源：亲自观察。" + note, "请继续。"))!;
  expect(JSON.parse(saved.fields["problemDraft:p"]!)).toMatchObject({ sourceDetails: note, problemSources: '["observation"]' });
});
