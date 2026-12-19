import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  const openMarkdown = async () => {
    fireEvent.pointerDown(await screen.findByRole("button", { name: "更多操作" }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: "编辑报告 Markdown" }));
    return screen.findByTestId<HTMLTextAreaElement>("guided-research-markdown-editor");
  };
  const editor = await openMarkdown();
  const workspace = within(await screen.findByTestId("guided-research-markdown-workspace"));
  expect(editor).toBeVisible();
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
  fireEvent.click(screen.getByRole("button", { name: "返回正文" }));
  expect(editor).not.toBeVisible();
  expect(screen.getByTestId("research-report-document")).toBeVisible();
  expect(await openMarkdown()).toHaveValue(draft);
  expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
});

it("keeps an unsaved chapter and restores the toolbar after canceling navigation from More", async () => {
  const state = { ...runtimeFixture("report", "report-dirty-nav"), completed: true };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  const more = await screen.findByRole("button", { name: "更多操作" });
  fireEvent.pointerDown(more, { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole("menuitem", { name: "调整报告章节" }));
  const title = await screen.findByRole("textbox", { name: "章节标题" });
  fireEvent.change(title, { target: { value: "电网安全" } });
  fireEvent.click(screen.getByRole("button", { name: "返回正文" }));
  const trigger = screen.getByRole("button", { name: "更多操作" });
  expect(trigger).toHaveAccessibleDescription("尚未保存");
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  expect(await screen.findByRole("menuitem", { name: "重新生成报告" })).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(screen.getByRole("menuitem", { name: "研究计划" }));
  const dialog = await screen.findByRole("dialog", { name: "研究内容尚未保存" });
  fireEvent.click(within(dialog).getByRole("button", { name: "继续编辑" }));
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  expect(title).toHaveValue("电网安全");
  expect(screen.getByTestId("research-report-document")).toBeVisible();
});
