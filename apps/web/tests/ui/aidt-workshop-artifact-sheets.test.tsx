import * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { aidtGuideScopeKey } from "@repo/contracts/aidt-workshop/guide";
import { SharedStage } from "@repo/contracts/aidt-stages";
import { hasAidtTestMaterials } from "@repo/contracts/aidt-workshop/aidt-test-materials";
import { aidtSituationDiagramKey, readAidtSituationDiagram, setAidtSituationDiagram } from "@repo/contracts/aidt-workshop/aidt-situation-diagram";
import { interviewDocuments } from "@/features/aidt/lib/aidt-output-documents-interview";
import { AidtInterviewOutput } from "@/features/aidt/components/aidt-interview-output";
import { AidtDefinitionOutput } from "@/features/aidt/components/aidt-definition";
import { AidtIdeaOutput } from "@/features/aidt/components/aidt-idea-output";
import { AidtPrototypeEntityOutput } from "@/features/aidt/components/aidt-prototype-handoff";
import { AidtTestGroupOutput } from "@/features/aidt/components/aidt-test-conversation";
import { AidtReportOutput } from "@/features/aidt/components/aidt-report-output";
import { AidtReportPreview } from "@/features/aidt/components/aidt-report-preview";
import { AidtTestMaterialsPanel } from "@/features/aidt/components/aidt-test-worksheets";
import { writeAidtInterview, writeAidtInterviewFinding, confirmAidtInterviewFinding, writeAidtInterviewTranscript, setAidtInterviewPhoto, aidtInterviewMaterialKey } from "@/features/aidt/lib/aidt-interviews";
import { saveAidtDefinitionPersona, saveAidtDefinitionHmw } from "@/features/aidt/lib/aidt-definition";
import { confirmAidtPrototypeEntityHandoff } from "@/features/aidt/lib/aidt-prototype-handoff";
import { createAidtTestGroup, updateAidtTestGroup } from "@/features/aidt/lib/aidt-test-groups";
import { aidtUiReportMarkdown, emptyAidtUiDrafts, type AidtUiStageDraft } from "@/features/aidt/lib/aidt-ui-drafts";
import { completed, empty, projectId, readyFormalPrototypeFixture, storeFormalPrototypeFixture } from "../aidt-round-fixture-independent-qa";

const mock = vi.hoisted(() => ({ stage: vi.fn(), print: vi.fn(), evidence: vi.fn() }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ session: { currentOrgId: "org", userId: "student", sessionToken: "token" } }) }));
vi.mock("@/features/aidt/lib/live-aidt-stages", async original => ({ ...await original<object>(), readAidtStage: mock.stage }));
vi.mock("@/features/aidt/lib/aidt-print-preview", () => ({ previewAidtPdf: mock.print, previewAidtText: vi.fn() }));
vi.mock("@/features/aidt/lib/aidt-research-materials", async original => ({ ...await original<object>(), readAidtResearchMaterial: mock.evidence }));
vi.mock("@/components/canvas/canvas-stage", () => ({ CanvasStage: ({ markdown }: { markdown: string }) => <pre>{markdown}</pre> }));
vi.mock("@/features/aidt/components/aidt-prototype-image", () => ({ AidtPrototypeImagePreview: ({ reference }: { reference: { versionId: string } }) => <div>原型主图 {reference.versionId}</div> }));
vi.mock("@/features/aidt/components/aidt-research-material", () => ({
  AidtResearchMaterialPreview: ({ reference, onImageState }: { reference: { name: string }; onImageState?: (state: { src: string; failed: boolean }) => void }) => {
    React.useEffect(() => onImageState?.({ src: "blob:test-image", failed: false }), [onImageState]);
    return <span>{reference.name}</span>;
  },
}));
const id = "15c7b5e2-9d0e-4b10-bc47-000000000001";
const source = { projectId, artifactId: "note", versionId: "source-v1", runId: "run", name: "访谈笔记.txt", mime: "text/plain", sha256: "a".repeat(64), bytes: 50 };
function stage(number: 2 | 3 | 4 | 5 | 6, draft: AidtUiStageDraft, scope = id, materials: Record<string, string> = {}) {
  return SharedStage.parse({ stageId: number, revision: 2, projectId, updatedBy: "student", updatedAt: "2026-12-01T00:00:00Z", sourceStageRevisions: [],
    content: { schemaVersion: 1, draft, guideMaterials: { [aidtGuideScopeKey(number, scope)]: materials } } });
}

it("starts each column of the confirmed interview canvas at one, including legacy continuous numbering", async () => {
  const adopted = "主要问题\n1、何时？\n2、何地？\n3、何人？\n扩展问题\n4、为什么？\n5、如何做？\n6、结果呢？";
  const draft = writeAidtInterview(empty(), { version: 1, id, code: "U01", topicRevision: 1,
    topic: "充电", goal: "了解快速充电", original: "", adopted, guideConfirmed: true, consent: null });
  const [sheet] = await interviewDocuments({ step: 2, stage: stage(2, draft), entityId: id });
  expect(sheet?.values).toMatchObject({ primary: "1. 何时？\n2. 何地？\n3. 何人？",
    secondary: "1. 为什么？\n2. 如何做？\n3. 结果呢？" });
});

it("shows the two independently confirmed S2 sheets and withdraws the discovery template when its photo is unavailable", async () => {
  const person = { version: 1 as const, id, code: "U01", participantRole: "学生", topic: "午餐排队", topicRevision: 1, goal: "了解排队", original: "请回忆上次午餐。", adopted: "主要问题：从哪里开始？\n扩展问题：后来呢？", guideConfirmed: true,
    consent: { notes: true, audio: false, photos: true, observedAt: "2026-11-22T06:47:00Z" } };
  const noteKey = aidtInterviewMaterialKey(id, "note"), photoKey = aidtInterviewMaterialKey(id, "photo");
  let draft = writeAidtInterview(empty(), person);
  draft.fields[noteKey] = JSON.stringify(source);
  draft.fields[photoKey] = JSON.stringify({ ...source, mime: "image/png", name: "午餐现场.png", artifactId: "photo" });
  draft = setAidtInterviewPhoto(draft, id, photoKey, projectId);
  draft = writeAidtInterviewFinding(draft, person, { headlineKind: "quote", headline: "我要赶课", quote: "我要赶课", context: "午休排队" });
  draft = writeAidtInterviewTranscript(draft, id, { sourceKey: noteKey, text: "我要赶课", locator: "第 2 段", checked: true }, projectId);
  draft = confirmAidtInterviewFinding(draft, id, projectId);
  const view = render(<AidtInterviewOutput projectId={projectId} entityId={id} draft={draft} savedDraft={draft} guided />);
  const outline = screen.getByRole("article", { name: "访谈提纲" });
  expect(within(outline).getAllByRole("list")).toHaveLength(2);
  expect(await screen.findByRole("article", { name: "人物发现卡" })).toHaveTextContent("午餐现场.png学生");
  view.rerender(<AidtInterviewOutput projectId={projectId} entityId={id} draft={draft} savedDraft={draft} guided photoAllowed={false} />);
  expect(screen.queryByRole("article", { name: "人物发现卡" })).toBeNull();
  expect(screen.queryByRole("button", { name: "导出人物发现卡 PDF" })).toBeNull();
  expect(screen.getByRole("article", { name: "访谈提纲" })).toBeVisible();
  view.rerender(<AidtInterviewOutput projectId={projectId} entityId={id} draft={draft} savedDraft={draft} guided notesAllowed={false} />);
  const finding = screen.getByTestId("aidt-interview-finding");
  expect(finding).not.toHaveTextContent("我要赶课");
  expect(finding).not.toHaveTextContent("午休排队");
  const notesOnly = { ...person, consent: { ...person.consent, photos: false } };
  let drawn = writeAidtInterview(draft, notesOnly);
  expect(setAidtSituationDiagram(drawn, id, "只有一项")).toBe(drawn);
  drawn = setAidtSituationDiagram(drawn, id, "食堂入口\n查看队伍\n选择取餐口");
  drawn = confirmAidtInterviewFinding(drawn, id, projectId);
  view.rerender(<AidtInterviewOutput projectId={projectId} entityId={id} draft={drawn} savedDraft={drawn} guided photoAllowed={false} />);
  expect(within(screen.getByRole("article", { name: "人物发现卡" })).getByRole("figure", { name: "情境示意图" })).toHaveTextContent("选择取餐口");
  expect(screen.getByRole("button", { name: "导出人物发现卡 PDF" })).toBeEnabled();
  const withdrawn = writeAidtInterview(drawn, { ...notesOnly, consent: { ...notesOnly.consent, notes: false } });
  expect(readAidtSituationDiagram(withdrawn, id)).toBeNull();
  expect(withdrawn.fields[aidtSituationDiagramKey(id)]).toBeUndefined();
  view.rerender(<AidtInterviewOutput projectId={projectId} entityId={id} draft={drawn} savedDraft={drawn} guided notesAllowed={false} />);
  expect(screen.queryByRole("figure", { name: "情境示意图" })).toBeNull();
});

it("projects S3 persona and HMW from their own saved entity and guide scope", () => {
  const card = { id, participantCode: "U01", headline: "赶课", context: "午休", quote: "", sourceRef: "笔记", photoRef: "", headlineKind: "student-summary" as const };
  const common = { cardIds: [id], archived: false, confirmed: true };
  let draft = saveAidtDefinitionPersona(empty(), { ...common, id: "persona", name: "午休学生", situation: "午休", need: "及时用餐", behavior: "排队", limits: "一个样本" }, 2);
  draft = saveAidtDefinitionHmw(draft, { ...common, id: "hmw", text: "我们如何缩短等待？", rationale: "保留上课时间", personaIds: ["persona"] }, 2);
  const props = { availableCards: [card], availableCardsRevision: 2, discoveryCardFields: { ["interviewConfirmed:" + id]: "true" }, draft, readOnly: true, update: vi.fn() };
  const saved = stage(3, draft, "hmw", { targetUser: "学生", scene: "午休", obstacle: "排队", outcome: "赶上课" });
  const view = render(<AidtDefinitionOutput {...props} entityId="persona" savedStage={saved} />);
  expect(screen.getByRole("article", { name: "用户画像卡" })).toHaveTextContent("及时用餐");
  view.rerender(<AidtDefinitionOutput {...props} entityId="hmw" savedStage={saved} />);
  expect(screen.getByRole("article", { name: "HMW 卡" })).toHaveTextContent("期望结果 / 创造价值赶上课");
  view.rerender(<AidtDefinitionOutput {...props} entityId="hmw" savedStage={undefined} />);
  expect(screen.queryByRole("article", { name: "HMW 卡" })).toBeNull();
  expect(screen.queryByRole("button", { name: "打印问题" })).toBeNull();
});

it("includes the saved usage and verification goal on the S4 concept sheet", () => {
  const bundle = completed(empty(), "a"), entityId = bundle.ids[0]!;
  const saved = stage(4, bundle.draft, entityId, { usage: "依次比较", verificationGoal: "识别差异" });
  render(<AidtIdeaOutput projectId={projectId} entityId={entityId} draft={bundle.draft} savedDraft={bundle.draft} savedStage={saved} savedRevision={2} />);
  const sheet = screen.getByRole("article", { name: "点子描述单" });
  expect(sheet).toHaveTextContent("用户会怎样使用依次比较");
  expect(sheet).toHaveTextContent("最想验证什么识别差异");
});

it("renders the selected S5 image version with the confirmed purpose", () => {
  const designId = "native-card", prepared = readyFormalPrototypeFixture({ projectId, designId, sourceRevision: 1,
    fields: { verificationQuestion: "能否比较？", beforeTestBelief: "可能可以", verificationBasis: "访谈", verificationLimits: "静态图", type: "图", situation: "午休", task: "比较" },
    reference: { designId, versionId: "img-v1", designName: "菜单卡", seq: 1, summary: "菜单", source: "user", createdAt: "2026-11-22T07:00:00Z", frameCount: 1, generatedFrameCount: 1 } });
  const draft = confirmAidtPrototypeEntityHandoff(storeFormalPrototypeFixture(empty(), designId, prepared.draft), designId);
  const saved = stage(5, draft, designId, { purpose: "让学生比较", visualBrief: "并排展示菜单" });
  render(<AidtPrototypeEntityOutput designId={designId} projectId={projectId} stageDraft={draft} presentationOnly readOnly update={() => {}} workflow={{ matchesServer: true, ideas: prepared.sourceStage, savedPrototype: saved }} />);
  const sheet = screen.getByRole("article", { name: "原型展示板" });
  expect(sheet).toHaveTextContent("原型主图 img-v1");
  expect(sheet).toHaveTextContent("让学生比较");
});

function groupFixture() {
  return createAidtTestGroup({ schemaVersion: 1, prototypeRef: "菜单板", prototypeDesignId: "native-card", prototypeVersionId: "img-v1",
    question: "学生能否独立比较？", beforeTestBelief: "可能可以", verificationBasis: "访谈", verificationLimits: "静态图", sourceStageRevision: 2 }, id)!;
}
it("confirms and exports S6 pretest materials before any feedback exists", async () => {
  const group = groupFixture(), goal = "学生能否独立比较？";
  let saved = updateAidtTestGroup(empty(), group);
  function Host() {
    const [draft, setDraft] = React.useState(saved);
    return <AidtTestMaterialsPanel projectId={projectId} goal={goal} group={group} savedDraft={draft} readOnly={false} saveDraft={async change => {
      saved = change(draft); setDraft(saved); return true;
    }} />;
  }
  render(<Host />);
  expect(screen.queryByRole("article", { name: "测试问题清单" })).toBeNull();
  fireEvent.click(screen.getByText("准备测试材料"));
  for (const [label, value] of [["要请参与者做什么", "比较两个菜单"], ["要问的问题", "如何做决定？"], ["现场观察重点", "是否寻求协助"]]) {
    fireEvent.change(screen.getByLabelText(label!), { target: { value } });
  }
  fireEvent.click(screen.getByRole("button", { name: "确认并保存测试材料" }));
  expect(await screen.findByRole("article", { name: "测试问题清单" })).toHaveTextContent("img-v1");
  expect(screen.getByRole("article", { name: "四格反馈表" })).toHaveTextContent("现场填写");
  expect(hasAidtTestMaterials(saved, group, goal)).toBe(true);
  expect(hasAidtTestMaterials(saved, group, "其他测试目标")).toBe(false);
  mock.stage.mockResolvedValue({ stage: stage(6, saved) }); mock.print.mockResolvedValue("cancelled");
  fireEvent.click(screen.getByRole("button", { name: "打印测试清单和空白反馈表" }));
  await waitFor(() => expect(mock.print).toHaveBeenCalledOnce());
  const copy = mock.print.mock.calls[0]![0] as HTMLElement;
  expect(copy.querySelectorAll("[data-aidt-sheet]")).toHaveLength(2);
  expect(copy).toHaveTextContent("如何做决定？");
  expect(copy).not.toHaveTextContent("确认并保存");
});

it("fills S6 feedback quadrants only from authorized test evidence and keeps the improvement list separate", async () => {
  const group = { ...groupFixture(), material: source, sourceLocation: "笔记第一段", task: "比较菜单", said: "看得懂", reflection: "需要更大字号", confirmedFromMessageId: "assistant-result" };
  const draft = updateAidtTestGroup(empty(), group);
  const saved = stage(6, draft, id, { feedback: "有效的地方：能区分规格\n不顺的地方：小字难读", improvement: "加大字号" });
  mock.evidence.mockResolvedValue({}); mock.stage.mockResolvedValue({ stage: null });
  render(<AidtTestGroupOutput projectId={projectId} draft={draft} savedDraft={draft} savedStage={saved} activeEntityId={id} readOnly />);
  const feedback = screen.getByRole("article", { name: "四格反馈表" });
  await waitFor(() => expect(feedback).toHaveTextContent("小字难读"));
  expect(feedback).toHaveTextContent("？ 疑问未记录");
  expect(screen.getByRole("article", { name: "迭代记录卡" })).toHaveTextContent("当前要改进的列表加大字号");
});

it("renders all six confirmed S7 chapters in saved order and withholds draft PDF export", () => {
  const drafts = emptyAidtUiDrafts(), markdown = aidtUiReportMarkdown(drafts), change = vi.fn();
  const view = render(<AidtReportOutput shared={{ serverMarkdown: markdown, confirmedAtRevision: 2 }} />);
  const headings = within(screen.getByRole("article", { name: "报告正文" })).getAllByRole("heading", { level: 2 });
  expect(headings.map(node => node.textContent?.trim())).toEqual(["一、项目背景", "二、团队介绍", "三、用户与问题", "四、项目过程", "五、成果与影响", "六、团队反思"]);
  expect(screen.queryByRole("textbox")).toBeNull();
  view.unmount();
  render(<AidtReportPreview drafts={drafts} text={markdown} sourceRevision={1} revision={1} onChange={change} regenerate={vi.fn()} readOnly={false} initialPreview />);
  expect(screen.queryByRole("button", { name: "PDF 打印预览" })).toBeNull();
});
