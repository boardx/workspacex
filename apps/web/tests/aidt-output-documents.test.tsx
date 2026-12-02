import { expect, it, vi } from "vitest";
import { StageDraft } from "@repo/contracts/aidt-stages";
import { aidtGuideScopeKey, type AidtGuideState, type AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import { confirmAidtBrainstormCompletion } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { createAidtTestGroup, updateAidtTestGroup } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { aidtTestMaterialsKey } from "@repo/contracts/aidt-workshop/aidt-test-materials";
import { addAidtProblem, updateAidtProblemEntity } from "@/features/aidt/lib/aidt-problem-entities";
import { hasAidtPreparationOutput } from "@/features/aidt/lib/aidt-output-documents-preparation";
import { confirmAidtGuideArtifact, hasAidtGuideArtifact } from "@/features/aidt/lib/aidt-guide-artifact";
import { readAidtOutputDocuments } from "@/features/aidt/lib/aidt-output-documents";
import { aidtInterviewMaterialKey, writeAidtInterview, writeAidtInterviewFinding, writeAidtInterviewTranscript } from "@/features/aidt/lib/aidt-interviews";
import { saveAidtDefinitionHmw, saveAidtDefinitionPersona } from "@/features/aidt/lib/aidt-definition";
import * as live from "@/features/aidt/lib/live-aidt-stages";
import type { AidtUiStageDraft } from "@/features/aidt/lib/aidt-ui-drafts";
import { empty, prepared, projectId, readyFormalPrototypeFixture, storeFormalPrototypeFixture } from "./aidt-round-fixture-independent-qa";

vi.mock("@/features/aidt/components/aidt-prototype-image", () => ({ AidtPrototypeImagePreview: () => null }));
vi.mock("@/features/aidt/components/aidt-test-synthetic-asr", () => ({ AidtSavedSyntheticAsrView: () => null }));
vi.mock("@/components/project/project-resource-section", () => ({ projectResourceHref: () => "" }));
const access = vi.hoisted(() => vi.fn());
vi.mock("@/features/aidt/lib/aidt-output-documents-test-access", () => ({ readAidtTestEvidenceAccess: access }));

const id = "a213a14a-9b19-4caf-bcb3-e2db74a797cd";
const stage = (stageId: number, draft: AidtUiStageDraft): live.AidtSharedStage => ({ projectId, stageId, revision: 3,
  updatedAt: "2026-11-21T00:00:00Z", updatedBy: "qa", sourceStageRevisions: [], content: { schemaVersion: 1, draft: StageDraft.parse(draft) } });
const ready = (stageId: AidtGuideStage, confirmed: Record<string,string>): AidtGuideState => ({
  stageId, confirmed, revision: 2, artifactRevision: 3, phase: "ready", currentField: null, proposal: null, waitingFor: null,
});
const record = { version: 1 as const, topicRevision: 1, id, code: "U01", topic: "点单", goal: "了解选择顺序",
  original: "怎么选？", adopted: "主要问题：怎么选？\n追问：为什么？", guideConfirmed: true,
  consent: { notes: true, audio: false, photos: false, observedAt: "2026-11-21T00:00:00Z" } };
async function discovery(observation: boolean) {
  const owner = observation ? { ...record, kind: "observation" as const } : record;
  let draft = writeAidtInterview(empty(), owner);
  const key = aidtInterviewMaterialKey(id,"note");
  draft.fields[key] = JSON.stringify({projectId,runId:"upload",artifactId:"notes",versionId:"one",name:"笔记.txt",mime:"text/plain",sha256:"a".repeat(64),bytes:20});
  draft = writeAidtInterviewFinding(draft, owner, { headline: "先看排队情况", headlineKind: "student-summary", context: "午间食堂", quote: observation ? "" : "我看看队伍" });
  draft = writeAidtInterviewTranscript(draft, id, { sourceKey:key,text: observation ? "两人停下来观察队伍。" : "我看看队伍再选", locator:"00:01",checked:true }, projectId);
  return stage(2, await confirmAidtGuideArtifact(stage(2,draft), id, ready(2, observation ? { observationFinding: "先看排队情况",context:"午间食堂" } : { quote:"我看看队伍",context:"午间食堂" }), "token"));
}
it("reads one confirmed problem direction from a directory with multiple entities", async () => {
  const other = "4bfe728e-691c-4677-a570-d0a8aa16be9d";
  const fields = { people: "新生", scene: "借阅大厅", initial: "怎样找到预约书架？", whyWorthStudying: "比较标识与取书耗时",
    problemSources: '["guess"]', sourceDetails: "待访谈核实", sourceUncertainty: "标识是否可见" };
  const directory = addAidtProblem(addAidtProblem(empty(), id, "预约取书"), other, "自习室");
  const draft = updateAidtProblemEntity(directory,id,old => ({...old,fields}));
  const confirmed = stage(1,await confirmAidtGuideArtifact(stage(1,draft),id,ready(1,fields),"token"));
  expect((await readAidtOutputDocuments({stage:confirmed,step:1,entityId:id}))[0]).toMatchObject({code:"1-1",
    values:{people:"新生",scene:"借阅大厅",initial:"怎样找到预约书架？",why_worth_studying:"比较标识与取书耗时",source_uncertainty:"标识是否可见"}});
  expect(await readAidtOutputDocuments({stage:confirmed,step:1,entityId:other})).toEqual([]);
});

it("publishes only the confirmed preparation sheet before any interview consent or evidence", async () => {
  const draft = writeAidtInterview(empty(), {...record, consent:null});
  const current = stage(2,draft);
  const query = { step:2 as const, stage:current, entityId:id };
  expect(hasAidtPreparationOutput(current,2,id)).toBe(true);
  expect(await hasAidtGuideArtifact(current,2,id)).toBe(false);
  expect((await readAidtOutputDocuments(query)).map(doc=>doc.id)).toEqual(["2-1"]);
  const reopened = stage(2,writeAidtInterview(draft,{...record,guideConfirmed:false,consent:null}));
  expect(hasAidtPreparationOutput(reopened,2,id)).toBe(false);
  expect(await readAidtOutputDocuments({...query,stage:reopened})).toEqual([]);
  const archived = stage(2,{...draft,fields:{...draft.fields,["interviewArchived:" + id]:"true"}});
  expect(await readAidtOutputDocuments({...query,stage:archived})).toEqual([]);
});

it("renders both saved interview sheets and distinguishes an observed finding from a quotation", async () => {
  const interview = await discovery(false);
  const [guide, finding] = await readAidtOutputDocuments({step:2,stage:interview,entityId:id});
  expect(guide).toMatchObject({ id:"2-1",values: {primary:"怎么选？",secondary:"为什么？"} });
  expect(finding).toMatchObject({ id:"2-2",values:{quote:"我看看队伍",scene:"午间食堂",behavior:"先看排队情况"},evidenceKeys:["quote"] });
  expect(finding?.media?.photo).toBeTruthy();
  expect(finding?.details).toBeTruthy();
  const observed = await discovery(true);
  const sheets = await readAidtOutputDocuments({step:2, stage:observed, entityId:id});
  expect(sheets[1]).toMatchObject({title:"观察发现卡",labels:{quote:"观察记录摘录"},values:{quote:"两人停下来观察队伍。",behavior:"先看排队情况"}});
  const revoked = writeAidtInterview(interview.content.draft, {...record,consent:{...record.consent,notes:false}});
  expect((await readAidtOutputDocuments({step:2,stage:stage(2,revoked),entityId:id})).map(doc=>doc.id)).toEqual(["2-1"]);
});

it("excludes a persona when its cited interview loses current consent", async () => {
  const interviews = await discovery(false);
  const draft = saveAidtDefinitionPersona({...empty(),fields:{surpriseStatus:"none",surpriseConfirmed:"true"}}, {
    id:"persona",name:"学生",situation:"食堂午餐",behavior:"看队伍",need:"比较队伍",limits:"仅一次观察",confirmed:false,archived:false,cardIds:[id],
  }, interviews.revision);
  const reader = vi.spyOn(live, "readAidtStage").mockResolvedValue({stage:interviews});
  try {
    const entityId = "persona";
    const finalized = stage(3,await confirmAidtGuideArtifact(stage(3,draft),entityId,ready(3,{}),"token",interviews));
    const query = {step:3 as const,stage:finalized,entityId,interviewStage:interviews};
    expect((await readAidtOutputDocuments(query))[0]?.values).toMatchObject({name:"学生",description:"食堂午餐",industry:"",goals:"比较队伍"});
    const question = "我们如何帮助午休时间紧的学生快速比较队伍？";
    const hmw = saveAidtDefinitionHmw(finalized.content.draft, { id:"hmw",text:question,rationale:"时间紧",personaIds:["persona"],
      cardIds:[id],confirmed:false,archived:false }, interviews.revision);
    const hmwStage = stage(3,await confirmAidtGuideArtifact(stage(3,hmw),"hmw",ready(3,{}),"token",interviews));
    const legacy = await readAidtOutputDocuments({...query,stage:hmwStage,entityId:"hmw"});
    expect(legacy[0]).toMatchObject({code:"3-2",values:{user:"",scene:"",pain:"",outcome:"",question},additionalKeys:["question"]});
    hmwStage.content.guideMaterials = { [aidtGuideScopeKey(3,"hmw")]:{targetUser:"新生",scene:"午间",obstacle:"用时有限",outcome:"快速比较"} };
    const guided = await readAidtOutputDocuments({...query,stage:hmwStage,entityId:"hmw"});
    expect(guided[0]!.values).toEqual({user:"新生",scene:"午间",pain:"用时有限",outcome:"快速比较"});
    const withdrawn = stage(2,writeAidtInterview(interviews.content.draft,{...record,consent:{...record.consent,notes:false}}));
    expect(await readAidtOutputDocuments({...query,interviewStage:withdrawn})).toEqual([]);
  } finally { reader.mockRestore(); }
});
it("returns every frozen brainstorm sheet under its own stable ID after a different candidate or title is edited", async () => {
  const session = prepared(empty(),"a");
  const confirmed = confirmAidtBrainstormCompletion(session.draft,session.sessionId,session.ids,projectId);
  const frozen = stage(4,{...confirmed, ideas:confirmed.ideas.map(idea => ({...idea,title:"尚未接受的新题目"}))});
  const sheets = await readAidtOutputDocuments({step:4,stage:frozen,entityId:session.sessionId});
  expect(sheets.map(sheet => sheet.id)).toEqual(session.ids.map(key => "4-1:"+key));
  expect(sheets.map(sheet => sheet.values.pitch)).toEqual(session.draft.ideas.map(idea => idea.title));
  expect(sheets.every(sheet => !!sheet.media?.sketch)).toBe(true);
});

it("loads only exact confirmed Design boards and retains their native multi-frame export", async () => {
  const entityId = "qa-design";
  const fixture = readyFormalPrototypeFixture({projectId,designId:entityId,sourceRevision:3,
    fields:{verificationQuestion:"能否理解差别？",beforeTestBelief:"也许可以",verificationBasis:"尚无行为证据",verificationLimits:"静态理解",type:"界面",situation:"午间",task:"比较两款"},
    reference:{designId:entityId,versionId:"v1",designName:entityId,createdAt:"2026-11-21T00:00:00Z",seq:1,summary:"并排比较",frameCount:2,generatedFrameCount:2,source:"model"}});
  const draft = storeFormalPrototypeFixture(empty(),entityId,fixture.draft);
  expect(await readAidtOutputDocuments({step:5,stage:stage(5,draft),entityId})).toEqual([]);
  const confirmed = await confirmAidtGuideArtifact(stage(5,draft),entityId,ready(5,{}),"token");
  const [doc] = await readAidtOutputDocuments({step:5,stage:stage(5,confirmed),entityId});
  expect(doc).toMatchObject({code:"5-1",values:{purpose:"午间"}});
  expect(doc?.media?.images).toBeTruthy();
  await expect(doc!.printNativePages!({} as HTMLElement,new AbortController().signal)).rejects.toThrow("访问权限");
  const [authorized] = await readAidtOutputDocuments({step:5,stage:stage(5,confirmed),entityId,userId:"qa",sessionToken:"token"});
  const head = vi.spyOn(live,"readAidtStage").mockResolvedValue({stage:stage(5,empty())});
  try {
    await expect(authorized!.printNativePages!({} as HTMLElement,new AbortController().signal)).rejects.toThrow("版本或绑定已变化");
  } finally { head.mockRestore(); }
});

it("separates the field worksheet from the formal result and withholds a withdrawn response", async () => {
  const source = {schemaVersion:1 as const,question:"能否完成选择？",beforeTestBelief:"不确定",verificationBasis:"小组假设",verificationLimits:"理解",prototypeRef:"原型",prototypeDesignId:"design",prototypeVersionId:"v1",sourceStageRevision:2};
  const group = {...createAidtTestGroup(source,id)!,task:"选择时段",reflection:"要在实地复核",method:"survey" as const,
    source:{kind:"survey" as const,id:"survey"},surveyResponseId:"reply",sourceLocation:"答卷1",said:"回答",confirmedFromMessageId:"message",evidenceGap:"还需进行观察。"};
  const draft = updateAidtTestGroup(empty(),group);
  draft.fields[aidtTestMaterialsKey(id)] = JSON.stringify({schemaVersion:1,stage5Revision:2,designId:"design",versionId:"v1",goal:"选择时段",task:"在日历中选中时段",questions:"为什么选这个时段？",observation:"是否求助"});
  const current = stage(6,draft);
  current.content.guideMaterials = { [aidtGuideScopeKey(6,id)]:{feedback:"有效的地方：日期清晰\n疑问：能否撤销",improvement:"显示撤销按钮"} };
  const query = {step:6 as const,stage:current,entityId:id,sessionToken:"token"};
  access.mockClear();
  const pending = stage(6,updateAidtTestGroup(draft,{...group, confirmedFromMessageId:undefined}));
  const prepared = await readAidtOutputDocuments({...query,stage:pending});
  expect(prepared.map(doc=>doc.id)).toEqual(["6-1","6-2:blank"]);
  expect(prepared[1]).toMatchObject({code:"6-2",values:{positive:"",negative:"",question:"",idea:""}});
  expect(hasAidtPreparationOutput(pending,6,id)).toBe(true);
  expect(await hasAidtGuideArtifact(pending,6,id)).toBe(false);
  expect(access).not.toHaveBeenCalled();
  const changed = stage(6,{...pending.content.draft, fields:{...pending.content.draft.fields,
    [aidtTestMaterialsKey(id)]: JSON.stringify({...JSON.parse(pending.content.draft.fields[aidtTestMaterialsKey(id)]!), versionId:"v2"}),
  }});
  expect(hasAidtPreparationOutput(changed,6,id)).toBe(false);
  expect(await readAidtOutputDocuments({...query,stage:changed})).toEqual([]);
  access.mockResolvedValue({source:true,response:true,material:false});
  const docs = await readAidtOutputDocuments(query);
  expect(docs.map(doc=>doc.id)).toEqual(["6-1","6-2:blank","6-2","6-3"]);
  expect(docs[0]!.values.prototype).toBe("v1");
  expect(docs[1]!.values).toEqual(prepared[1]!.values);
  expect(docs[2]!.values).toEqual({positive:"日期清晰",negative:"",question:"能否撤销",idea:""});
  access.mockResolvedValue({source:true,response:false,material:false});
  const withdrawn = await readAidtOutputDocuments(query);
  expect(withdrawn[2]!.values.positive).toBe("");
  expect(withdrawn[3]!.values).toMatchObject({evidence:"还需进行观察。",now:"显示撤销按钮"});
  access.mockRejectedValue(new Error("来源读取失败"));
  await expect(readAidtOutputDocuments(query)).rejects.toMatchObject({
    prepared: [expect.objectContaining({id:"6-1"}), expect.objectContaining({id:"6-2:blank"})], cause:new Error("来源读取失败"),
  });
});
it("reads the named report only after confirmation and keeps freeform Markdown intact", async () => {
  const current = stage(6,empty());
  const report = {markdown:"# 课程总结\n\n学生确认的正文",sourceStageRevisions:[]};
  current.content.reports = { "report-a": report };
  const query = {step:7 as const,stage:current,entityId:"report-a"};
  expect(await readAidtOutputDocuments(query)).toEqual([]);
  current.content.reports["report-a"] = {...report,confirmedAtRevision:2};
  expect((await readAidtOutputDocuments(query))[0]).toMatchObject({id:"7-1",values:{markdown:report.markdown}});
});
