import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/aidt-cloud/[[...path]]/route";
import { getCloudAidtStore } from "@/lib/aidt/cloud-aidt-store";

const store = getCloudAidtStore();
function post(path: string[], body: Record<string, unknown>) {
  return POST(new NextRequest("http://localhost/_aidt/api/" + path.join("/"), {
    method: "POST", body: JSON.stringify(body),
  }), { params: { path } });
}

describe("browser workshop payloads", () => {
  it("recognizes the English starter and leaves empty labels unanswered", () => {
    const { id, steps } = store.create({ title: "Meals" }).workshop;
    store.addStepMessage(id, 0, "Target User: \nSpecific Context: \nCore Problem: ");
    expect(steps[0]!.fields).toEqual({});
    store.addStepMessage(id, 0, "Target User: Seniors\nSpecific Context: Before lunch\nCore Problem: Unsure of availability");
    expect(steps[0]!.fields).toEqual({ 目标用户: "Seniors", 具体场景: "Before lunch", 遇到的问题: "Unsure of availability" });
    expect(steps[0]!.candidates).toHaveLength(3);
    store.addStepMessage(id, 0, "Custom proposition: Display available meals");
    expect(steps[0]!.chosen).toBe("Display available meals");
    expect(steps[0]!.fields["遇到的问题"]).toBe("Unsure of availability");
  });

  it("does not swallow the next label after an empty line in the brief", () => {
    const { id, steps } = store.create({ title: "助餐" }).workshop;
    store.addStepMessage(id, 0, "目标用户：老人\n具体场景：\n遇到的问题：等待太久");
    expect(steps[0]!.fields).toEqual({ 目标用户: "老人", 遇到的问题: "等待太久" });
    expect(steps[0]!.candidates).toBeNull();
  });

  it("asks for the actual scene and problem instead of reusing the title and audience", () => {
    const { id, steps } = store.create({title: "云端示例"}).workshop;
    const audience = store.addStepMessage(id, 0, "果农")!;
    expect(steps[0]!.fields).toEqual({ 目标用户: "果农" });
    expect(audience.reply).toContain("场景");
    expect(audience.aiPowered).toBe(false);
    store.addStepMessage(id, 0, "凌晨在收购站排队");
    expect(steps[0]!.candidates).toBeNull();
    store.addStepMessage(id, 0, "不知道还要等多久");
    expect(steps[0]!.fields).toMatchObject({具体场景:"凌晨在收购站排队",遇到的问题:"不知道还要等多久"});
    expect(steps[0]!.candidates).toHaveLength(3);
    expect(steps[0]!.candidates?.join("")).not.toContain("云端示例");
    expect(steps[0]!.candidates?.[0]).toContain("不知道还要等多久");
    store.addStepMessage(id, 0, "自拟命题：怎样知道等候时间？");
    expect(steps[0]!.chosen).toBe("怎样知道等候时间？");
    expect(steps[0]!.canConfirm).toBe(true);
  });
  it("uses the revision alongside the chosen topic in the interview guide", async () => {
    const { id, steps } = store.create({}).workshop;
    store.addStepMessage(id, 0, "上班族，早高峰在站台等车，不知道还要等多久");
    store.applyStepAction(id, 0, { action: "choose_topic", index: 0 });
    store.addStepMessage(id, 1, "通勤者");
    const topic = steps[0]!.chosen!;
    const first = steps[1]!.guideDraft!;
    const path = ["workshops", id, "steps", "1", "action"];
    const action = "regenerate_interview_guide";
    const feedback = "请追问上次几点出发、到站排了多久、怎么判断轮到自己，先不要讨论解决方案。";
    const result = await post(path, { action, feedback });
    expect(result.ok).toBe(true);
    const step = (await result.json()).workshop.steps[1];
    expect(step.guideVersion).toBe(2);
    expect(step.guideDraft.主要问题).toContain("站台");
    expect(step.guideDraft.主要问题).toContain("几点出发");
    expect(step.guideDraft.扩展问题).toContain("排了多久");
    expect(step.guideDraft.扩展问题).toContain("轮到自己");
    expect(step.guideDraft.主要问题).not.toContain(topic);
    expect(JSON.stringify(step.guideDraft)).not.toMatch(/请追问|不要讨论|访谈员提示/);
    expect(step.guideDraft.扩展问题).not.toBe(first.扩展问题);
    expect(step.fields["访谈对象"]).toBe("通勤者");
    expect(step.ready).toBe(false);
    expect((await post(path, { action, feedback: ` ${feedback}\n` })).status).toBe(422);
    expect(steps[1]!.guideVersion).toBe(2);
    expect(steps[1]!.guideDraft).toEqual(step.guideDraft);
    store.applyStepAction(id, 1, { action: "confirm_guide" });
    const next = await post(path, { action, feedback: "  " });
    expect(next.status).toBe(200);
    expect(steps[1]!.guideVersion).toBe(3);
    expect(steps[1]!.guideDraft?.主要问题).not.toBe(step.guideDraft.主要问题);
    expect(steps[1]!.guideDraft?.扩展问题).not.toBe(step.guideDraft.扩展问题);
    expect(steps[1]!.ready).toBe(false);
  });
  it("keeps labelled inputs separate and suggests a verbatim excerpt only", async () => {
    const {id,steps}=store.create({}).workshop;
    store.addStepMessage(id,0,"目标用户：学生，具体场景：午休，遇到的问题：排队太久");
    expect(steps[0]!.fields).toMatchObject({目标用户:"学生",具体场景:"午休",遇到的问题:"排队太久"});
    const transcript="问：午饭呢？\n答：等了十分钟，只好买面包。";
    const res=await post(["workshops",id,"steps","1","action"],{action:"suggest_quote_hint",transcript});
    const hint=await res.json();
    expect(hint.quote).toContain("十分钟");
    expect(transcript).toContain(hint.quote);
    expect(hint.aiPowered).toBe(false);
  });
  it("persists all flat feedback fields, iteration and sheets 6-2, 6-3",async()=>{
    const {id,steps,artifacts}=store.create({}).workshop;
    const path=["workshops",id,"steps","5","action"];
    store.addStepMessage(id,5,"判断出发时间");
    const empty=await post(path,{action:"save_feedback_grid",positive:" ",negative:""});
    expect(empty.status).toBe(422);
    expect(steps[5]!.canConfirm).toBe(false);
    const grid={positive:"字大",negative:"看不清时间",question:"更新了吗",newIdea:"加提醒"};
    const saved=await post(path,{action:"save_feedback_grid",...grid,improvements:"补上更新时间"});
    expect(saved.ok).toBe(true);
    expect(steps[5]!.feedbackGrid).toEqual(grid);
    expect(steps[5]!.fields["本轮改进"]).toBe("补上更新时间");
    expect(steps[5]!.canConfirm).toBe(true);
    const cards=[{index:8,html:"四象限"},{index:9,html:"迭代"}];
    await post(path,{action:"sync_artifacts",artifacts:cards});
    expect(artifacts.saved.slice(8)).toEqual(["四象限","迭代"]);
    await post(path,{action:"confirm_step",artifacts:cards});
    expect(store.get(id)?.artifacts.saved.slice(8)).toEqual(["四象限","迭代"]);
  });
  it("advances test tasks only from saved evidence and keeps confirmation when returning from the report", async () => {
    const { id } = store.create({}).workshop;
    const path = ["workshops", id, "steps", "5", "action"];
    const goal = { action: "update_field", key: "测试目标", value: " 核对发车时间 " };
    const grid = { action: "save_feedback_grid", negative: "找不到时刻表" };
    expect((await post(path, { ...goal, value: "  " })).status).toBe(422);
    expect((await post(path, grid)).status).toBe(422);
    expect((await post(path, goal)).ok).toBe(true);
    const read = () => store.get(id)!.steps[5]!;
    expect(read()).toMatchObject({ ready: true, canConfirm: false, confirmed: false, fields: { 测试目标: "核对发车时间" } });
    expect((await post(path, grid)).ok).toBe(true);
    await post(path, { action: "confirm_step" });
    expect(read()).toMatchObject({ canConfirm: false, confirmed: false, feedbackGrid: { negative: grid.negative } });
    expect((await post(path, { ...grid, improvements: " 首页增加时刻表 " })).ok).toBe(true);
    expect(read()).toMatchObject({ canConfirm: true, confirmed: false, fields: { 本轮改进: "首页增加时刻表" } });
    expect((await post(path, { action: "confirm_step" })).ok).toBe(true);
    store.generateReport(id);
    store.enterStep(id, 5);
    expect(read()).toMatchObject({ confirmed: true, canConfirm: true, fields: { 优先改进项: "首页增加时刻表" } });
    expect((await post(path, grid)).status).toBe(409);
    expect((await post(path, goal)).status).toBe(409);
  });
  it("never falls back to another workshop for a missing project", async () => {
    const { workshop } = store.create({ title: "active workspace" });
    for (const suffix of [["report","generate"], ["report","fact"], ["steps","0","message"], ["steps","0","enter"]]) {
      const res = await post(["workshops","missing",...suffix], {message:"hello", value:"test"});
      expect(res.status).toBe(404);
      expect(await res.text()).not.toContain(workshop.id);
    }
    expect(workshop.report.markdown).toBeNull();
  });
  it("keeps all fact ids and identifies fast assembly accurately",async()=>{
    const {id,report}=store.create({}).workshop;
    for(const key of ["2.1","4.6","5.2"])
      await post(["workshops",id,"report","fact"],{id:key,value:"事实 "+key});
    expect(Object.keys(report.facts)).toEqual(["2.1","4.6","5.2"]);
    await post(["workshops",id,"report","generate"],{useLocalModel:false});
    expect(report.markdown).toContain("事实 4.6");
    expect(report.source).toBe("template-fast");
    expect((await post(["export","pdf"],{})).ok).toBe(false);
  });
});

it("separates an oral design brief and rewrites the research angles after criticism", () => {
  const { id, steps } = store.create({}).workshop;
  store.addStepMessage(id, 0, "在创新创业的场景如何帮助创业者，设计商业模式和公司的增长飞轮战略");
  const step = steps[0]!;
  expect(step.fields).toMatchObject({ 目标用户: "创业者", 具体场景: "创新创业", 遇到的问题: "设计商业模式和公司的增长飞轮战略" });
  const previous = step.candidates!;
  expect(new Set(previous).size).toBe(3);
  store.applyStepAction(id, 0, { action: "regenerate_candidates", feedback: "你的问题结构是错误的" });
  expect(step.candidates).toHaveLength(3);
  for (const question of step.candidates!) {
    expect(previous).not.toContain(question);
    expect(question).toMatch(/创新创业.*创业者.*(商业模式|增长飞轮)/);
    expect(question).not.toMatch(/结构|补充条件|避免|目标用户/);
  }
  store.applyStepAction(id, 0, { action: "regenerate_candidates", feedback: "目标用户：首次创业的学生" });
  expect(step.candidates!.every(q => q.includes("首次创业的学生"))).toBe(true);
});

it("fills the remaining field from a follow-up instead of losing the original problem", () => {
  const { id, steps } = store.create({}).workshop;
  const result = store.addStepMessage(id, 0, "具体场景：午休，遇到的问题：排队太久")!;
  expect(result.reply).toContain("目标用户");
  store.addStepMessage(id, 0, "学生");
  expect(steps[0]!.fields).toMatchObject({目标用户:"学生",具体场景:"午休",遇到的问题:"排队太久"});
  expect(steps[0]!.candidates).toHaveLength(3);
});

it.each([
  ["社区居民周末去图书馆，走到门口才知道自习室已经满座了。", "社区居民", "周末去图书馆", "走到门口才知道自习室已经满座了"],
  ["学生在午休排队时，等了半小时，还是没吃上饭", "学生", "午休排队", "等了半小时，还是没吃上饭"],
  ["学生在市中心买票时找不到窗口", "学生", "市中心买票", "找不到窗口"],
])("keeps actions and pain points separate for %s", (message, user, scene, problem) => {
  const { id, steps } = store.create({}).workshop;
  store.addStepMessage(id, 0, message);
  expect(steps[0]!.fields).toMatchObject({ 目标用户: user, 具体场景: scene, 遇到的问题: problem });
  store.applyStepAction(id, 0, { action: "choose_topic", index: 0 });
  expect(steps[0]!.canConfirm).toBe(true);
});

it("keeps the audience in a spoken follow-up and lets a revision replace it", () => {
  const { id, steps } = store.create({}).workshop;
  store.addStepMessage(id, 0, "果农");
  store.addStepMessage(id, 0, "凌晨在收购站排队时，常错过叫号");
  expect(steps[0]!.fields).toMatchObject({ 目标用户: "果农", 具体场景: "凌晨在收购站排队", 遇到的问题: "常错过叫号" });
  store.applyStepAction(id, 0, { action: "regenerate_candidates", feedback: "首次创业的学生在路演时，不知道如何说明商业模式和增长飞轮" });
  expect(steps[0]!.fields).toMatchObject({ 目标用户: "首次创业的学生", 具体场景: "路演" });
});

it.each(["午休时间在食堂排队", "午餐时段在食堂排队", "花半小时在食堂排队"])(
  "keeps the whole scene %s until the participant supplies a problem", scene => {
    const { id, steps } = store.create({}).workshop;
    store.addStepMessage(id, 0, "学生");
    const followUp = store.addStepMessage(id, 0, scene)!;
    expect(steps[0]!.fields).toEqual({ 目标用户: "学生", 具体场景: scene });
    expect(followUp.reply).toContain("遇到的问题");
    expect(steps[0]!.candidates).toBeNull();
    store.addStepMessage(id, 0, "不知道还要等多久");
    expect(steps[0]!.fields).toEqual({ 目标用户: "学生", 具体场景: scene, 遇到的问题: "不知道还要等多久" });
    expect(steps[0]!.candidates).toHaveLength(3);
  },
);

it.each([
  ["学生在午休时间排队时找不到窗口", false],
  ["午休时间排队时候，找不到窗口", true],
  ["学生在午休时间排队期间，找不到窗口", false],
] as const)("uses the actual temporal clause after a time expression in %s", (message, separateUser) => {
  const { id, steps } = store.create({}).workshop;
  if (separateUser) store.addStepMessage(id, 0, "学生");
  store.addStepMessage(id, 0, message);
  expect(steps[0]!.fields).toEqual({ 目标用户: "学生", 具体场景: "午休时间排队", 遇到的问题: "找不到窗口" });
  expect(steps[0]!.candidates).toHaveLength(3);
});
