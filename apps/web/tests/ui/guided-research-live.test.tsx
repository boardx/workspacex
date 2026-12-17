import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@/lib/api-client";
import { GuidedResearchLive } from "@/components/research-studio/guided-research-live";
import { executeResearchRuntime, getResearchRuntime, getResearchRuntimeProgress, type GuidedResearchRuntime } from "@/lib/guided-research-api";
vi.mock("@/lib/guided-research-api", async (original) => ({ ...await original<typeof import("@/lib/guided-research-api")>(), executeResearchRuntime: vi.fn(), getResearchRuntime: vi.fn(), getResearchRuntimeProgress: vi.fn() }));
const initial: GuidedResearchRuntime = {
  sessionId: "session-live", version: 7, revision: 1, currentNode: "brief", availableNodes: ["brief"],
  brief: { topic: "Storage", goal: "Entry strategy", timeRange: "2026", region: "Europe", focus: "Grid" },
  directions: [], outline: [], tasks: [], sources: [], report: null, completed: false, busy: false, leaseUntil: null,
  errorCode: null, generatedNodes: [], messages: [], proposal: null, modelCalls: [],
};
beforeEach(() => { vi.resetAllMocks(); vi.mocked(getResearchRuntime).mockResolvedValue(structuredClone(initial)); });
afterEach(() => vi.useRealTimers());
describe("live research workspace", () => {
  it("preserves a goal-prefix name with unknown provenance instead of guessing it is automatic", async () => {
    const goal = "公开合成长需求。".repeat(100);
    vi.mocked(getResearchRuntime).mockResolvedValue({ ...initial, generatedNodes: ["brief"], brief: { ...initial.brief, goal } });
    const explicitName = goal.slice(0, 100);
    render(<GuidedResearchLive sessionId="session-live" researchName={explicitName} onBack={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: explicitName, level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Storage" })).not.toBeInTheDocument();
  });
  it("shows a readable reason for each failed search without restoring plan cards", async () => {
    const state = runtimeFixture("research");
    state.tasks = [{ ...state.tasks[0]!, status: "failed", errorCode: "RESEARCH_SEARCH_UNAVAILABLE", title: "政策资料" }];
    state.errorCode = "RESEARCH_SEARCH_PARTIAL_FAILURE";
    vi.mocked(getResearchRuntime).mockResolvedValue(state);
    render(<GuidedResearchLive sessionId="grs-live" onBack={vi.fn()} />);
    await screen.findByRole("button", { name: "继续生成" });
    expect(screen.getByTestId("research-failed-tasks")).toHaveTextContent("政策资料");
    expect(screen.getByTestId("research-failed-tasks")).toHaveTextContent("暂时不可用");
    expect(screen.queryByTestId("research-plan-details")).not.toBeInTheDocument();
  });
  it("restores server drafts and lets confirmation perform required generation", async () => {
    render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />);
    expect(await screen.findByDisplayValue("Storage")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "下一步：研究计划" })).toBeEnabled();
    expect(screen.queryByText("演示来源")).not.toBeInTheDocument();
  });
  it("includes current editor changes when confirming the brief", async () => {
    vi.mocked(executeResearchRuntime).mockResolvedValue({ ...initial, version: 8 });
    render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByRole("textbox", { name: "研究需求" }), { target: { value: "Updated scope" } });
    fireEvent.click(screen.getByRole("button", { name: "下一步：研究计划" }));
    await waitFor(() => expect(vi.mocked(executeResearchRuntime).mock.calls.map(([input]) => input)).toContainEqual(expect.objectContaining({ action: "prepare_plan", draft: { node: "brief", value: { ...initial.brief, goal: "Updated scope" } } })));
  });
  it("keeps the import page focused on the brief without secondary Markdown controls", async () => {
    render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />);
    await screen.findByRole("textbox", { name: "研究需求" });
    expect(screen.queryByText("完善研究信息与 Markdown")).not.toBeInTheDocument();
    expect(screen.queryByText("输入方式支持：")).not.toBeInTheDocument();
    expect(screen.queryByText("草稿与重新生成")).not.toBeInTheDocument();
    expect(screen.queryByText(/重新确认此步骤会使后续研究结果失效/)).not.toBeInTheDocument();
  });
  it("serializes slow polls and stops after receiving the terminal snapshot", async () => {
    const busy = { ...initial, busy: true, leaseUntil: "2099-01-01T00:00:00.000Z" };
    let finishPoll!: (value: GuidedResearchRuntime) => void;
    vi.mocked(getResearchRuntime).mockResolvedValueOnce(busy);
    vi.mocked(getResearchRuntimeProgress)
      .mockImplementationOnce(() => new Promise((resolve) => { finishPoll = (value) => resolve({ type: "patch", sessionId: value.sessionId, version: value.version, revision: value.revision, changes: value, removed: [] }); }))
      .mockResolvedValue({ type: "patch", sessionId: busy.sessionId, version: busy.version, revision: busy.revision, changes: { busy: false, brief: { ...initial.brief, topic: "Newer progress" } }, removed: [] });
    vi.useFakeTimers();
    await act(async () => { render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />); });
    expect(screen.getByTestId("research-step-loading")).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    expect(getResearchRuntime).toHaveBeenCalledTimes(1);
    expect(getResearchRuntimeProgress).toHaveBeenCalledTimes(1);
    await act(async () => { finishPoll(busy); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.getByDisplayValue("Newer progress")).toBeInTheDocument();
    expect(screen.queryByTestId("research-step-loading")).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    expect(getResearchRuntime).toHaveBeenCalledTimes(1);
    expect(getResearchRuntimeProgress).toHaveBeenCalledTimes(2);
  });
  it("keeps a newer collaborator snapshot when an older command response arrives late", async () => {
    let finish!: (value: GuidedResearchRuntime) => void;
    vi.mocked(executeResearchRuntime).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const newer = { ...initial, version: 9, brief: { ...initial.brief, topic: "Collaborator update" } };
    vi.mocked(getResearchRuntime).mockResolvedValueOnce(initial);
    vi.mocked(getResearchRuntimeProgress).mockResolvedValue({ type: "patch", sessionId: newer.sessionId, version: newer.version, revision: newer.revision, changes: newer, removed: [] });
    vi.useFakeTimers();
    await act(async () => { render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />); });
    fireEvent.click(screen.getByRole("button", { name: "下一步：研究计划" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.queryByTestId("research-step-loading")).not.toBeInTheDocument();
    expect(screen.getByDisplayValue("Collaborator update")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "下一步：研究计划" })).toBeEnabled();
    await act(async () => { finish({ ...initial, version: 8, brief: { ...initial.brief, topic: "Older command" } }); });
    expect(screen.getByDisplayValue("Collaborator update")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Older command")).not.toBeInTheDocument();
  });
  it("sends session and version bound chat and applies the persisted proposal by id", async () => {
    const proposal = { id: "proposal-1", version: 8, draft: { node: "brief" as const, value: { ...initial.brief, topic: "Revised storage" } } };
    vi.mocked(executeResearchRuntime).mockResolvedValueOnce({ ...initial, version: 8, messages: [{ id: "m1", role: "assistant", node: "brief", text: "Proposed update", createdAt: "2026-09-05" }], proposal })
      .mockResolvedValueOnce({ ...initial, version: 9, brief: proposal.draft.value, generatedNodes: ["brief"] });
    render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />);
    await screen.findByDisplayValue("Storage");
    fireEvent.click(screen.getByRole("button", { name: "AI 助手" }));
    fireEvent.change(screen.getByLabelText("研究对话"), { target: { value: "Focus on storage" } });
    fireEvent.click(screen.getByRole("button", { name: "发送研究消息" }));
    await screen.findByText("Proposed update");
    expect(vi.mocked(executeResearchRuntime).mock.calls.map(([input]) => input)).toContainEqual(expect.objectContaining({ sessionId: "session-live", expectedVersion: 7, node: "brief", action: "message", message: "Focus on storage" }));
    expect(screen.getByDisplayValue("Revised storage")).toBeInTheDocument();
    expect(screen.getByTestId("research-conversation-draft")).toHaveTextContent("尚未应用");
    fireEvent.click(screen.getByRole("button", { name: "应用建议" }));
    await screen.findByDisplayValue("Revised storage");
    expect(vi.mocked(executeResearchRuntime).mock.lastCall?.[0]).toEqual(expect.objectContaining({ action: "apply", proposalId: "proposal-1", expectedVersion: 8 }));
  });
  it("shows search URLs and retries failed tasks without source management controls", async () => {
    const research: GuidedResearchRuntime = { ...initial, currentNode: "research", availableNodes: ["brief", "directions", "outline", "research"], generatedNodes: ["brief", "directions", "outline", "research"],
      tasks: [{ id: "t1", sectionId: "s1", query: "Grid policy", status: "failed", attempts: 1, errorCode: "RESEARCH_SEARCH_UNAVAILABLE" }],
      sources: [{ id: "src1", taskId: "t1", title: "Official source", url: "https://example.org/policy", content: "A retrieved source", retrievedAt: "2026-09-05", decision: "pending" }] };
    vi.mocked(getResearchRuntime).mockResolvedValue(research);
    vi.mocked(executeResearchRuntime).mockResolvedValue({ ...research, version: 8, sources: [{ ...research.sources[0]!, decision: "excluded" }] });
    render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />);
    expect(await screen.findByTestId("research-source-description-src1")).toHaveAttribute("href", "https://example.org/policy");
    fireEvent.change(screen.getByRole("combobox", { name: "研究视图" }), { target: { value: "sources" } });
    expect(screen.getByRole("link", { name: "Official source" })).toHaveAttribute("title", "A retrieved source");
    expect(screen.queryByText("研究主题")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "研究计划" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "生成报告" })).toBeEnabled();
    expect(screen.getByRole("combobox", { name: "研究视图" })).toHaveValue("sources");
    expect(screen.queryByRole("button", { name: "删除来源 Official source" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "生成报告" }));
    await waitFor(() => expect(vi.mocked(executeResearchRuntime).mock.calls.map(([input]) => input)).toContainEqual(expect.objectContaining({ action: "generate_report", node: "research", expectedVersion: 7 })));
  });
  it("shows one concise acquisition status while research is running", async () => {
    const research: GuidedResearchRuntime = { ...initial, currentNode: "research", availableNodes: ["brief", "directions", "outline", "research"], generatedNodes: ["brief", "directions", "outline", "research"], busy: true, leaseUntil: "2099-01-01T00:00:00.000Z",
      tasks: [{ id: "t1", sectionId: "s1", query: "Grid policy", status: "running", attempts: 1, errorCode: null }] };
    vi.mocked(getResearchRuntime).mockResolvedValue(research);
    render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />);
    expect(await screen.findByTestId("research-step-loading")).toHaveTextContent("正在获取资料");
    expect(screen.queryByText(/正在处理/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("guided-research-source-evidence")).not.toBeInTheDocument();
  });
  it.each([
    { label: "terminal materials failure", errorCode: "RESEARCH_SOURCES_REQUIRED", controlStatus: "running" as const },
    { label: "paused research", errorCode: null, controlStatus: "paused" as const },
    { label: "idle pending tasks", errorCode: null, controlStatus: "running" as const },
  ])("does not announce search running for $label", async ({ errorCode, controlStatus }) => {
    const state = runtimeFixture("research");
    state.sourcePolicy = { mode: "materials", domains: [], internalSourceIds: [], revision: 1 };
    state.busy = false; state.errorCode = errorCode; state.controlStatus = controlStatus; state.sources = [];
    state.tasks = [{ ...state.tasks[0]!, status: "pending", attempts: 0, errorCode: null }];
    vi.mocked(getResearchRuntime).mockResolvedValue(state);
    render(<GuidedResearchLive sessionId="grs-live" onBack={vi.fn()} />);
    await screen.findByTestId("research-flow-search");
    if (errorCode) expect(await screen.findByRole("alert")).toHaveTextContent("本次材料不足");
    expect(screen.queryByText("检索仍在进行，任务结束后可生成报告。")).not.toBeInTheDocument();
    expect(state.tasks).toHaveLength(1); expect(state.tasks[0]!.status).toBe("pending");
    expect(executeResearchRuntime).not.toHaveBeenCalled();
  });
  it("offers a durable resume action for a previously paused research session", async () => {
    const paused: GuidedResearchRuntime = { ...initial, currentNode: "research", availableNodes: ["brief", "directions", "outline", "research"],
      controlStatus: "paused", planRevision: 3,
      tasks: [{ id: "t1", sectionId: "s1", query: "Grid policy", status: "pending", attempts: 0, errorCode: null }] };
    vi.mocked(getResearchRuntime).mockResolvedValue(paused);
    vi.mocked(executeResearchRuntime).mockResolvedValue({ ...paused, version: 7, planRevision: 4, controlStatus: "running" });
    render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />);
    const resume = await screen.findByRole("button", { name: "继续生成" });
    expect(screen.queryByRole("button", { name: "生成报告" })).not.toBeInTheDocument();
    fireEvent.click(resume);
    await waitFor(() => expect(vi.mocked(executeResearchRuntime).mock.calls.map(([input]) => input)).toContainEqual(expect.objectContaining({
      action: "resume", node: "research", expectedVersion: 7, expectedRevision: 3, idempotencyKey: expect.any(String),
    })));
    await waitFor(() => expect(executeResearchRuntime).toHaveBeenCalledTimes(2));
    expect(vi.mocked(executeResearchRuntime).mock.calls[1]?.[0]).toMatchObject({ action: "generate_report", node: "research", expectedVersion: 7 });
  });
  it("requires a paused failed research session to resume before retrying", async () => {
    const paused: GuidedResearchRuntime = { ...initial, currentNode: "research", availableNodes: ["brief", "directions", "outline", "research"],
      controlStatus: "paused", planRevision: 3, errorCode: "RESEARCH_SEARCH_UNAVAILABLE",
      tasks: [{ id: "t1", sectionId: "s1", query: "Grid policy", status: "failed", attempts: 1, errorCode: "RESEARCH_SEARCH_UNAVAILABLE" }] };
    vi.mocked(getResearchRuntime).mockResolvedValue(paused);
    render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "继续生成" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "继续生成" })).toBeEnabled();
  });
});

describe("research request recovery", () => {
  it("retries initial loading without leaving the session", async () => {
    vi.mocked(getResearchRuntime).mockRejectedValueOnce(new Error("offline"));
    const onLoadRetry = vi.fn();
    render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} onLoadRetry={onLoadRetry} />);
    fireEvent.click(await screen.findByRole("button", { name: "重试加载" }));
    expect(await screen.findByDisplayValue("Storage")).toBeInTheDocument();
    expect(getResearchRuntime).toHaveBeenCalledTimes(2);
    expect(onLoadRetry).toHaveBeenCalledOnce();
  });
  it("preserves the editor on conflict and lets the user resume against the latest version", async () => {
    const latest = { ...initial, version: 9, brief: { ...initial.brief, topic: "Collaborator topic" } };
    vi.mocked(getResearchRuntime).mockResolvedValueOnce(initial).mockResolvedValue(latest);
    vi.mocked(executeResearchRuntime).mockRejectedValueOnce(new ApiError(409, "RESEARCH_GRAPH_VERSION_CONFLICT", {}))
      .mockResolvedValueOnce({ ...latest, version: 10 });
    render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByRole("textbox", { name: "研究需求" }), { target: { value: "My unsaved topic" } });
    fireEvent.click(screen.getByRole("button", { name: "下一步：研究计划" }));
    const resume = await screen.findByRole("button", { name: "继续编辑保留的草稿" });
    await waitFor(() => expect(resume).toBeEnabled());
    expect(screen.getByRole("textbox", { name: "研究需求" })).toHaveValue("My unsaved topic");
    expect(screen.getByRole("button", { name: "下一步：研究计划" })).toBeDisabled();
    expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
    fireEvent.click(resume);
    fireEvent.click(screen.getByRole("button", { name: "下一步：研究计划" }));
    await waitFor(() => expect(vi.mocked(executeResearchRuntime).mock.lastCall?.[0]).toEqual(expect.objectContaining({ expectedVersion: 9, draft: { node: "brief", value: { ...initial.brief, goal: "My unsaved topic" } } })));
  });
  it("requires a successful recovery read before submitting again, and can adopt the server draft", async () => {
    vi.mocked(getResearchRuntime).mockResolvedValueOnce(initial).mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ ...initial, version: 9, brief: { ...initial.brief, topic: "Server topic" } });
    vi.mocked(executeResearchRuntime).mockRejectedValue(new Error("offline"));
    render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByRole("textbox", { name: "研究需求" }), { target: { value: "Local topic" } });
    fireEvent.click(screen.getByRole("button", { name: "下一步：研究计划" }));
    await screen.findByTestId("research-recovery");
    await waitFor(() => expect(screen.getByRole("button", { name: "重新读取进度" })).toBeEnabled());
    expect(screen.getByRole("button", { name: "使用最新进度" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "研究需求" })).toHaveValue("Local topic");
    fireEvent.click(screen.getByRole("button", { name: "重新读取进度" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "使用最新进度" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "使用最新进度" }));
    expect(screen.getByDisplayValue("Server topic")).toBeInTheDocument();
    expect(screen.queryByTestId("research-recovery")).not.toBeInTheDocument();
    expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
  });
  it("does not leak a failed request or retained draft into a different session", async () => {
    let reject!: (reason: unknown) => void;
    vi.mocked(executeResearchRuntime).mockImplementation(() => new Promise((_, fail) => { reject = fail; }));
    const view = render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByRole("textbox", { name: "研究需求" }), { target: { value: "Old private draft" } });
    fireEvent.click(screen.getByRole("button", { name: "下一步：研究计划" }));
    vi.mocked(getResearchRuntime).mockResolvedValue({ ...initial, sessionId: "other-session", brief: { ...initial.brief, topic: "Other research" } });
    view.rerender(<GuidedResearchLive sessionId="other-session" onBack={vi.fn()} />);
    await screen.findByDisplayValue("Other research");
    await act(async () => { reject(new Error("late failure")); });
    expect(screen.queryByTestId("research-recovery")).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue("Old private draft")).not.toBeInTheDocument();
  });
});

it("keeps recovered edits when an abandoned execution lease has expired", async () => {
  const expired = { ...initial, version: 9, busy: true, leaseUntil: "2020-01-01T00:00:00.000Z" };
  vi.mocked(getResearchRuntime).mockResolvedValueOnce(initial).mockResolvedValue(expired);
  vi.mocked(executeResearchRuntime).mockRejectedValue(new ApiError(409, "RESEARCH_GRAPH_VERSION_CONFLICT", {}));
  vi.useFakeTimers();
  await act(async () => { render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />); });
  fireEvent.change(screen.getByRole("textbox", { name: "研究需求" }), { target: { value: "Keep this draft" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "下一步：研究计划" })); });
  fireEvent.click(screen.getByRole("button", { name: "继续编辑保留的草稿" }));
  await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
  expect(screen.getByRole("textbox", { name: "研究需求" })).toHaveValue("Keep this draft");
  expect(getResearchRuntime).toHaveBeenCalledTimes(2);
});
import { runtimeFixture } from "../guided-runtime-fixture";


// Three-step replacement: historical chapter URLs restore persisted evidence without implicit commands.
it("restores the historical chapters route into report execution without clearing retrieved sources", async () => {
  const state = runtimeFixture("research");
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  render(<GuidedResearchLive sessionId="grs-live" visualStage="chapters" onBack={vi.fn()} />);
  expect(await screen.findByTestId("research-execution-timeline")).toBeInTheDocument();
  expect(screen.getByTestId("research-source-description-source1")).toHaveAttribute("href", state.sources[0]!.url);
  expect(screen.getByTestId("research-report-primary-action")).toHaveTextContent("生成报告");
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

it("does not carry an expanded legacy chapter editor into a different report session", async () => {
  const { runtimeFixture } = await import("../guided-runtime-fixture");
  const first = runtimeFixture("report", "legacy-chapter-session");
  vi.mocked(getResearchRuntime).mockResolvedValueOnce(first);
  const view = render(<GuidedResearchLive sessionId={first.sessionId} visualStage="chapters" onBack={vi.fn()} />);
  await screen.findByTestId("research-chapters-workspace");
  const second = runtimeFixture("report", "new-report-session");
  vi.mocked(getResearchRuntime).mockResolvedValueOnce(second);
  view.rerender(<GuidedResearchLive sessionId={second.sessionId} visualStage="report" onBack={vi.fn()} />);
  await screen.findByTestId("research-report-document");
  expect(screen.queryByTestId("research-chapters-workspace")).not.toBeInTheDocument();
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

// Durable refusal recovery uses the existing shared guidance and never submits work.
it.each([
  {code:"CREDIT_REQUIRED",body:{code:"credit_required",ownerType:"user",ownerId:"owner",rechargePath:"/billing?purchase=1"},text:"个人 Credit 可用额度不足",link:"前往充值",href:"/billing?purchase=1"},
  {code:"CREDIT_REQUIRED",body:{code:"credit_required",ownerType:"team",ownerId:"org",rechargePath:"/billing?ownerType=team&ownerId=org&purchase=1"},text:"组织可用额度不足",link:"为组织充值",href:"/billing?ownerType=team&ownerId=org&purchase=1"},
  {code:"CREDIT_REQUIRED",body:{code:"credit_required",ownerType:"team",ownerId:"org",rechargePath:"/billing?ownerType=team&ownerId=org&purchase=1",reason:"member_monthly_limit"},text:"本月成员 Credit 额度不足",link:null,href:null},
  {code:"CREDIT_ACCOUNTING_UNAVAILABLE",body:null,text:"计费服务暂时不可用",link:null,href:null},
  {code:"CREDIT_REQUIRED",body:null,text:"Credit 余额或成员月度额度不足",link:"查看账户额度",href:"/billing"},
])("refresh retains correct Credit guidance: $text",async ({code,body,text,link,href})=>{
 vi.mocked(getResearchRuntime).mockResolvedValue({...initial,errorCode:code,creditFailure:body} as GuidedResearchRuntime);
 const first=render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />);
 expect(await screen.findByText(new RegExp(text))).toBeInTheDocument();
 if(link)expect(screen.getByRole("link",{name:link})).toHaveAttribute("href",href);
 else expect(screen.queryByRole("link",{name:/充值/})).not.toBeInTheDocument();
 first.unmount();
 render(<GuidedResearchLive sessionId="session-live" onBack={vi.fn()} />);
 expect(await screen.findByText(new RegExp(text))).toBeInTheDocument();
 expect(executeResearchRuntime).not.toHaveBeenCalled();
 expect(screen.queryByText(/服务端仍在处理/)).not.toBeInTheDocument();
});
