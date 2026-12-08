import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AIDT_GUIDE_FIELDS, type AidtGuideStage, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { CopilotKitV2AgentSelectionProvider } from "@/lib/copilotkit-v2-agent-selection";
import { ChatHostTextActionContext } from "@/components/chat/chat-host-panel";
import { AidtGuideTurn } from "@/features/aidt/components/aidt-guide-turn";
import { AidtCardLayout } from "@/features/aidt/components/aidt-card-layout";
import { GuideSnapshotContext, type GuideSnapshots } from "@/features/aidt/lib/aidt-guide-cache";
import { AidtFieldGuide } from "@/features/aidt/components/aidt-field-guide";
import { StageDraft } from "@repo/contracts/aidt-stages";
import type { HostSendInput } from "@/lib/chat/host-run-context";
import { readAidtStage } from "@/features/aidt/lib/live-aidt-stages";
import { AidtMaterialPreflight, AidtStepAgentContext, AidtMaterialTurnContext, type AidtMaterialTurn, AidtNativeTurnContext } from "@/features/aidt/components/aidt-native-turn-context";
import { writeAidtInterview, readAidtInterviews } from "@/features/aidt/lib/aidt-interviews";
import type { AidtUiStageDraft } from "@/features/aidt/lib/aidt-ui-drafts";
import { requestAidtGuide } from "@/features/aidt/lib/live-aidt-guide";

vi.mock("@/features/aidt/lib/live-aidt-stages", async original => ({ ...await original<typeof import("@/features/aidt/lib/live-aidt-stages")>(), readAidtStage: vi.fn() }));
const restore = vi.hoisted(() => vi.fn());
vi.mock("@/lib/copilotkit-v2-run-restore", () => ({ useCopilotKitV2RunRestore: restore }));
vi.mock("@/features/aidt/lib/live-aidt-guide", () => ({ requestAidtGuide: vi.fn() }));
const request = vi.mocked(requestAidtGuide);
const scope = { projectId: "p", entityId: "card", sessionToken: "session" };
function session(stageId: AidtGuideStage, partial = false) {
  const field = AIDT_GUIDE_FIELDS[stageId][0]!;
  let stored: AidtGuideState = { stageId, phase: partial ? "collecting" : "ready", proposal: null, currentField: partial ? field : null,
    revision: 2, artifactRevision: 10, waitingFor: null, confirmed: partial ? {} : { [field.id]: "小组已核对" } };
  const summary = { missing: partial ? [field.id] : [], blockers: [], suggestions: [] };
  request.mockReset().mockImplementation(async (_, _signal, command) => {
    if (command?.action === "requestEnd") stored = { ...stored, revision: 3, round: { phase: "choosing", ...summary } };
    if (command?.action === "endDirect") stored = { ...stored, revision: 4, round: { phase: "review", mode: "direct", ...summary } };
    if (command?.action === "confirmRound") stored = { ...stored, revision: 5, round: { ...stored.round!, phase: "closed" } };
    return stored;
  });
  const sendText = vi.fn(async (message: string) => {
    const infer = message === "请推理补充剩余信息";
    stored = { ...stored, revision: 4, round: { ...summary, phase: "review", mode: infer ? "infer" : "direct",
      suggestions: infer ? [{ fieldId: field.id, value: "一项推测" }] : [] } };
    return true;
  });
  const generate = vi.fn().mockResolvedValue(undefined);
  const draw = (turn: number, available = true) => <ChatHostTextActionContext.Provider value={{ projectId: "p", threadId: "bound", available,
    running: false, occupied: false, failed: false, sendText }}>
    <AidtNativeTurnContext.Provider value={turn}><AidtFieldGuide {...scope} stageId={stageId} readOnly={false}
      onGenerate={generate} onArtifactChanged={vi.fn()} /></AidtNativeTurnContext.Provider>
  </ChatHostTextActionContext.Provider>;
  return { draw, generate, sendText, initialState: stored };
}

it.each([1, 2, 3, 4, 5, 6, 7] as const)("step %i presents a direct review without a model call and only the review button finalizes", async stageId => {
  const flow = session(stageId);
  render(flow.draw(0));
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "结束本轮" }));
  expect(flow.sendText).not.toHaveBeenCalled();
  const confirm = await screen.findByTestId("aidt-guide-confirm");
  expect(flow.generate).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() => expect(flow.generate).toHaveBeenCalledTimes(1));
  expect(request.mock.calls.flatMap(call => call[2] ? [call[2].action] : [])).toEqual(["endDirect", "confirmRound"]);
  expect(flow.generate.mock.calls[0]?.[0].round.phase).toBe("closed");
});

it("restores inferred suggestions, missing fields and a closed partial summary without producing an artifact", async () => {
  const flow = session(2, true);
  const ui = render(flow.draw(0));
  fireEvent.click(await screen.findByRole("button", { name: "结束本轮" }));
  fireEvent.click(await screen.findByRole("button", { name: "让 AI 推理补充" }));
  expect(flow.sendText).toHaveBeenCalledWith("请推理补充剩余信息");
  ui.unmount();
  render(flow.draw(0));
  expect(await screen.findByText("AI 推测，尚待验证")).toBeVisible();
  expect(screen.getByText(/尚缺：/)).toHaveTextContent("访谈对象");
  fireEvent.click(screen.getByRole("button", { name: "确认结束本轮" }));
  expect(await screen.findByText("本轮已结束")).toBeVisible();
  expect(flow.generate).not.toHaveBeenCalled();
});

it("keeps research authorization in its scoped tools and never applies restored Chat messages as consent", async () => {
  const entityId = "11111111-1111-4111-8111-111111111111";
  const note = "已获授权：共享文字记录";
  const state: AidtGuideState = { stageId: 2, phase: "collecting", confirmed: {}, proposal: null, currentField: AIDT_GUIDE_FIELDS[2][0],
    revision: 1, artifactRevision: 1, waitingFor: null, exchanges: [{ student: note, assistant: "了解" }] };
  request.mockReset().mockResolvedValue(state);
  let draft = writeAidtInterview({ fields: {}, ideas: [], selectedIdeaId: "" }, { version: 1, id: entityId, code: "U01", topicRevision: 1,
    topic: "排队", goal: "记录现场", original: "当时发生什么？", adopted: "当时发生什么？", guideConfirmed: true, consent: null });
  const saveDraft = vi.fn(async (change: (current: AidtUiStageDraft) => AidtUiStageDraft) => { draft = change(draft); return true; });
  const view = (materialTurn: AidtMaterialTurn | null) => <AidtMaterialTurnContext.Provider value={materialTurn}>
    <AidtFieldGuide {...scope} entityId={entityId} stageId={2} readOnly={false} onArtifactChanged={vi.fn()}
      interviewMaterials={{ ...scope, entityId, draft, readOnly: false, saveDraft }} />
  </AidtMaterialTurnContext.Provider>;
  const ui = render(view(null));
  fireEvent.click(await screen.findByRole("button", { name: "授权范围" }));
  expect(screen.getByRole("checkbox", { name: "共享文字记录" })).not.toBeChecked();
  expect(saveDraft).not.toHaveBeenCalled();
  let consumed = false;
  const consume = () => { if (consumed) return false; consumed = true; return true; };
  const accepted = { id: "my-live-message", runId: "run-a", threadId: "thread", text: note, consume };
  ui.rerender(view(accepted));
  expect(saveDraft).not.toHaveBeenCalled();
  const finish = () => restore.mock.calls.slice().reverse().find(args => args[0] === "run-a")![2];
  act(() => finish()({ kind: "settled", view: { runId: "run-a", threadId: "thread", status: "failed" } }));
  expect(saveDraft).not.toHaveBeenCalled();
  ui.rerender(view({ ...accepted, runId: "run-b" }));
  act(() => restore.mock.calls.slice().reverse().find(args => args[0] === "run-b")![2]({ kind: "settled", view: { runId: "run-b", threadId: "thread", status: "succeeded" } }));
  await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(1));
  expect(readAidtInterviews(draft.fields)[0]?.consent?.notes).toBe(true);
  ui.unmount();
  render(view(null));
  await screen.findByLabelText("访谈材料对话");
  expect(saveDraft).toHaveBeenCalledTimes(1);
});


it("directly reviews current materials with a different agent selected", async () => {
  const flow = session(1, true);
  render(<CopilotKitV2AgentSelectionProvider initialAgentId="other-agent"><AidtStepAgentContext.Provider value="workshop-agent">
    {flow.draw(0)}
  </AidtStepAgentContext.Provider></CopilotKitV2AgentSelectionProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "结束本轮" }));
  expect(await screen.findByRole("button", { name: "切回本步骤 Agent 以推理补充" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "直接结束" }));
  expect(await screen.findByRole("button", { name: "确认结束本轮" })).toBeVisible();
  expect(flow.sendText).not.toHaveBeenCalled();
});

it.each(["redacted", "denied"])("displays legacy guide messages only on demand and clears them on a %s reread", async mode => {
  const flow = session(2, true);
  const base = flow.initialState;
  const oldStudent = "旧访谈的受保护引语";
  const oldAssistant = "当时的**追问**";
  request.mockReset().mockResolvedValueOnce({ ...base, exchanges: [{ student: oldStudent, assistant: oldAssistant }] });
  if (mode === "denied") request.mockRejectedValueOnce(new Error("拒绝读取"));
  else request.mockResolvedValueOnce({ ...base, exchanges: [] });
  const ui = render(flow.draw(0));
  const archive = await screen.findByText("历史步骤引导");
  expect(screen.queryByText(oldStudent)).toBeNull();
  fireEvent.click(archive);
  expect(await screen.findByText(oldStudent)).toBeVisible();
  expect(screen.getByText("追问").tagName).toBe("STRONG");
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(flow.sendText).not.toHaveBeenCalled();
  ui.rerender(flow.draw(1));
  await waitFor(() => expect(screen.queryByText("历史步骤引导")).toBeNull());
  expect(screen.queryByText(oldStudent)).toBeNull();
});

it("reconciles a newer recovered guide head, then confirms the exact revision written by the next native turn", async () => {
  const { initialState } = session(1);
  const changed = vi.fn(), generate = vi.fn();
  const draw = (parentHead: number, turn: number) => <AidtNativeTurnContext.Provider value={turn}>
    <AidtFieldGuide {...scope} stageId={1} readOnly={false} artifactRevision={parentHead}
      onArtifactChanged={changed} onGenerate={generate} />
  </AidtNativeTurnContext.Provider>;
  const view = render(draw(8, 0));
  await waitFor(() => expect(changed).toHaveBeenCalledWith());
  view.rerender(draw(10, 0));
  await screen.findByRole("button", { name: "结束本轮" });
  const reviewed: AidtGuideState = { ...initialState, artifactRevision: 12, revision: 5,
    round: { phase: "review", mode: "direct", blockers: [], missing: [], suggestions: [] } };
  request.mockImplementation(async (_scope, _signal, command) => command?.action === "confirmRound"
    ? { ...reviewed, revision: 6, round: { ...reviewed.round!, phase: "closed" } } : reviewed);
  view.rerender(draw(10, 1));
  await waitFor(() => expect(changed).toHaveBeenCalledWith({ before: 10, after: 12 }));
  view.rerender(draw(12, 1));
  const button = await screen.findByRole("button", { name: "确认并生成问题方向卡" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(generate).toHaveBeenCalledWith(expect.objectContaining({ revision: 6, artifactRevision: 12 }), expect.any(AbortSignal)));
  expect(request.mock.calls.at(-1)?.[2]).toMatchObject({ action: "confirmRound", expectedRevision: 5, expectedArtifactRevision: 12 });
});

it("checks the saved interview's authorization before dispatching original text, excerpts or native attachments", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const draft = writeAidtInterview({ fields: {}, ideas: [], selectedIdeaId: "" }, { version: 1, id, code: "P01", topicRevision: 1,
    topic: "等车", goal: "记录", original: "发生什么？", adopted: "发生什么？", guideConfirmed: true, consent: null });
  const stage = { projectId: "p", stageId: 2, revision: 2, updatedAt: "", updatedBy: "u", sourceStageRevisions: [],
    content: { schemaVersion: 1 as const, draft: StageDraft.parse(draft) } };
  vi.mocked(readAidtStage).mockResolvedValue({ stage });
  const preflight = { restrictions: { current: 0 }, current: null as ((input: HostSendInput) => Promise<number>) | null };
  const persist = vi.fn();
  const flow = session(2);
  render(<AidtMaterialPreflight.Provider value={preflight}><AidtFieldGuide {...scope} stageId={2} entityId={id}
    readOnly={false} onArtifactChanged={vi.fn()} interviewMaterials={{ ...scope, entityId: id, draft, readOnly: false, saveDraft: persist }} /></AidtMaterialPreflight.Provider>);
  await screen.findByLabelText("访谈材料对话");
  await expect(preflight.current!({ text: "原文：尚未授权", attachmentMimes: [] })).rejects.toThrow("共享授权");
  await expect(preflight.current!({ text: "摘录：尚未授权", attachmentMimes: [] })).rejects.toThrow("共享授权");
  await expect(preflight.current!({ text: "访谈照片", attachmentMimes: ["image/png"] })).rejects.toThrow("共享授权");
  expect(persist).not.toHaveBeenCalled();
  expect(flow.sendText).not.toHaveBeenCalled();
});

it("confirms a ready discovery card through the composer without starting an agent run", async () => {
  const flow = session(2);
  const preflight = { current: null, restrictions: { current: 0 } } as React.ContextType<typeof AidtMaterialPreflight> & {};
  const draft = { fields: {}, ideas: [], selectedIdeaId: "" };
  render(<AidtMaterialPreflight.Provider value={preflight}><AidtFieldGuide {...scope} stageId={2} readOnly={false}
    interviewMaterials={{...scope, draft, readOnly: false, saveDraft: vi.fn()}}
    onGenerate={flow.generate} onArtifactChanged={vi.fn()} /></AidtMaterialPreflight.Provider>);
  await screen.findByText(/发现卡已准备好/);
  await act(async () => { expect(await preflight.current!({text:"核对发现卡", attachmentMimes:[]})).toBe("handled"); });
  await screen.findByText(/回复「确认发现卡」保存/);
  await act(async () => {
    expect(await preflight.current!({text:"确认", attachmentMimes:[]})).toBe("handled");
  });
  expect(flow.generate).toHaveBeenCalledTimes(1);
  expect(flow.generate.mock.calls[0]?.[0].round.phase).toBe("closed");
});

it("uses the guide endpoint for the advertised outline request before a model run", async () => {
  const flow = session(2, true);
  const currentField = AIDT_GUIDE_FIELDS[2].find(field => field.id === "interviewQuestions")!;
  request.mockResolvedValue({ ...flow.initialState, currentField });
  const preflight = { current: null, restrictions: { current: 0 } } as React.ContextType<typeof AidtMaterialPreflight> & {};
  render(<AidtMaterialPreflight.Provider value={preflight}><AidtFieldGuide {...scope} stageId={2} readOnly={false}
    interviewMaterials={{...scope, draft: { fields: {}, ideas: [], selectedIdeaId: "" }, readOnly: false, saveDraft: vi.fn()}}
    onArtifactChanged={vi.fn()} /></AidtMaterialPreflight.Provider>);
  await screen.findByRole("button", {name: "用问题模板拟提纲"});
  await act(async () => { expect(await preflight.current!({text: "帮我拟几个", attachmentMimes: []})).toBe("handled"); });
  expect(request.mock.lastCall?.[2]).toMatchObject({action: "message", value: "帮我拟几个", expectedArtifactRevision: 10});
});

it("keeps a template edit as a proposal until the group explicitly adopts it", async () => {
  const flow = session(2, true);
  const field = AIDT_GUIDE_FIELDS[2].find(field => field.id === "interviewQuestions")!;
  const initial = "主要问题\n1、上一次是什么时候？\n扩展问题\n1、结果怎样？";
  let current: AidtGuideState = { ...flow.initialState, currentField: field, proposal: { fieldId: field.id, value: initial } };
  request.mockImplementation(async (_scope, _signal, command) => {
    if (command?.action === "propose") current = { ...current, proposal: { fieldId: field.id, value: command.value }, revision: 3 };
    if (command?.action === "message") current = { ...current, confirmed: { interviewQuestions: current.proposal!.value }, proposal: null, currentField: null, revision: 4 };
    return current;
  });
  render(flow.draw(0));
  fireEvent.click(await screen.findByRole("button", { name: "编辑问题" }));
  const value = initial.replace("结果怎样", "谁参与了讨论");
  fireEvent.change(screen.getByLabelText("编辑访谈提纲"), {target: {value}});
  fireEvent.click(screen.getByRole("button", {name: "保存修改并核对"}));
  await waitFor(() => expect(current.proposal?.value).toBe(value));
  expect(current.confirmed.interviewQuestions).toBeUndefined();
  fireEvent.click(await screen.findByRole("button", { name: "确认访谈提纲" }));
  await waitFor(() => expect(current.confirmed.interviewQuestions).toBe(value));
});

it.each([1, 2, 3, 4, 5, 6, 7] as const)("step %i lets the group revise a proposal before advancing to the next question", async stage => {
  const flow = session(stage, true);
  const [first, second] = AIDT_GUIDE_FIELDS[stage];
  let state = flow.initialState;
  request.mockImplementation(async (_scope, _signal, command) => {
    if (command?.action === "propose") state = { ...state, revision: state.revision + 1, proposal: { fieldId: first.id, value: command.value } };
    if (command?.action === "confirm") state = { ...state, revision: state.revision + 1, currentField: second,
      confirmed: { [first.id]: state.proposal!.value }, proposal: null };
    return state;
  });
  render(flow.draw(0, false));
  fireEvent.click(await screen.findByRole("button", {name:"填写这一项"}));
  fireEvent.change(screen.getByLabelText("小组回答"), {target:{value:"初稿"}});
  fireEvent.click(screen.getByRole("button", {name:"提交核对"}));
  fireEvent.click(await screen.findByRole("button", {name:"修改回答"}));
  fireEvent.change(screen.getByLabelText("小组回答"), {target:{value:"讨论后的修订"}});
  fireEvent.click(screen.getByRole("button", {name:"提交核对"}));
  await waitFor(() => expect(state.proposal?.value).toBe("讨论后的修订"));
  expect(state.confirmed[first.id]).toBeUndefined();
  fireEvent.click(await screen.findByRole("button", {name:"确认这一项"}));
  expect(await screen.findByText(second.prompt)).toBeVisible();
  expect(state.confirmed[first.id]).toBe("讨论后的修订");
});

it("asks the active step coach about the current field without confirming a group answer", async () => {
  const flow = session(1, true);
  const view = render(flow.draw(0, false));
  fireEvent.click(await screen.findByRole("button", {name:"填写这一项"}));
  fireEvent.change(screen.getByLabelText("小组回答"), {target: {value: "尚在讨论的想法"}});
  view.rerender(flow.draw(0));
  fireEvent.click(await screen.findByRole("button", {name:"请引导师解释"}));
  expect(screen.getByLabelText("小组回答")).toHaveValue("尚在讨论的想法");
  expect(flow.sendText).toHaveBeenCalledWith(expect.stringContaining(flow.initialState.currentField!.label));
  expect(request.mock.calls.map(call => call[2]).filter(Boolean)).toEqual([]);
});

it("submits the contract key when the group selects a Chinese answer", async () => {
  const flow = session(6, true);
  const field = AIDT_GUIDE_FIELDS[6].find(item => item.id === "understandingChangeStatus")!;
  request.mockResolvedValue({ ...flow.initialState, currentField: field });
  render(flow.draw(0));
  fireEvent.click(await screen.findByRole("button", { name: "填写这一项" }));
  const option = screen.getByRole<HTMLOptionElement>("option", { name: "有变化" });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: option.value } });
  fireEvent.click(screen.getByRole("button", { name: "提交核对" }));
  expect(request.mock.calls.at(-1)?.[2]).toMatchObject({ action: "propose", value: "changed" });
});

it("limits the verification question to the length accepted by the proposal command", async () => {
  const flow = session(5, true);
  const field = AIDT_GUIDE_FIELDS[5].find(item => item.id === "verificationQuestion")!;
  request.mockResolvedValue({ ...flow.initialState, currentField: field });
  render(flow.draw(0, false));
  fireEvent.click(await screen.findByRole("button", { name: "填写这一项" }));
  expect(screen.getByLabelText("小组回答")).toHaveAttribute("maxlength", "2000");
});

it("recovers an unsent answer only for the same draft and clears it on cancellation", () => {
  const turn = (key: string) => <AidtGuideTurn field={AIDT_GUIDE_FIELDS[1][0]} draftKey={key}
    readOnly={false} disabled={false} submit={vi.fn()} />;
  const first = render(turn("group-a"));
  fireEvent.click(screen.getByText("填写这一项"));
  fireEvent.change(screen.getByLabelText("小组回答"), {target: {value: "课间借书"}});
  first.unmount();
  const other = render(turn("group-b"));
  expect(screen.queryByLabelText("小组回答")).toBeNull();
  other.unmount();
  render(turn("group-a"));
  expect(screen.getByLabelText("小组回答")).toHaveValue("课间借书");
  fireEvent.click(screen.getByText("取消"));
  expect(sessionStorage.getItem("group-a")).toBeNull();
});

it("renders the partial direction card in the output panel after direct closure and after reopening", async () => {
  const flow = session(1, true);
  const draw = () => render(<AidtCardLayout stage={1} title="本步产物" artifact={null}>{flow.draw(0)}</AidtCardLayout>);
  const view = draw();
  fireEvent.click(await screen.findByRole("button", { name: "结束本轮" }));
  fireEvent.click(await screen.findByRole("button", { name: "直接结束" }));
  fireEvent.click(await screen.findByTestId("aidt-guide-confirm"));
  expect(await screen.findByTestId("aidt-card-artifacts")).toHaveTextContent("待补充");
  view.unmount();
  draw();
  expect(await screen.findByTestId("aidt-card-artifacts")).toHaveTextContent("问题方向卡");
});

it("restores a recent guide while checking the server and replaces it with the newer round", async () => {
  const flow = session(1);
  const cache: GuideSnapshots = new Map();
  const draw = () => render(<GuideSnapshotContext.Provider value={cache}>{flow.draw(0)}</GuideSnapshotContext.Provider>);
  const first = draw();
  await screen.findByRole("button", { name: "结束本轮" });
  first.unmount();
  let finish!: (value: AidtGuideState) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  draw();
  expect(screen.getByRole("button", { name: "结束本轮" })).toBeDisabled();
  await act(async () => finish({ ...flow.initialState, revision: 3, round: { phase: "closed", mode: "direct", missing: [], blockers: [], suggestions: [] } }));
  expect(await screen.findByText("本轮已结束")).toBeVisible();
});
