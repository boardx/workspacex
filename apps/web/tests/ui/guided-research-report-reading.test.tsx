import * as React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GuidedResearchLive } from "@/components/research-studio/guided-research-live";
import { executeResearchRuntime, getResearchRuntime, type GuidedResearchRuntime } from "@/lib/guided-research-api";
import { runtimeFixture } from "../guided-runtime-fixture";

vi.mock("@/lib/guided-research-api", () => ({ getResearchRuntime: vi.fn(), executeResearchRuntime: vi.fn() }));
beforeEach(() => vi.resetAllMocks());

it.each(["final", "draft"])("reads a saved %s as a report without generation diagnostics", async (kind) => {
  const base = runtimeFixture("report");
  const state: GuidedResearchRuntime = { ...base, report: kind === "final" ? base.report : null,
    reportDraft: kind === "draft" ? base.report : null, completed: kind === "final", reportPartial: true, errorCode: kind === "draft" ? "RESEARCH_REPORT_QUALITY_INSUFFICIENT" : null,
    reportQualityWarnings: [{ sectionId: "o1", issues: ["Critical Evidence Mismatch: internal-only"] }],
    reportEvidenceWarnings: [{ batchIndex: 0, sourceIds: ["source1"], questionIds: ["q1"], reason: "invalid_model_evidence" }],
    reportPrevious: { title: "历史报告", createdAt: "2026-01-01T00:00:00Z", text: "", chapters: [], aliases: [], sources: base.sources, outline: base.outline, report: { ...base.report!, title: "历史报告" } },
    reportTimeline: [{ id: "validation", stage: "validation", status: "warning", attempts: 1 }],
  };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  await screen.findByRole("heading", { name: base.report!.title });
  const picker = screen.getByRole("combobox", { name: "研究视图" });
  fireEvent.change(picker, { target: { value: "history" } });
  expect(screen.getByTestId("research-report-history")).toHaveTextContent("历史报告");
  expect(screen.getByTestId("research-report-history").querySelectorAll('[id^="previous-"]').length).toBeGreaterThan(0);
  fireEvent.change(picker, { target: { value: "output" } });
  expect(screen.getByTestId(kind === "final" ? "research-report-document" : "research-report-preview-text").querySelectorAll('[data-testid="research-report-chapter"]')).toHaveLength(base.report!.sections.length);
  if (kind === "final") expect(screen.queryByTestId("research-execution-timeline")).not.toBeInTheDocument();
  else expect(screen.getByTestId("research-execution-timeline")).not.toHaveTextContent("Critical Evidence Mismatch");
  expect(screen.queryByTestId("research-report-evidence-warning")).not.toBeInTheDocument();
  expect(screen.queryByTestId("research-report-evidence-gap")).not.toBeInTheDocument();
  expect(screen.queryByText(/Critical Evidence Mismatch/)).not.toBeInTheDocument();
  expect(screen.queryByText(/完整草稿已生成并保存/)).not.toBeInTheDocument();
  if (kind === "draft") expect(screen.queryByRole("button", { name: "完成研究" })).not.toBeInTheDocument();
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});


it("opens the report assistant without losing entered text when collapsed", async () => {
  const state = runtimeFixture("report");
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  await screen.findByTestId("research-report-more-actions");
  expect(screen.queryByRole("button", { name: "让 AI 修改报告" })).not.toBeInTheDocument();
  fireEvent.pointerDown(screen.getByRole("button", { name: "更多操作" }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole("menuitem", { name: "让 AI 修改报告" }));
  const input = screen.getByRole("textbox", { name: "研究对话" });
  await waitFor(() => expect(input).toHaveFocus());
  fireEvent.change(input, { target: { value: "请补充结论" } });
  fireEvent.pointerDown(screen.getByRole("button", { name: "更多操作" }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole("menuitem", { name: "收起助手" }));
  expect(screen.queryByRole("textbox",{name:"研究对话"})).not.toBeInTheDocument();
  fireEvent.pointerDown(screen.getByRole("button", { name: "更多操作" }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole("menuitem", { name: "让 AI 修改报告" }));
  expect(screen.getByRole("textbox", { name: "研究对话" })).toHaveValue("请补充结论");
  await waitFor(() => expect(screen.getByRole("textbox", { name: "研究对话" })).toHaveFocus());
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

it("keeps a completed document free of duplicate controls and offers editing and previous steps in its header", async () => {
  const state = { ...runtimeFixture("report"), completed: true };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  await screen.findByTestId("research-report-document");
  expect(screen.queryByTitle("研究步骤")).not.toBeInTheDocument();
  expect(screen.queryByTestId("guided-research-report-contents")).not.toBeInTheDocument();
  expect(screen.queryByText("编辑报告 Markdown")).not.toBeInTheDocument();
  expect(screen.queryByText("调整报告章节")).not.toBeInTheDocument();
  const more = screen.getByRole("button", { name: "更多操作" });
  expect(more.closest("#research-activity > header")).not.toBeNull();
  fireEvent.pointerDown(more, { button: 0, ctrlKey: false });
  await screen.findByRole("menu");
  for (const name of ["在线查看", "让 AI 修改报告", "编辑报告 Markdown", "调整报告章节", "重新生成报告"]) {
    expect(screen.getByRole("menuitem", { name })).not.toHaveAttribute("aria-disabled", "true");
  }
  expect(screen.getByRole("menuitem", { name: "确认研究内容" })).toHaveAttribute("href", "/research/grs-live/import");
  expect(screen.getByRole("menuitem", { name: "研究计划" })).toHaveAttribute("href", "/research/grs-live/plan");
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

it("keeps internal quality diagnostics out of the report and its exports", async () => {
  const state = { ...runtimeFixture("report"), completed: true,
    publicationReadiness: { status: "limited" as const, blockers: ["核心问题覆盖不足"], warnings: [], evaluatedAt: "2026-10-08T00:00:00Z" },
    qualityScore: { citationCoverage: 67.5, authority: 90.3, recency: 100, crossValidation: 57.5, openGapCount: 1, overall: 80, explanations: [] } };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  await screen.findByTestId("research-report-document");
  expect(screen.queryByText("核心问题覆盖不足")).not.toBeInTheDocument();
  expect(screen.queryByText("发布质量门")).not.toBeInTheDocument();
  expect(screen.queryByText(/带限制完成/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "下载 Word" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "导出 PDF" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "更多操作" })).toBeEnabled();
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

it("preserves report primary actions instead of hiding them with the completion label", async () => {
  const state = { ...runtimeFixture("report"), completed: false };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  await screen.findByTestId("research-report-actions");
  const action = screen.getByRole("button", { name: "完成研究" });
  expect(action.closest(".hidden")).toBeNull();
  expect(action).toBeEnabled();
});

 it("keeps the previous formal report readable while regeneration has no current content", async () => {
  const base = runtimeFixture("report");
  const state = { ...base, busy: true, completed: false, report: null, reportDraft: null, leaseUntil: "2099-01-01T00:00:00Z",
    reportPrevious: { title: "上一版正式报告", createdAt: "2026-01-01T00:00:00Z", text: "", chapters: [], aliases: [], sources: base.sources, outline: base.outline, report: { ...base.report!, title: "上一版正式报告" } } };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  fireEvent.change(await screen.findByRole("combobox", { name: "研究视图" }), { target: { value: "history" } });
  const history = await screen.findByTestId("research-report-history");
  expect(history).toBeVisible();
  expect(history).toHaveTextContent("上一版正式报告");
  expect(history.querySelectorAll('[data-testid="research-report-chapter"]')).toHaveLength(base.report!.sections.length);
  expect(screen.queryByTestId("research-report-document")).not.toBeInTheDocument();
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

it("keeps the finished report readable during a failed follow-up without offering to resume it", async () => {
  const state = { ...runtimeFixture("report"), completed: true, busy: false, errorCode: null };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  let respond!: (next: GuidedResearchRuntime) => void;
  vi.mocked(executeResearchRuntime).mockImplementationOnce(async (input, callback) => {
    callback?.({ type: "snapshot", state: { ...state, version: state.version + 1, busy: true,
      messages: [{ id: "m1", role: "user", node: "report", text: input.message!, createdAt: "2026-09-05" }] } });
    return new Promise<GuidedResearchRuntime>(resolve => { respond = resolve; });
  });
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  const heading = await screen.findByRole("heading", { name: state.report!.title });
  const input = screen.getByTestId("research-skill-input");
  const text = "你能做什么";
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(input).toHaveValue("");
  expect(heading).toBeVisible();
  expect(screen.getByText(text)).toBeVisible();
  expect(screen.getByText("正在回复…")).toBeVisible();
  respond({ ...state, version: state.version + 1, errorCode: "RESEARCH_WORKFLOW_UNAVAILABLE",
    messages: [{ id: "m1", role: "user", node: "report", text, createdAt: "2026-09-05" }] });
  await screen.findByRole("alert");
  expect(screen.getByText(text)).toBeVisible();
  expect(input).toHaveValue("");
  expect(heading).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "重新编辑这条消息" }));
  expect(input).toHaveValue(text);
  expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("继续生成")).toBeNull();
});

it("returns to the start of a long report and restores keyboard focus on close", async () => {
  const state = { ...runtimeFixture("report"), completed: true };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  await screen.findByRole("combobox", { name: "研究视图" });
  const paper = document.getElementById("research-activity")!;
  fireEvent.scroll(paper, { target: { scrollTop: 1200 } });
  fireEvent.click(screen.getByRole("button", { name: "返回顶部" }));
  expect(paper.scrollTop).toBe(0);
  expect(paper).toHaveFocus();
  fireEvent.keyDown(paper, { key: "Escape" });
  expect(paper).not.toBeVisible();
  expect(document.activeElement).toHaveAttribute("aria-controls", "research-activity");
});

it("shows one bubble throughout a failed retry and restores the edit action", async () => {
  const text = "你能做什么";
  const state: GuidedResearchRuntime = { ...runtimeFixture("report"), completed: true,
    errorCode: "RESEARCH_WORKFLOW_UNAVAILABLE",
    messages: [{ id: "m1", role: "user", node: "report", text, createdAt: "now" }] };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  let respond!: (next: GuidedResearchRuntime) => void;
  vi.mocked(executeResearchRuntime).mockImplementationOnce(async () =>
    new Promise<GuidedResearchRuntime>(resolve => { respond = resolve; }));
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "重新编辑这条消息" }));
  const input = screen.getByTestId("research-skill-input");
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
  expect(screen.getByText("正在回复…")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getAllByText(text)).toHaveLength(1);
  respond({ ...state, version: state.version + 1 });
  expect(await screen.findByRole("button", { name: "重新编辑这条消息" })).toBeVisible();
  expect(input).toHaveValue("");
  expect(screen.getAllByText(text)).toHaveLength(1);
});

it.each([true, false])("reconciles an interrupted POST only when recovery confirms delivery (%s)", async delivered => {
  const text = "请解释结论";
  const state: GuidedResearchRuntime = { ...runtimeFixture("report"), completed: true };
  vi.mocked(getResearchRuntime).mockResolvedValueOnce(state).mockResolvedValue(delivered
    ? { ...state, version: state.version + 1, messages: [
        { id: "m1", role: "user", node: "report", text, createdAt: "now" },
        { id: "m2", role: "assistant", node: "report", text: "已经送达", createdAt: "now" },
      ] }
    : state);
  vi.mocked(executeResearchRuntime).mockRejectedValueOnce(new Error("disconnected"));
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  const input = await screen.findByTestId("research-skill-input");
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(getResearchRuntime).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(input).toBeEnabled());
  if (delivered) {
    expect(await screen.findByText("已经送达")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  }
  expect(input).toHaveValue(delivered ? "" : text);
  expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
});

it("keeps the retry draft when another question advanced the shared report during a disconnect", async () => {
  const text = "你能做什么";
  const state: GuidedResearchRuntime = { ...runtimeFixture("report"), completed: true,
    errorCode: "RESEARCH_WORKFLOW_UNAVAILABLE",
    messages: [{ id: "m1", role: "user", node: "report", text, createdAt: "now" }] };
  vi.mocked(getResearchRuntime).mockResolvedValueOnce(state).mockResolvedValue({
    ...state, version: state.version + 1, errorCode: null, messages: [
      ...state.messages,
      { id: "m2", role: "user", node: "report", text: "其他问题", createdAt: "now" },
      { id: "m3", role: "assistant", node: "report", text: "其他回答", createdAt: "now" },
    ] });
  vi.mocked(executeResearchRuntime).mockRejectedValueOnce(new Error("disconnected"));
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "重新编辑这条消息" }));
  const input = screen.getByTestId("research-skill-input");
  fireEvent.keyDown(input, { key: "Enter" });
  expect(await screen.findByText("其他回答")).toBeVisible();
  expect(input).toHaveValue(text);
});
