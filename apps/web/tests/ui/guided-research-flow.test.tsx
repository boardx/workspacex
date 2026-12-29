import { forgetResearchMemory, getResearchMemoryScope } from "@/lib/guided-research-memory";
import ResearchPage from "@/app/research/page";
import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GuidedResearchFlow } from "@/components/research-studio/guided-research-flow";
import { getResearchRuntime, executeResearchRuntime, listGuidedResearchSessions } from "@/lib/guided-research-api";
import { runtimeFixture } from "../guided-runtime-fixture";
vi.mock("@/lib/guided-research-api", async (original) => ({
  ...await original<typeof import("@/lib/guided-research-api")>(),
  getResearchRuntime: vi.fn(), executeResearchRuntime: vi.fn(), listGuidedResearchSessions: vi.fn(),
}));
beforeEach(() => { vi.resetAllMocks(); localStorage.clear(); vi.mocked(listGuidedResearchSessions).mockResolvedValue({ items: [] }); });
// Replaces the retired browser-demo journey: session URLs now use server runtime commands.
describe("guided research session routing and lifecycle", () => {
  it("shows the research plan without the removed scope cards", async () => {
    const runtime = runtimeFixture("outline");
    vi.mocked(getResearchRuntime).mockResolvedValue({ ...runtime, intent: undefined });
    render(<GuidedResearchFlow step="outline" sessionId="grs-live" />);
    await screen.findByTestId("guided-research-plan-panel");
    expect(screen.queryByRole("heading", { name: "确认研究边界" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认计划，开始研究" })).toBeEnabled();
    expect(screen.getByRole("list", { name: "研究计划" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "编辑成功标准" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("research-flow-progress")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "上一步" }));
    expect(await screen.findByRole("textbox", { name: "研究需求" })).toBeVisible();
    expect(executeResearchRuntime).not.toHaveBeenCalled();
  });
  it("preserves an unsent assistant message when leaving is cancelled", async () => {
    vi.mocked(getResearchRuntime).mockResolvedValue(runtimeFixture("report"));
    render(<GuidedResearchFlow step="report" sessionId="grs-live" />);
    await screen.findByTestId("guided-research-report-workspace");
    fireEvent.click(screen.getByRole("button", { name: "AI 助手" }));
    fireEvent.change(screen.getByRole("textbox", { name: "研究对话" }), { target: { value: "尚未发送的研究问题" } });
    fireEvent.click(screen.getByRole("button", { name: "返回研究列表" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "继续编辑" }));
    expect(screen.getByRole("textbox", { name: "研究对话" })).toHaveValue("尚未发送的研究问题");
  });
  it("guards browser history navigation while an assistant message is unsent", async () => {
    vi.mocked(getResearchRuntime).mockResolvedValue(runtimeFixture("report"));
    window.history.replaceState({ reader: "outline" }, "", "/research/grs-live/report?view=reader#summary");
    render(<GuidedResearchFlow step="report" sessionId="grs-live" />);
    await screen.findByTestId("guided-research-report-workspace");
    fireEvent.click(screen.getByRole("button", { name: "AI 助手" }));
    fireEvent.change(screen.getByRole("textbox", { name: "研究对话" }), { target: { value: "尚未发送的研究问题" } });
    window.history.replaceState({}, "", "/research/grs-live/plan");
    fireEvent.popState(window);
    expect(screen.getByRole("dialog", { name: "研究内容尚未保存" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/research/grs-live/report");
    fireEvent.click(screen.getByRole("button", { name: "继续编辑" }));
    expect(window.location.search + window.location.hash).toBe("?view=reader#summary");
    expect(window.history.state).toEqual({ reader: "outline" });
    expect(screen.getByRole("textbox", { name: "研究对话" })).toHaveValue("尚未发送的研究问题");
    expect(screen.getByTestId("guided-research-report-workspace")).toBeInTheDocument();
    window.history.replaceState({}, "", "/research/grs-live/plan");
    fireEvent.popState(window);
    fireEvent.click(screen.getByRole("button", { name: "放弃修改并离开" }));
    await screen.findByTestId("guided-research-plan-panel");
    expect(window.location.pathname).toBe("/research/grs-live/plan");
    fireEvent.click(screen.getByRole("button", { name: "返回报告" }));
    await screen.findByTestId("guided-research-report-workspace");
    expect(window.location.pathname).toBe("/research/grs-live/report");
    expect(executeResearchRuntime).not.toHaveBeenCalled();
  });
  it("discards the previous draft when replaying a native history entry", async () => {
    const route = (key: string) => window.history.replaceState({ key }, "", "/research/grs-live/" + key);
    const navigation = {
      currentEntry: { key: "report" },
      traverseTo(key: string) {
        return { finished: Promise.resolve().then(() => {
          navigation.currentEntry = { key }; route(key); fireEvent.popState(window);
        }) };
      },
    };
    vi.stubGlobal("navigation", navigation);
    try {
      vi.mocked(getResearchRuntime).mockResolvedValue(runtimeFixture("report"));
      route("report");
      render(<GuidedResearchFlow step="report" sessionId="grs-live" />);
      await screen.findByTestId("guided-research-report-workspace");
      fireEvent.click(screen.getByRole("button", { name: "AI 助手" }));
      fireEvent.change(screen.getByRole("textbox", { name: "研究对话" }), { target: { value: "discard me" } });
      navigation.currentEntry = { key: "plan" }; route("plan"); fireEvent.popState(window);
      fireEvent.click(await screen.findByRole("button", { name: "放弃修改并离开" }));
      await screen.findByTestId("guided-research-plan-panel");
      expect(window.history.state).toEqual({ key: "plan" });
      expect(screen.getByRole("textbox", { name: "研究对话" })).toHaveValue("");
    } finally { vi.unstubAllGlobals(); }
  });
  it("opens the report rather than retaining chapters after returning to the list", async () => {
    const runtime = runtimeFixture("report");
    vi.mocked(getResearchRuntime).mockResolvedValue(runtime);
    vi.mocked(listGuidedResearchSessions).mockResolvedValue({ items: [{
      sessionId: "grs-live", title: "储能研究", tags: [], brief: runtime.brief,
      briefVersion: 1, briefConfirmedAt: null,
      directions: { candidateVersion: null, confirmedVersion: null, versions: [] },
      outline: { candidateVersion: null, confirmedVersion: null, versions: [] },
      stage: "report", resumeStage: "report", status: "completed", progress: 100,
      sourceCount: 1, reportId: null, createdAt: "2026-09-27", updatedAt: "2026-09-27",
    }] });
    render(<GuidedResearchFlow step="report" sessionId="grs-live" visualStage="chapters" />);
    await screen.findByTestId("research-chapters-workspace");
    fireEvent.click(screen.getByRole("button", { name: "返回研究列表" }));
    fireEvent.click(await screen.findByTestId("research-view-grs-live"));
    await screen.findByTestId("guided-research-report-workspace");
    expect(screen.queryByTestId("research-chapters-workspace")).not.toBeInTheDocument();
    expect(window.location.pathname).toBe("/research/grs-live/report");
  });
  it.each(["directions", "outline", "search", "report"] as const)("keeps sessionless %s requests on the home screen", async (step) => {
    render(<GuidedResearchFlow step={step} />);
    expect(screen.getByTestId("research-flow-home")).toBeInTheDocument();
    expect(getResearchRuntime).not.toHaveBeenCalled();
  });
  it("waits for recovery before exposing future nodes, then clamps to the server maximum", async () => {
    let resolve!: (value: ReturnType<typeof runtimeFixture>) => void;
    vi.mocked(getResearchRuntime).mockReturnValue(new Promise((done) => { resolve = done; }));
    render(<GuidedResearchFlow step="report" sessionId="grs-live" />);
    expect(screen.getByRole("status")).toHaveTextContent("正在恢复");
    expect(screen.queryByTestId("research-report")).not.toBeInTheDocument();
    resolve(runtimeFixture("directions"));
    expect(await screen.findByTestId("research-plan-recovery")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("政策方向")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "生成研究计划" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "返回报告" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("research-report")).not.toBeInTheDocument();
  });
  it("hides a previous session immediately when the replacement is loading or unavailable", async () => {
    vi.mocked(getResearchRuntime).mockResolvedValueOnce(runtimeFixture("brief"));
    const view = render(<GuidedResearchFlow step="brief" sessionId="grs-live" />);
    await screen.findByDisplayValue("储能研究");
    vi.mocked(getResearchRuntime).mockRejectedValueOnce(new Error("not found"));
    view.rerender(<GuidedResearchFlow step="brief" sessionId="unavailable" />);
    expect(screen.queryByDisplayValue("储能研究")).not.toBeInTheDocument();
    expect(await screen.findByText("暂时无法连接研究服务，请检查网络后重试。")).toBeInTheDocument();
  });
  it("supports historical nodes and switches in place without document navigation", async () => {
    vi.mocked(getResearchRuntime).mockResolvedValue(runtimeFixture("report"));
    const navigate = vi.fn();
    render(<GuidedResearchFlow step="brief" sessionId="grs-live" onStepChange={navigate} />);
    await screen.findByDisplayValue("储能研究");
    expect(screen.queryByText(/后续研究结果失效/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /确认研究内容/ }));
    expect(screen.getByRole("textbox", { name: "研究需求" })).toBeInTheDocument();
    expect(screen.queryByDisplayValue("政策方向")).not.toBeInTheDocument();
    expect(window.location.pathname).toBe("/research/grs-live/import");
    expect(navigate).not.toHaveBeenCalled();
  });
  it("confirms human edits with the correct version and retracts downstream progress", async () => {
    vi.mocked(getResearchRuntime).mockResolvedValue(runtimeFixture("report"));
    vi.mocked(executeResearchRuntime).mockResolvedValue({ ...runtimeFixture("brief"), version: 5, revision: 2 });
    render(<GuidedResearchFlow step="brief" sessionId="grs-live" />);
    fireEvent.change(await screen.findByRole("textbox", { name: "研究需求" }), { target: { value: "新的政策研究" } });
    fireEvent.click(screen.getByRole("button", { name: "下一步：研究计划" }));
    await waitFor(() => expect(vi.mocked(executeResearchRuntime).mock.calls.map(([input]) => input)).toContainEqual(expect.objectContaining({ sessionId: "grs-live", node: "brief", action: "prepare_plan", expectedVersion: 4, draft: { node: "brief", value: expect.objectContaining({ goal: "新的政策研究" }) } })));
    await waitFor(() => expect(screen.getByTestId("research-step-report")).toHaveAttribute("aria-disabled", "true"));
  });
  it.each(["directions", "outline"] as const)("keeps generated %s aligned to the current-step presentation", async (node) => {
    vi.mocked(getResearchRuntime).mockResolvedValue(runtimeFixture(node));
    render(<GuidedResearchFlow step={node} sessionId="grs-live" />);
    if (node === "outline") {
      fireEvent.click(await screen.findByRole("button", { name: /编辑计划 1/ }));
      const field = screen.getByRole("textbox", { name: "计划 1" });
      fireEvent.change(field, { target: { value: "人工修订" } });
      expect(field).toHaveValue("人工修订");
    } else {
      expect(await screen.findByTestId("research-plan-recovery")).toBeInTheDocument();
      expect(screen.queryByDisplayValue("政策方向")).not.toBeInTheDocument();
    }
    expect(executeResearchRuntime).not.toHaveBeenCalled();
  });
  it("retains the current node on a failed confirmation and displays the saved error", async () => {
    const state = runtimeFixture("research");
    vi.mocked(getResearchRuntime).mockResolvedValue(state);
    vi.mocked(executeResearchRuntime).mockResolvedValue({ ...state, version: 5, errorCode: "RESEARCH_TASKS_INCOMPLETE" });
    render(<GuidedResearchFlow step="search" sessionId="grs-live" />);
    fireEvent.click(await screen.findByTestId("research-report-primary-action"));
    expect(await screen.findByRole("alert")).toHaveTextContent("完成检索任务");
    expect(screen.queryByTestId("research-report")).not.toBeInTheDocument();
  });
  it("shows one primary continue action for a persisted search failure and disables duplicate retries", async () => {
    const state = runtimeFixture("research");
    state.tasks[0]!.status = "failed";
    state.errorCode = "RESEARCH_SEARCH_UNAVAILABLE";
    let resolveRetry!: (value: ReturnType<typeof runtimeFixture>) => void;
    vi.mocked(getResearchRuntime).mockResolvedValue(state);
    vi.mocked(executeResearchRuntime).mockReturnValue(new Promise((resolve) => { resolveRetry = resolve; }));
    render(<GuidedResearchFlow step="search" sessionId="grs-live" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("检索服务暂时不可用");
    expect(screen.getByTestId("research-source-description-source1")).toHaveAttribute("href", "https://example.org/policy");
    const retry = screen.getByRole("button", { name: "继续生成" });
    expect(retry).toBeEnabled();
    fireEvent.click(retry);
    await waitFor(() => expect(vi.mocked(executeResearchRuntime).mock.calls.map(([input]) => input)).toContainEqual(expect.objectContaining({ action: "generate_report", node: "research", expectedVersion: 4 })));
    expect(screen.getByRole("button", { name: "继续生成" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "继续生成" }));
    expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
    resolveRetry({ ...runtimeFixture("research"), version: 5 });
    expect(await screen.findByTestId("research-source-description-source1")).toHaveAttribute("href", "https://example.org/policy");
    await waitFor(() => expect(screen.queryByRole("button", { name: "继续生成" })).not.toBeInTheDocument());
  });
  it("offers the same continue action when a running search lease expired", async () => {
    const state = runtimeFixture("research");
    state.tasks[0]!.status = "running";
    state.leaseUntil = "2020-01-01T00:00:00.000Z";
    vi.mocked(getResearchRuntime).mockResolvedValue(state);
    vi.mocked(executeResearchRuntime).mockResolvedValue({ ...runtimeFixture("research"), version: 5 });
    render(<GuidedResearchFlow step="search" sessionId="grs-live" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("上次执行已中断");
    fireEvent.click(screen.getByRole("button", { name: "继续生成" }));
    await waitFor(() => expect(vi.mocked(executeResearchRuntime).mock.calls.map(([input]) => input)).toContainEqual(expect.objectContaining({ action: "generate_report", node: "research", expectedVersion: 4 })));
  });
  it("renders report content and links from persisted sources, then explicitly completes", async () => {
    const state = runtimeFixture("report");
    vi.mocked(getResearchRuntime).mockResolvedValue(state);
    vi.mocked(executeResearchRuntime).mockResolvedValue({ ...state, version: 5, completed: true });
    render(<GuidedResearchFlow step="report" sessionId="grs-live" />);
    expect((await screen.findAllByText("有来源支持的结论")).length).toBeGreaterThan(0);
    for (const link of screen.getAllByRole("link", { name: "Official policy" })) expect(link).toHaveAttribute("href", "https://example.org/policy");
    fireEvent.click(screen.getByRole("button", { name: "完成研究" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "完成研究" })).toBeNull());
    expect(await screen.findByText(/^报告已完成/)).toBeVisible();
    expect(screen.getByTestId("research-report-document")).toBeVisible();
    expect(screen.getByRole("button", { name: "更多操作" })).toBeEnabled();
    expect(vi.mocked(executeResearchRuntime).mock.calls.map(([input]) => input)).toContainEqual(expect.objectContaining({ action: "complete", node: "report" }));
  });
  it("does not fabricate a report or citations when generation failed", async () => {
    const state = runtimeFixture("report"); state.report = null; state.errorCode = "RESEARCH_CONTENT_REFERENCE_INVALID";
    vi.mocked(getResearchRuntime).mockResolvedValue(state);
    render(<GuidedResearchFlow step="report" sessionId="grs-live" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("不可用的来源");
    expect(screen.queryByTestId("research-report")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "完成研究" })).not.toBeInTheDocument();
  });
  it("blocks edits and duplicate generation while a persisted operation is running", async () => {
    const state = runtimeFixture("brief"); state.busy = true; state.leaseUntil = new Date(Date.now()+60000).toISOString();
    vi.mocked(getResearchRuntime).mockResolvedValue(state);
    render(<GuidedResearchFlow step="brief" sessionId="grs-live" />);
    expect(await screen.findByTestId("research-step-loading")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "使用模型生成" })).not.toBeInTheDocument();
    expect(executeResearchRuntime).not.toHaveBeenCalled();
  });
  it("returns to the sessionless home from a persisted report", async () => {
    vi.mocked(getResearchRuntime).mockResolvedValue(runtimeFixture("report"));
    const navigate = vi.fn();
    render(<GuidedResearchFlow step="report" sessionId="grs-live" onStepChange={navigate} />);
    await screen.findByTestId("research-report");
    fireEvent.click(screen.getByRole("button", { name: "返回研究列表" }));
    expect(navigate).toHaveBeenCalledWith("home", undefined);
  });
});

// Exercise legacy URL parsing together with the real authorized-runtime renderer.
function renderLegacySession(flow?: string) {
 forgetResearchMemory("grs-live", getResearchMemoryScope());
 const page = ResearchPage({ searchParams: { session: "grs-live", ...(flow ? { flow } : {}) } });
 return render(<GuidedResearchFlow step={page.props.flow} sessionId={page.props.guidedSessionId} />);
}
it("fresh session-only legacy link restores the failed research runtime and its source gap", async () => {
 const state = runtimeFixture("research");
 state.errorCode = "RESEARCH_SOURCES_REQUIRED"; state.busy = false; state.sources = [];
 state.tasks = [{ ...state.tasks[0]!, status: "pending", attempts: 0, errorCode: null }];
 vi.mocked(getResearchRuntime).mockResolvedValue(state);
 renderLegacySession();
 expect(await screen.findByTestId("research-flow-search")).toBeInTheDocument();
 // Route restoration uses this PR's existing source policy; materials is covered by #6372.
 expect(await screen.findByRole("alert")).toHaveTextContent(/本次材料不足|请先添加至少一个真实来源/);
 expect(screen.queryByTestId("research-flow-brief")).toBeNull();
 expect(executeResearchRuntime).not.toHaveBeenCalled();
});
it.each(["brief", "outline", "report"] as const)("session-only link resumes actual %s instead of assuming a stage", async node => {
 vi.mocked(getResearchRuntime).mockResolvedValue(runtimeFixture(node));
 renderLegacySession();
 expect(await screen.findByTestId(`research-flow-${node}`)).toBeInTheDocument();
});
it("session-only link follows busy research even with queued tasks", async () => {
 const state = runtimeFixture("research"); state.busy = true; state.leaseUntil = "2099-01-01T00:00:00.000Z";
 state.tasks = [{ ...state.tasks[0]!, status: "pending", attempts: 0, errorCode: null }];
 vi.mocked(getResearchRuntime).mockResolvedValue(state);
 renderLegacySession();
 expect(await screen.findByTestId("research-step-loading")).toBeInTheDocument();
});
it.each([["brief", "brief"], ["outline", "outline"], ["report", "report"]] as const)("explicit legacy %s retains the requested browsing stage", async (flow, node) => {
 vi.mocked(getResearchRuntime).mockResolvedValue(runtimeFixture("report"));
 renderLegacySession(flow);
 expect(await screen.findByTestId(`research-flow-${node}`)).toBeInTheDocument();
});
