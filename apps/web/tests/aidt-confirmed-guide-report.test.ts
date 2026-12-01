import { describe, expect, it, vi } from "vitest";
import { AIDT_REPORT_CHAPTERS, hasAidtReportChapters } from "@repo/contracts/aidt-workshop/report-chapters";
import { aidtRoundConfirmation, aidtRoundDigest, aidtRoundPayload } from "@repo/contracts/aidt-workshop/aidt-round-completion";
import { addAidtProblem, updateAidtProblemEntity } from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import { aidtInterviewMaterialKey, confirmAidtInterviewFinding, writeAidtInterview, writeAidtInterviewFinding, writeAidtInterviewTranscript } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { chooseAidtDefinitionHmw, saveAidtDefinitionHmw, saveAidtDefinitionPersona } from "@repo/contracts/aidt-workshop/aidt-definition";
import { confirmAidtPrototypeEntityHandoff } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { StageDraft } from "@repo/contracts/aidt-stages";
import { aidtGuideScopeKey, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { readyFormalPrototypeFixture, storeFormalPrototypeFixture } from "./aidt-round-fixture-independent-qa";
import { saveGuideTestOrReport } from "../features/aidt/lib/aidt-guide-final-report-test";
import * as live from "../features/aidt/lib/live-aidt-stages";
import type { AidtSharedStage } from "../features/aidt/lib/live-aidt-stages";
import { confirmedGuideReport } from "../features/aidt/lib/aidt-confirmed-guide-report";

function stage(stageId: number, fields: Record<string, string> = {}): AidtSharedStage {
  return { projectId:"group", stageId, revision:1, updatedAt:new Date().toISOString(), updatedBy:"student", sourceStageRevisions:[],
    content:{schemaVersion:1, draft:{ fields, ideas:[], selectedIdeaId:"" }} };
}
async function seal(source: AidtSharedStage) {
  const digest = await aidtRoundDigest(aidtRoundPayload(source.projectId, source.stageId, source.content.draft, source.sourceStageRevisions));
  source.content.draft.fields.roundCompletion = aidtRoundConfirmation(source.projectId, source.stageId, digest, [4,5].includes(source.stageId));
}
const guide = {team:"小组成员分工访谈和原型设计", implementation:"已完成纸面原型", impact:"真实效果待验证", reflection:"下一轮先测试入口"};

describe("confirmed workshop report sources", () => {
  it("renders six chapters from verified legacy snapshots and omits unreviewed edits, candidates and attachment coordinates", async () => {
    const stages = Object.fromEntries([1,2,3,4,5,6].map(id => [id, stage(id)]));
    stages[1]!.content.draft.fields = { rewrittenTheme:"晚班学生如何找到班车？", whyWorthStudying:"用户等候时间长" };
    stages[2]!.content.draft.fields = { interviewObject:"夜班学生", sources:"internal-file-id-99.pdf" };
    stages[3]!.content.draft.fields = { hmw:"如何说明末班车时间？" };
    const ideas = stages[4]!.content.draft;
    ideas.ideas = [{ id:"accepted-key", title:"班车时刻表", description:"显示可预约时段" }, {id:"alternative",title:"未选的候选方案",description:"未采用"}];
    ideas.selectedIdeaId = "accepted-key";
    stages[5]!.content.draft.fields = { prototypeDesign:"校门时间板", version:"version-id-and-file.png" };
    stages[6]!.content.draft.fields = { reflection:"安排晚班实地测试" };
    await Promise.all(Object.values(stages).map(seal));
    const text = await confirmedGuideReport(stages, guide);
    expect(hasAidtReportChapters(text)).toBe(true);
    for (const expected of [...Object.values(guide), "晚班学生如何找到班车？", "夜班学生", "如何说明末班车时间？", "班车时刻表", "校门时间板", "安排晚班实地测试"]) expect(text).toContain(expected);
    for (const hidden of ["accepted-key", "未选的候选方案", "internal-file-id", "version-id-and-file"]) expect(text).not.toContain(hidden);
    stages[3]!.content.draft.fields.hmw = "替换了旧确认的草稿";
    expect(await confirmedGuideReport(stages, guide)).not.toContain("替换了旧确认的草稿");
  });

  it("chooses the confirmed native problem handoff and excludes other cards and unconfirmed or archived test records", async () => {
    const stages = Object.fromEntries([1,2,3,4,5,6].map(id => [id, stage(id)]));
    const source = stages[1]!;
    let directory = source.content.draft;
    for (const [id,title] of [[crypto.randomUUID(),"另一张已确认卡片"],[crypto.randomUUID(),"已选通行问题"]] as const) {
      const entry = stage(1, { rewrittenTheme:title, initial:title, whyWorthStudying:"课间时间短", sourceDetails:"在校门观察",
        problemSources:JSON.stringify(["observation"]), problemReflectionConfirmed:"true" });
      await seal(entry);
      directory = { ...directory, fields:updateAidtProblemEntity(addAidtProblem(directory, id, title), id, () => entry.content.draft).fields };
    }
    directory.fields.initial = "未确认的全局编辑";
    source.content.draft = directory;
    const record = { schemaVersion:1,id:crypto.randomUUID(),stage5Revision:1,designId:"private-design",versionId:"private-version",
      name:"测试",participant:"学生",situation:"校门",method:"interview",source:null,sourceLocation:"",material:null,said:"",did:"",interpretation:"",
      task:"查看开放时间",evidenceGap:"仍需现场测试",reflection:"先验证入口",confirmedFromMessageId:"guide:4",decision:"pending",decisionReason:"" };
    for (const data of [record,{...record,id:crypto.randomUUID(),archived:true,reflection:"归档测试草稿"},{...record,id:crypto.randomUUID(),confirmedFromMessageId:undefined,reflection:"未确认反馈"}]) {
      stages[6]!.content.draft.fields["testGroup:"+data.id] = JSON.stringify(data);
    }
    const text = await confirmedGuideReport(stages, guide);
    expect(text).toContain("已选通行问题");
    expect(text).toContain("仍需现场测试");
    for (const hidden of ["另一张已确认卡片","未确认的全局编辑","归档测试草稿","未确认反馈","private-design",record.id]) expect(text).not.toContain(hidden);
  });

  it("keeps only the selected HMW and permitted findings, including when the underlying research consent is revoked", async () => {
    const stages = Object.fromEntries([1,2,3,4,5,6].map(id => [id, stage(id)]));
    const id = crypto.randomUUID();
    const record = { version:1 as const, topicRevision:1, id, code:"U01", topic:"点单", goal:"了解选择",
      original:"如何选择？", adopted:"如何选择？", guideConfirmed:true,
      consent:{ notes:true, photos:false, audio:false, observedAt:"2026-12-01T00:00:00Z" } };
    let research = writeAidtInterview(stages[2]!.content.draft, record);
    const key = aidtInterviewMaterialKey(id,"note");
    research.fields[key] = JSON.stringify({projectId:"group",runId:"private-run",artifactId:"private-note",versionId:"v1",name:"私有笔记.txt",mime:"text/plain",sha256:"d".repeat(64),bytes:10});
    research = writeAidtInterviewFinding(research,record,{headline:"先比较配料再决定",headlineKind:"student-summary",context:"学生会查看菜单"});
    research = writeAidtInterviewTranscript(research,id,{sourceKey:key,text:"我先看看配料。",locator:"第一段",checked:true},"group");
    stages[2]!.content.draft = StageDraft.parse(confirmAidtInterviewFinding(research,id,"group"));
    const existing = stages[3]!.content.draft;
    const person = { id:"person",confirmed:true,archived:false,cardIds:[id],name:"素食学生",behavior:"比较配料",situation:"午休点餐",need:"找到素食选项",limits:"" };
    let definition = saveAidtDefinitionPersona(existing,person,1);
    definition = saveAidtDefinitionPersona(definition,{...person,id:"other",name:"未选画像"},1);
    const question = { id:"question",confirmed:true,archived:false,cardIds:[id],text:"怎样帮助素食学生选餐？",personaIds:["person"],rationale:"" };
    definition = saveAidtDefinitionHmw(definition,question,1);
    definition = saveAidtDefinitionHmw(definition,{...question,id:"unused",text:"未选的问题"},1);
    stages[3]!.content.draft = StageDraft.parse(chooseAidtDefinitionHmw(definition,question.id,new Set([id])));
    const report = await confirmedGuideReport(stages,guide);
    for (const expected of ["先比较配料再决定","素食学生","怎样帮助素食学生选餐？"]) expect(report).toContain(expected);
    for (const hidden of ["私有笔记.txt","未选画像","未选的问题"]) expect(report).not.toContain(hidden);
    const historical = stages[2]!;
    stages[2] = { ...historical, revision:2, content:{...historical.content,draft:StageDraft.parse(writeAidtInterview(historical.content.draft,
      {...record,consent:{...record.consent,notes:false}}))} };
    const afterRevocation = await confirmedGuideReport(stages,guide,async () => historical);
    for (const hidden of ["先比较配料再决定","素食学生","怎样帮助素食学生选餐？"]) expect(afterRevocation).not.toContain(hidden);
  });

  it("uses only the frozen selected ideas behind the confirmed prototype", async () => {
    const stages = Object.fromEntries([1,2,3,4,5,6].map(id => [id, stage(id)]));
    const designId = "opaque-design-key";
    const prepared = readyFormalPrototypeFixture({ projectId:"group", designId, sourceRevision:2,
      fields: { verificationQuestion:"学生能读懂入口提示吗？", beforeTestBelief:"可能看不清", verificationBasis:"暂缺材料",
        verificationLimits:"静态可读性", type:"界面", situation:"校门", task:"找到入口" },
      reference: { designId, versionId:"opaque-version-key", designName:"校门入口提示卡", createdAt:"2026-11-21T00:00:00Z",
        seq:1, summary:"纸面原型", frameCount:1, generatedFrameCount:1, source:"model" } });
    stages[4]!.revision = 3;
    stages[4]!.content.draft.fields.chosenIdea = "当前尚未确认的替代方案";
    const directory = storeFormalPrototypeFixture(stages[5]!.content.draft, designId, prepared.draft);
    stages[5]!.content.draft = StageDraft.parse(confirmAidtPrototypeEntityHandoff(directory, designId));
    const history = vi.fn().mockResolvedValue(prepared.sourceStage);
    const report = await confirmedGuideReport(stages, guide, history);
    expect(history).toHaveBeenCalledWith(4,2);
    for (const expected of ["菜单标签","校门入口提示卡","学生能读懂入口提示吗？"]) expect(report).toContain(expected);
    for (const hidden of ["比较卡","领取图","当前尚未确认的替代方案",designId,"opaque-version-key","合成夹具图片引用.png"]) expect(report).not.toContain(hidden);
  });

  it("preserves a previously reviewed custom report, and replaces an unconfirmed draft before confirming", async () => {
    const stages = Object.fromEntries([1,2,3,4,5,6].map(id => [id, stage(id)]));
    const six = stages[6]!;
    const entity = "group-report";
    six.content.guideMaterials = { [aidtGuideScopeKey(7,entity)]:guide };
    const refs = Object.values(stages).map(source => ({stageId:source.stageId,revision:source.revision}));
    const markdown = AIDT_REPORT_CHAPTERS.map(name => "## " + name + "\n\n学生手工编辑").join("\n\n");
    six.content.reports = { [entity]: { sourceStageRevisions:refs, markdown, confirmedAtRevision:1 } };
    const state: AidtGuideState = { stageId:7, revision:1, artifactRevision:1, phase:"ready", confirmed:guide,
      currentField:null, proposal:null, waitingFor:null };
    const save = vi.spyOn(live,"saveAidtStage").mockImplementation(async input => {
      const summary = input.content.summaryReport!;
      return { replayed:false, stage: { ...six, revision:input.expectedRevision + 1, content:{ ...six.content, reports:{[entity]:summary} } } };
    });
    try {
      await saveGuideTestOrReport(six, stages, 7, entity, state, "token");
      expect(save).not.toHaveBeenCalled();
      six.content.reports[entity] = {sourceStageRevisions:refs,markdown};
      await saveGuideTestOrReport(six, stages, 7, entity, state, "token");
      expect(save).toHaveBeenCalledTimes(2);
      const [draft, confirmed] = save.mock.calls.map(([input]) => input.content.summaryReport!);
      expect(draft!.markdown).not.toContain("学生手工编辑");
      expect(draft!.markdown).toContain(guide.team);
      expect(draft!.confirmedAtRevision).toBeUndefined();
      expect(confirmed).toEqual({ ...draft, confirmedAtRevision:3 });
    } finally { save.mockRestore(); }
  });
});
