import { expect, it, vi } from "vitest";
import { readAidtSituationDiagram } from "@repo/contracts/aidt-workshop/aidt-situation-diagram";
import { StageDraft } from "@repo/contracts/aidt-stages";
import type { AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { addAidtProblem, readAidtProblemEntityDraft, updateAidtProblemEntity } from "@/features/aidt/lib/aidt-problem-entities";
import { confirmAidtGuideArtifact, hasAidtGuideArtifact } from "@/features/aidt/lib/aidt-guide-artifact";
import type { AidtSharedStage } from "@/features/aidt/lib/live-aidt-stages";
import { prepared, readyFormalPrototypeFixture, storeFormalPrototypeFixture, empty, projectId } from "./aidt-round-fixture-independent-qa";
import * as api from "@/features/aidt/lib/live-aidt-stages";
import { aidtInterviewMaterialKey, writeAidtInterview, writeAidtInterviewFinding, writeAidtInterviewTranscript } from "@/features/aidt/lib/aidt-interviews";
import { saveAidtDefinitionPersona } from "@/features/aidt/lib/aidt-definition";
import { emptyAidtUiDrafts, type AidtUiStageDraft } from "@/features/aidt/lib/aidt-ui-drafts";

it("turns a reviewed conversation into the named problem's native handoff while other cards stay drafts", async () => {
  const first = "bbca79eb-f73f-476a-b2cb-d499d0207aa3";
  const other = "4bfe728e-691c-4677-a570-d0a8aa16be9d";
  const answers = { people: "新生", scene: "借阅大厅", initial: "怎样找到预约书架？", whyWorthStudying: "了解标识与取书耗时的关系",
    problemSources: '["guess"]', sourceDetails: "这是小组提出的假设，仍待访谈核实。" };
  const directory = addAidtProblem(addAidtProblem(emptyAidtUiDrafts()[1]!, first, "预约取书"), other, "自习室");
  const local = updateAidtProblemEntity(directory, first, old => ({ ...old, fields: answers }));
  const stage: AidtSharedStage = { projectId: "p", stageId: 1, revision: 4, updatedBy: "student", updatedAt: "2026-12-01T00:00:00Z",
    sourceStageRevisions: [], content: { schemaVersion: 1, draft: StageDraft.parse(local) } };
  const state: AidtGuideState = { stageId: 1, revision: 2, artifactRevision: 4, phase: "ready", confirmed: answers,
    currentField: null, proposal: null, waitingFor: null };
  expect(await hasAidtGuideArtifact(stage, 1, first)).toBe(false);
  const next = await confirmAidtGuideArtifact(stage, first, state, "token");
  expect(next.fields.problemHandoffEntity).toBe(first);
  expect(readAidtProblemEntityDraft(next, first).fields.rewrittenTheme).toBe(answers.initial);
  const manual = updateAidtProblemEntity(local, first, old => ({ ...old, fields: { ...old.fields, rewrittenTheme: "怎样让新生找到已预约的书？" } }));
  const revised = await confirmAidtGuideArtifact({ ...stage, content: { ...stage.content, draft: StageDraft.parse(manual) } }, first, state, "token");
  expect(readAidtProblemEntityDraft(revised, first).fields.rewrittenTheme).toBe("怎样让新生找到已预约的书？");
  const saved = { ...stage, content: { ...stage.content, draft: StageDraft.parse(next) } };
  expect(await hasAidtGuideArtifact(saved, 1, first)).toBe(true);
  expect(await hasAidtGuideArtifact(saved, 1, other)).toBe(false);
  const changed = updateAidtProblemEntity(next, first, old => ({ ...old, fields: { ...old.fields, initial: "修订后的问题" } }));
  expect(await hasAidtGuideArtifact({ ...saved, content: { ...saved.content, draft: StageDraft.parse(changed) } }, 1, first)).toBe(false);
});

it("keeps an actual prototype version as a native generation prerequisite", async () => {
  const stage: AidtSharedStage = { projectId: "p", stageId: 5, revision: 1, updatedBy: "student", updatedAt: "2026-12-01T00:00:00Z",
    sourceStageRevisions: [], content: { schemaVersion: 1, draft: StageDraft.parse(emptyAidtUiDrafts()[5]) } };
  const state: AidtGuideState = { stageId: 5, revision: 2, artifactRevision: 1, phase: "ready", confirmed: { purpose: "核对导览", visualBrief: "现场地图", prototypeType: "界面" }, currentField: null, proposal: null, waitingFor: null };
  await expect(confirmAidtGuideArtifact(stage, "design", state, "token")).rejects.toThrow("本轮实际原型图");
  expect(await hasAidtGuideArtifact(stage, 5, "design")).toBe(false);
});

function saved(stageId: 2 | 3 | 4 | 5, draft: AidtUiStageDraft): AidtSharedStage {
  return { projectId, stageId, revision: 3, updatedBy: "student", updatedAt: "2026-12-01T00:00:00Z",
    sourceStageRevisions: [], content: { schemaVersion: 1, draft: StageDraft.parse(draft) } };
}
function ready(stageId: 2 | 3 | 4 | 5, confirmed: Record<string, string>): AidtGuideState {
  return { stageId, revision: 3, artifactRevision: 3, phase: "ready", confirmed, currentField: null, proposal: null, waitingFor: null };
}
it("confirms a located interview quote and reuses its authorized card to confirm a persona", async () => {
  const id = "a213a14a-9b19-4caf-bcb3-e2db74a797cd", quote = "我先看类别";
  const record = { version: 1 as const, topicRevision: 1, id, code: "U01", topic: "点单", goal: "了解挑选顺序",
    photoChoice: "diagram" as const, original: "你先看到了什么？", adopted: "你先看到了什么？", guideConfirmed: true,
    consent: { notes: true, photos: false, audio: false, observedAt: "2026-12-01T00:00:00Z" } };
  let interview = writeAidtInterview(empty(), record);
  const key = aidtInterviewMaterialKey(id, "note");
  interview.fields[key] = JSON.stringify({ projectId, runId: "run", artifactId: "note", versionId: "v1", name: "课堂夹具.txt", mime: "text/plain", sha256: "b".repeat(64), bytes: 42 });
  interview = writeAidtInterviewFinding(interview, record, { quote, context: "点单" });
  interview = writeAidtInterviewTranscript(interview, id, { sourceKey: key, text: quote + "，再比较价格。", locator: "第 2 段", checked: true }, projectId);
  const result = saved(2, await confirmAidtGuideArtifact(saved(2, interview), id, ready(2, { quote, context: "点单" }), "token"));
  expect(readAidtSituationDiagram(result.content.draft, id)).toEqual(["当时情境 · 点单", "受访者原话 · " + quote]);
  expect(await hasAidtGuideArtifact(result, 2, id)).toBe(true);
  const correctedQuote = "再比较价格";
  const correctedFinding = writeAidtInterviewFinding(result.content.draft, record, { quote: correctedQuote });
  const correctedState = ready(2, { quote: correctedQuote });
  const corrected = await confirmAidtGuideArtifact(saved(2, correctedFinding), id, correctedState, "token");
  expect(corrected.discoveryCards?.find(card => card.id === id)).toMatchObject({ headlineKind: "quote", headline: correctedQuote, quote: correctedQuote });
  expect(await hasAidtGuideArtifact(saved(2, corrected), 2, id)).toBe(true);
  const summarized = writeAidtInterviewFinding(corrected, record, { headlineKind: "student-summary", headline: "学生会比较价格" });
  const reviewedSummary = await confirmAidtGuideArtifact(saved(2, summarized), id, correctedState, "token");
  expect(reviewedSummary.discoveryCards?.find(card => card.id === id)?.headline).toBe("学生会比较价格");
  const person = saveAidtDefinitionPersona({ ...empty(), fields: { surpriseStatus: "none", surpriseConfirmed: "true" } },
    { id: "persona1", name: "学生", behavior: "先看类别", need: "找到合适菜单", situation: "午间点单", limits: "",
      confirmed: false, archived: false, cardIds: [id] }, result.revision);
  const read = vi.spyOn(api, "readAidtStage").mockResolvedValue({ stage: result });
  try {
    const finalized = saved(3, await confirmAidtGuideArtifact(saved(3, person), "persona1", ready(3, {}), "token", result));
    expect(read).toHaveBeenCalledWith(projectId, 2, "token", undefined);
    expect(await hasAidtGuideArtifact(finalized, 3, "persona1", result)).toBe(true);
    const withdrawn = writeAidtInterview(result.content.draft, { ...record, consent: { ...record.consent, notes: false } });
    expect(await hasAidtGuideArtifact(finalized, 3, "persona1", saved(2, withdrawn))).toBe(false);
  } finally { read.mockRestore(); }
});

it("confirms the reviewed observation as a student summary without attributing a participant quote", async () => {
  const id = "a213a14a-9b19-4caf-bcb3-e2db74a797cc";
  const record = { version: 1 as const, kind: "observation" as const, topicRevision: 1, id, code: "O01", topic: "点单",
    goal: "记录学生看价签的动作", original: "观察窗口", adopted: "观察窗口", guideConfirmed: true,
    consent: { notes: true, photos: false, audio: false, observedAt: "2026-12-01T00:00:00Z" } };
  let draft = writeAidtInterview(empty(), record);
  const key = aidtInterviewMaterialKey(id, "note");
  draft.fields[key] = JSON.stringify({ projectId, runId: "run", artifactId: "note", versionId: "v1", name: "观察记录.txt", mime: "text/plain", sha256: "b".repeat(64), bytes: 42 });
  const observationFinding = "两人先比较价格，再走向窗口。", context = "午间开放的两个点单窗口前";
  draft = writeAidtInterviewFinding(draft, record, { headline: observationFinding, context });
  draft = writeAidtInterviewTranscript(draft, id, { sourceKey: key, text: "两人查看两个价签，随后走向左边窗口。", locator: "第 3 段", checked: true }, projectId);
  const stage = saved(2, draft);
  await expect(confirmAidtGuideArtifact(stage, id, ready(2, { observationFinding: "两人直接走向窗口", context }), "token")).rejects.toThrow("重新核对");
  const confirmed = await confirmAidtGuideArtifact(stage, id, ready(2, { observationFinding, context }), "token");
  expect(confirmed.discoveryCards?.find(card => card.id === id)).toMatchObject({ headline: observationFinding, headlineKind: "student-summary", quote: "", sourceRef: "观察记录.txt · 第 3 段" });
  expect(await hasAidtGuideArtifact(saved(2, confirmed), 2, id)).toBe(true);
});

it("turns reviewed brainstorm sheets and a bound prototype image into their native outputs", async () => {
  const session = prepared(empty(), "a");
  const source = saved(4, session.draft);
  const brainstorm = saved(4, await confirmAidtGuideArtifact(source, session.sessionId, ready(4, {}), "token"));
  expect(await hasAidtGuideArtifact(brainstorm, 4, session.sessionId)).toBe(true);
  const designId = "qa-design";
  const model = readyFormalPrototypeFixture({ projectId, designId, sourceRevision: 3,
    fields: { verificationQuestion: "能否理解差别？", beforeTestBelief: "也许可以", verificationBasis: "尚无行为证据", verificationLimits: "静态理解", type: "静态图", situation: "午休", task: "比较两款" },
    reference: { designId, versionId: "v1", designName: designId, createdAt: "2026-11-21T00:00:00Z", seq: 1, summary: "并排对比", frameCount: 2, generatedFrameCount: 2, source: "model" } });
  const prototype = saved(5, storeFormalPrototypeFixture(empty(), designId, model.draft));
  const produced = saved(5, await confirmAidtGuideArtifact(prototype, designId, ready(5, {}), "token"));
  expect(await hasAidtGuideArtifact(produced, 5, designId)).toBe(true);
});
