import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { GuidedResearchLive } from "@/components/research-studio/guided-research-live";
import { executeResearchRuntime, getResearchRuntime, type GuidedResearchRuntime } from "@/lib/guided-research-api";
import { runtimeFixture } from "../guided-runtime-fixture";

vi.mock("@/lib/guided-research-api", async original => ({
  ...await original<typeof import("@/lib/guided-research-api")>(),
  getResearchRuntime: vi.fn(),
  getResearchRuntimeProgress: vi.fn(),
  executeResearchRuntime: vi.fn(),
}));

it("keeps a completed report's Markdown draft editable when a delayed save returns the old report and an error", async () => {
  const state = { ...runtimeFixture("report", "report-save-error"), completed: true };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  let finish!: (response: GuidedResearchRuntime) => void;
  vi.mocked(executeResearchRuntime).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  fireEvent.click(await screen.findByText("编辑报告 Markdown"));
  const workspace = within(await screen.findByTestId("guided-research-markdown-workspace"));
  fireEvent.click(workspace.getByRole("button", { name: "编辑 Markdown" }));
  const editor = screen.getByTestId<HTMLTextAreaElement>("guided-research-markdown-editor");
  const summary = "尚未同步的储能政策摘要";
  const draft = editor.value.replace(state.report!.summary, summary);
  fireEvent.change(editor, { target: { value: draft } });
  fireEvent.keyDown(editor, { key: "s", ctrlKey: true });
  expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
  expect(vi.mocked(executeResearchRuntime).mock.calls[0]![0]).toMatchObject({
    action: "save", node: "report", draft: { node: "report", value: { summary } },
  });
  expect(editor).toBeInTheDocument();
  expect(editor).toBeDisabled();
  await act(async () => finish({ ...state, version: state.version + 1, errorCode: "RESEARCH_SAVE_FAILED" }));
  expect(editor).toBeInTheDocument();
  expect(editor).toBeEnabled();
  expect(editor).toHaveValue(draft);
  expect(editor).toHaveAccessibleDescription("报告修改未保存，请重试。");
  expect(screen.queryByText(/已保存当前进度/)).not.toBeInTheDocument();
  expect(workspace.getByRole("button", { name: "保存 Markdown" })).toBeEnabled();
  expect(screen.getByTestId("guided-research-markdown-dirty")).toBeVisible();
});
