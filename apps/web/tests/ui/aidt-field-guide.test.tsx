import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AIDT_GUIDE_FIELDS, type AidtGuideStage, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { AidtFieldGuide } from "@/features/aidt/components/aidt-field-guide";
import { requestAidtGuide, type AidtGuideScope } from "@/features/aidt/lib/live-aidt-guide";

vi.mock("@/features/aidt/lib/live-aidt-guide", () => ({ requestAidtGuide: vi.fn() }));
const request = vi.mocked(requestAidtGuide);
const scope: AidtGuideScope = { projectId: "classroom", entityId: "research-card", stageId: 1, sessionToken: "session" };
const makeState = (stageId: AidtGuideStage): AidtGuideState => ({
  stageId, revision: 0, phase: "collecting", confirmed: {}, currentField: AIDT_GUIDE_FIELDS[stageId][0],
  proposal: null, artifactRevision: 3, waitingFor: null,
});
it("sends the student's next answer while refreshing a newer stage revision", async () => {
  const state = makeState(6);
  request.mockReset();
  request.mockResolvedValueOnce(state)
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce({ ...state, exchanges: [{ student: "继续测试", assistant: "你想观察什么？" }] });
  const props = { ...scope, stageId: 6 as const, readOnly: false, onArtifactChanged: vi.fn() };
  const ui = render(<AidtFieldGuide {...props} artifactRevision={1} />);
  const input = await screen.findByRole("textbox");
  ui.rerender(<AidtFieldGuide {...props} artifactRevision={2} />);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  fireEvent.change(input, { target: { value: "继续测试" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(await screen.findByText("你想观察什么？")).toBeVisible();
  expect(request.mock.calls[1]?.[1]?.aborted).toBe(true);
  expect(request.mock.calls[2]?.[2]).toMatchObject({ action: "message", value: "继续测试", expectedRevision: state.revision });
});
it.each([1, 2, 3, 4, 5, 6, 7] as const)("restores a discussion and requires explicit generation in stage %i", async stageId => {
  request.mockReset();
  let stored = makeState(stageId);
  const prompt = stored.currentField!.prompt;
  const answer = "小组写下的现场记录";
  request.mockImplementation(async (_, _signal, command) => {
    if (command?.action === "message") stored = { ...stored, phase: "ready", revision: 1, currentField: null,
      confirmed: { [stored.currentField!.id]: command.value }, exchanges: [{ student: command.value, assistant: "请核对整理好的内容。" }] };
    return stored;
  });
  const generate = vi.fn().mockResolvedValue(undefined);
  const draw = () => render(<AidtFieldGuide {...scope} stageId={stageId} readOnly={false} onArtifactChanged={vi.fn()} onGenerate={generate} />);
  const ui = draw();
  expect(await screen.findByText(prompt)).toBeVisible();
  expect(screen.queryByTestId("aidt-guide-confirm")).toBeNull();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: answer } });
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
  expect(await screen.findByText("请核对整理好的内容。")).toBeVisible();
  expect(request.mock.calls.at(-1)?.[2]).toMatchObject({ action: "message", value: answer, expectedRevision: 0 });
  expect(generate).not.toHaveBeenCalled();
  ui.unmount();
  draw();
  expect(await screen.findByLabelText("你的消息")).toHaveTextContent(answer);
  expect(generate).not.toHaveBeenCalled();
  if (stageId === 2) {
    expect(screen.queryByTestId("aidt-guide-confirm")).toBeNull();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "确认生成发现卡" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
  } else fireEvent.click(screen.getByTestId("aidt-guide-confirm"));
  await waitFor(() => expect(generate).toHaveBeenCalledWith(stored, expect.any(AbortSignal)));
});

it("preserves a failed message, retries with its operation ID, and clears drafts when switching cards", async () => {
  request.mockReset();
  const stored = makeState(1);
  const failed = vi.fn();
  request.mockImplementation(async (_, _signal, command) => {
    if (command) { failed(command); throw new Error("network"); }
    return stored;
  });
  const props = { ...scope, readOnly: false, onArtifactChanged: vi.fn() };
  const ui = render(<AidtFieldGuide {...props} />);
  const input = await screen.findByRole("textbox");
  fireEvent.change(input, { target: { value: "我的修改" } });
  fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
  await screen.findByRole("alert");
  expect(input).toHaveValue("我的修改");
  fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
  await waitFor(() => expect(failed).toHaveBeenCalledTimes(2));
  expect(failed.mock.calls[0]).toEqual(failed.mock.calls[1]);
  ui.rerender(<AidtFieldGuide {...props} entityId="other" />);
  expect(await screen.findByRole("textbox")).toHaveValue("");
  ui.rerender(<AidtFieldGuide {...props} entityId="other" readOnly />);
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("restores legacy proposal and confirmed material without inventing a transcript", async () => {
  const base = makeState(1);
  request.mockReset().mockResolvedValue({ ...base, phase: "reviewing", revision: 3,
    confirmed: { scene: "图书馆" }, proposal: { fieldId: "people", value: "新生" } });
  render(<AidtFieldGuide {...scope} readOnly={false} onArtifactChanged={vi.fn()} />);
  expect(await screen.findByText(/留下了「新生」/)).toBeVisible();
  expect(screen.getByText("图书馆")).toBeInTheDocument();
  expect(screen.queryByLabelText("你的消息")).toBeNull();
  expect(screen.queryByTestId("aidt-guide-confirm")).toBeNull();
});

it("continues with the server's next question when the assistant only acknowledged an answer", async () => {
  const stored = { ...makeState(1), exchanges: [{ student: "大学新生", assistant: "记下了，你们想了解大学新生。" }], currentField: AIDT_GUIDE_FIELDS[1][1] };
  request.mockReset().mockResolvedValue(stored);
  render(<AidtFieldGuide {...scope} readOnly={false} onArtifactChanged={vi.fn()} />);
  expect(await screen.findByText(stored.currentField.prompt)).toBeVisible();
});

it("reopens an existing formal artifact without restarting the first question", async () => {
  const base = makeState(2);
  request.mockReset().mockResolvedValue(base);
  render(<AidtFieldGuide {...scope} stageId={2} artifactConfirmed readOnly={false} onArtifactChanged={vi.fn()} />);
  expect(await screen.findByText("已生成发现卡")).toBeVisible();
  expect(screen.queryByText(base.currentField!.prompt)).toBeNull();
  expect(screen.queryByTestId("aidt-guide-confirm")).toBeNull();
  expect(screen.getByRole("textbox")).toBeVisible();
});

it("refreshes the safe guide after an evidence readonly rejection and keeps the composer available", async () => {
  const { ApiError } = await import("@/lib/api-client");
  const base = makeState(2);
  const redacted = { ...base, currentField: null, waitingFor: "请先关联可访问的原始记录，定位并核对摘录。" };
  request.mockReset().mockResolvedValueOnce(base)
    .mockRejectedValueOnce(new ApiError(403, "AIDT_STAGE_READONLY", {}))
    .mockResolvedValueOnce(redacted);
  render(<AidtFieldGuide {...scope} stageId={2} readOnly={false} onArtifactChanged={vi.fn()} />);
  const input = await screen.findByRole("textbox");
  fireEvent.change(input, { target: { value: "我现在要做什么" } });
  fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
  expect(await screen.findByText(redacted.waitingFor)).toBeVisible();
  expect(screen.getByRole("textbox")).toHaveValue("我现在要做什么");
  expect(screen.getByRole("alert")).toHaveTextContent("校对状态");
  expect(screen.getByRole("alert")).not.toHaveTextContent("账号没有");
  expect(request).toHaveBeenCalledTimes(3);
});

it("routes every outline review reply past material collection", async () => {
  const module = await import("@/features/aidt/components/use-aidt-interview-material-chat");
  const material = vi.fn().mockResolvedValue(true);
  const hook = vi.spyOn(module, "useAidtInterviewMaterialChat").mockReturnValue({
    handleMessage: material, transcript: null, composerTools: null, busy: false, prompt: null, observation: false,
  });
  try {
    const currentField = AIDT_GUIDE_FIELDS[2].find(field => field.id === "interviewQuestions")!;
    const state = { ...makeState(2), currentField, proposal: { fieldId: currentField.id, value: "1、最近遇到过什么？" } };
    request.mockReset().mockResolvedValue(state);
    render(<AidtFieldGuide {...scope} stageId={2} readOnly={false} onArtifactChanged={vi.fn()}
      interviewMaterials={{ projectId: scope.projectId, entityId: scope.entityId!, sessionToken: scope.sessionToken,
        readOnly: false, draft: { fields: {}, ideas: [], selectedIdeaId: "" }, saveDraft: vi.fn() }} />);
    const input = await screen.findByRole("textbox");
    fireEvent.change(input, { target: { value: "确认提纲" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(request.mock.calls[1]?.[2]).toMatchObject({ action: "message", value: "确认提纲" });
    expect(material).not.toHaveBeenCalled();
  } finally { hook.mockRestore(); }
});
