import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { GuidedResearchLive } from "@/components/research-studio/guided-research-live";
import { GuidedResearchReportPreview } from "@/components/research-studio/guided-research-report-preview";
import { ResearchChaptersWorkspace } from "@/components/research-studio/research-chapters-workspace";
import { researchReportDocument } from "@/lib/research-report-document";
import { executeResearchRuntime, getResearchRuntime, getResearchRuntimeProgress, mergeResearchProgress } from "@/lib/guided-research-api";
import { runtimeFixture } from "../guided-runtime-fixture";
vi.mock("@/lib/guided-research-api", async (original) => ({ ...await original<typeof import("@/lib/guided-research-api")>(), getResearchRuntime: vi.fn(), executeResearchRuntime: vi.fn(), getResearchRuntimeProgress: vi.fn() }));
beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.useRealTimers());
describe("reference research workflow", () => {
  it("adopts durable combined-plan completion when its POST never closes without replay", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const initial = {...runtimeFixture("brief"),generatedNodes:[]};
    const saved = {...runtimeFixture("outline"),version:5,brief:{...initial.brief,goal:"已持久化需求"}};
    vi.mocked(getResearchRuntime).mockResolvedValueOnce(initial);
    const terminalPatch = {type:"patch" as const,sessionId:saved.sessionId,version:5,revision:saved.revision+1,changes:{...saved,revision:saved.revision+1},removed:[]};
    expect(mergeResearchProgress({...saved,busy:true,leaseUntil:"2099-01-01T00:00:00Z"}, terminalPatch).busy).toBe(false);
    vi.mocked(getResearchRuntimeProgress).mockResolvedValue(terminalPatch);
    vi.mocked(executeResearchRuntime).mockImplementation((_input,callback)=>{callback!({type:"snapshot",state:{...saved,busy:true,leaseUntil:"2099-01-01T00:00:00Z"}});return new Promise(()=>undefined);});
    render(<GuidedResearchLive sessionId={initial.sessionId} onBack={vi.fn()}/>);
    fireEvent.change(await screen.findByRole("textbox",{name:"研究需求"}),{target:{value:"已持久化需求"}});
    fireEvent.click(screen.getByRole("button",{name:"下一步：研究计划"}));
    await act(async()=>{});
    await act(async()=>{await vi.advanceTimersByTimeAsync(4000);});
    expect(getResearchRuntimeProgress).toHaveBeenCalled();
    expect(screen.getByTestId("guided-research-plan-panel")).toBeInTheDocument();
    expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
    expect(vi.mocked(executeResearchRuntime).mock.calls[0]?.[0]).toMatchObject({action:"prepare_plan",draft:{node:"brief",value:{...initial.brief,goal:"已持久化需求"}}});
  });

  it("protects unsaved topic information from the shared return button", async () => {
    const initial = runtimeFixture("brief");
    const back = vi.fn();
    vi.mocked(getResearchRuntime).mockResolvedValue(initial);
    render(<GuidedResearchLive sessionId={initial.sessionId} onBack={back} />);
    fireEvent.change(await screen.findByRole("textbox", { name: "研究需求" }), { target: { value: "未保存主题" } });
    fireEvent.click(screen.getByTestId("research-flow-back"));
    expect(back).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "继续编辑" }));
    expect(screen.getByRole("textbox", { name: "研究需求" })).toHaveValue("未保存主题");
  });
  it("protects local report chapter edits from the shared header", async () => {
    const initial = runtimeFixture("report");
    const back = vi.fn();
    vi.mocked(getResearchRuntime).mockResolvedValue(initial);
    render(<GuidedResearchLive sessionId={initial.sessionId} visualStage="chapters" onBack={back} />);
    fireEvent.change(await screen.findByLabelText("章节标题"), { target: { value: "未保存章节" } });
    fireEvent.click(screen.getByTestId("research-flow-back"));
    expect(back).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "继续编辑" }));
    expect(screen.getByLabelText("章节标题")).toHaveValue("未保存章节");
  });
  it("shows the research plan preview by default without the old scope cards", async () => {
    const initial = runtimeFixture("outline");
    vi.mocked(getResearchRuntime).mockResolvedValue(initial);
    render(<GuidedResearchLive sessionId={initial.sessionId} onBack={vi.fn()} />);
    await screen.findByTestId("guided-research-plan-panel");
    expect(screen.getByRole("list", { name: "研究计划" })).toBeVisible();
    expect(screen.queryByTestId("guided-research-markdown-editor")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新增计划" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "编辑成功标准" })).not.toBeInTheDocument();
    expect(executeResearchRuntime).not.toHaveBeenCalled();
  });
  it("requires dirty plan changes to be saved before the combined report command", async()=>{
    vi.mocked(getResearchRuntime).mockResolvedValue(runtimeFixture("outline"));
    render(<GuidedResearchLive sessionId="grs-live" onBack={vi.fn()}/>);
    fireEvent.click(await screen.findByRole("button",{name:/编辑计划 1/}));
    fireEvent.change(screen.getByRole("textbox",{name:"计划 1"}),{target:{value:"未保存计划"}});
    expect(screen.getByRole("button",{name:"确认计划，开始研究"})).toBeDisabled();
    expect(executeResearchRuntime).not.toHaveBeenCalled();
  });

  it("preserves unsaved chapter edits across unchanged server polls and saves the actual outline", () => {
    const initial = runtimeFixture("report");
    const save = vi.fn();
    const props = { runtime: initial, disabled: false, onSave: save, onOptimize: vi.fn(), onNext: vi.fn() };
    const view = render(<ResearchChaptersWorkspace {...props} />);
    fireEvent.change(screen.getByLabelText("章节标题"), { target: { value: "政策约束与实施路径" } });
    view.rerender(<ResearchChaptersWorkspace {...props} runtime={{ ...initial, outline: initial.outline.map((chapter) => ({ ...chapter })) }} />);
    expect(screen.getByLabelText("章节标题")).toHaveValue("政策约束与实施路径");
    expect(screen.getByRole("button", { name: "下一步：生成报告" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "保存章节结构" }));
    expect(save).toHaveBeenCalledWith([{ ...initial.outline[0], title: "政策约束与实施路径" }]);
  });
  it("adds a real outline chapter and reorders it without losing stable chapter identities", () => {
    const initial = runtimeFixture("report");
    const save = vi.fn();
    render(<ResearchChaptersWorkspace runtime={initial} disabled={false} onSave={save} onOptimize={vi.fn()} onNext={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "新增章节" }));
    fireEvent.click(screen.getByRole("button", { name: "章节上移" }));
    fireEvent.click(screen.getByRole("button", { name: "保存章节结构" }));
    const chapters = save.mock.calls[0]![0];
    expect(chapters).toHaveLength(2);
    expect(chapters[0]).toMatchObject({ title: "新章节", order: 0, enabled: true });
    expect(chapters[1]).toMatchObject({ id: initial.outline[0]!.id, order: 1 });
    expect(new Set(chapters.map((chapter: { id: string }) => chapter.id)).size).toBe(2);
  });
  it("offers report reading while withholding file generation until completion", async () => {
    const initial = runtimeFixture("report");
    vi.mocked(getResearchRuntime).mockResolvedValue(initial);
    render(<GuidedResearchLive sessionId={initial.sessionId} onBack={vi.fn()} />);
    await screen.findByTestId("research-report");
    expect(screen.queryByRole("button", { name: "下载 Word" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成 Word" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成 PDF" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("research-report-cover")).toBeNull();
    expect(screen.getByTestId("research-report-document")).toHaveTextContent("政策研究报告");
    expect(screen.getByRole("button", { name: "目录" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "报告目录" })).not.toBeInTheDocument();
    fireEvent.pointerDown(await screen.findByRole("button", { name: "更多操作" }), { button: 0, ctrlKey: false });
    expect(await screen.findByRole("menuitem", { name: "在线查看" })).toBeEnabled();
  });
  it("submits revised content through prepare_plan while retaining the other confirmed brief fields", async()=>{
    const initial=runtimeFixture("brief");vi.mocked(getResearchRuntime).mockResolvedValue(initial);
    vi.mocked(executeResearchRuntime).mockResolvedValue({...runtimeFixture("outline"),version:5});
    render(<GuidedResearchLive sessionId="grs-live" onBack={vi.fn()}/>);
    fireEvent.change(await screen.findByRole("textbox",{name:"研究需求"}),{target:{value:"Revised European scope"}});
    fireEvent.click(screen.getByRole("button",{name:"下一步：研究计划"}));
    await waitFor(()=>expect(executeResearchRuntime).toHaveBeenCalledTimes(1));
    expect(vi.mocked(executeResearchRuntime).mock.calls[0]?.[0]).toMatchObject({action:"prepare_plan",draft:{node:"brief",value:{...initial.brief,goal:"Revised European scope"}}});
  });

  it("selects one chapter at a time instead of rendering every chapter detail", async () => {
    const initial = runtimeFixture("report");
    initial.outline = [...initial.outline, { ...initial.outline[0]!, id: "chapter-two", title: "第二章政策", objective: "核查政策约束", order: 1 }];
    vi.mocked(getResearchRuntime).mockResolvedValue(initial);
    render(<ResearchChaptersWorkspace runtime={initial} disabled={false} onSave={vi.fn()} onOptimize={vi.fn()} onNext={vi.fn()} onBack={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "2. 第二章政策" }));
    expect(screen.getByLabelText("章节标题")).toHaveValue("第二章政策");
    expect(screen.getByTestId("research-selected-chapter")).not.toHaveTextContent("核查政策约束");
    expect(screen.getByRole("button", { name: "下一步：生成报告" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "上一步" })).toBeEnabled();
  });
  it.each(["RESEARCH_SEARCH_REQUEST_TIMEOUT", "RESEARCH_DOCUMENT_TIMEOUT", "RESEARCH_SOURCE_MODEL_TIMEOUT"])("distinguishes a bounded request failure from a round deadline: %s", async (errorCode) => {
    const initial = { ...runtimeFixture("research"), errorCode };
    vi.mocked(getResearchRuntime).mockResolvedValue(initial);
    render(<GuidedResearchLive sessionId={initial.sessionId} onBack={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/本次.*超时/);
    expect(screen.getByRole("alert")).not.toHaveTextContent(/3 分钟|10 分钟|上限/);
    expect(screen.getByRole("button", { name: "继续生成" })).toBeEnabled();
    expect(executeResearchRuntime).not.toHaveBeenCalled();
  });
  it("recovers a historical round deadline without claiming an active three-minute limit", async () => {
    const initial = { ...runtimeFixture("research"), errorCode: "RESEARCH_SEARCH_TIME_BUDGET_EXCEEDED" };
    vi.mocked(getResearchRuntime).mockResolvedValue(initial);
    render(<GuidedResearchLive sessionId={initial.sessionId} onBack={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("上次资料研究已中断");
    expect(screen.getByRole("alert")).not.toHaveTextContent(/3 分钟|10 分钟|上限/);
    expect(screen.getByRole("button", { name: "继续生成" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "下一步：研究计划" })).not.toBeInTheDocument();
    expect(screen.getByTestId("research-source-description-source1")).toHaveAttribute("href", initial.sources[0]!.url);
    expect(executeResearchRuntime).not.toHaveBeenCalled();
  });
  it("explains a historical interruption once while retaining all 17 unfinished tasks and five sources", async () => {
    const base = runtimeFixture("research");
    const initial = { ...base, errorCode: "RESEARCH_SEARCH_TIME_BUDGET_EXCEEDED",
      tasks: Array.from({ length: 22 }, (_, index) => ({ ...base.tasks[0]!, id: `task-${index}`, title: `公开研究任务 ${index + 1}`,
        status: index < 5 ? "succeeded" as const : "failed" as const,
        errorCode: index < 5 ? null : "RESEARCH_SEARCH_TIME_BUDGET_EXCEEDED" })),
      sources: Array.from({ length: 5 }, (_, index) => ({ ...base.sources[0]!, id: `source-${index}`, taskId: `task-${index}`, title: `公开有效来源 ${index + 1}` })),
    };
    vi.mocked(getResearchRuntime).mockResolvedValue(initial);
    render(<GuidedResearchLive sessionId={initial.sessionId} onBack={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("上次资料研究已中断");
    const failed = screen.getByTestId("research-failed-tasks");
    fireEvent.click(within(failed).getByText("查看未完成检索 · 17 项"));
    expect(screen.getAllByText(/上次资料研究已中断/)).toHaveLength(1);
    expect(within(failed).getAllByRole("listitem")).toHaveLength(17);
    expect(within(failed).getAllByText("上次检索已中断，尚未完成。")).toHaveLength(17);
    expect(screen.getByRole("button", { name: "继续生成" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "基于已有来源继续" })).not.toBeInTheDocument();
    expect(screen.getByTestId("research-report-primary-action")).toBeEnabled();
    expect(within(screen.getByRole("button", { name: /生成报告/ })).queryByText("已完成")).not.toBeInTheDocument();
    for (const source of initial.sources) expect(screen.getByTestId(`research-source-description-${source.id}`)).toHaveAttribute("href", source.url);
    expect(screen.queryByTestId("research-report")).not.toBeInTheDocument();
    expect(executeResearchRuntime).not.toHaveBeenCalled();
  });
  it("shows only searched source descriptions while research is busy", async () => {
    const initial = runtimeFixture("research");
    vi.mocked(getResearchRuntime).mockResolvedValue({ ...initial, busy: true, leaseUntil: "2099-01-01T00:00:00.000Z", progress: { stage: "searching", completed: 2, total: 5 }, researchPlan: { overview: "先对比政策，再核查进入门槛", optimizedQuestion: "哪些市场值得优先进入？" }, tasks: [{ ...initial.tasks[0]!, status: "succeeded", title: "政策与准入核查", objective: "核实补贴和并网要求", deliverables: ["政策对比表", "准入风险清单"] }, ...Array.from({ length: 4 }, (_, index) => ({ ...initial.tasks[0]!, id: `extra-${index}`, status: index === 0 ? "succeeded" as const : "pending" as const }))] });
    render(<GuidedResearchLive sessionId={initial.sessionId} onBack={vi.fn()} />);
    expect(await screen.findByTestId("research-live-notes")).toBeVisible();
    fireEvent.change(screen.getByRole("combobox", { name: "研究视图" }), { target: { value: "sources" } });
    expect(screen.getByTestId("research-live-notes")).not.toBeVisible();
    expect(await screen.findByRole("list", { name: "已获取的研究资料" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "报告章节" })).not.toBeInTheDocument();
    expect(screen.getByTestId("research-source-description-source1")).toHaveAttribute("href", "https://example.org/policy");
    expect(screen.queryByTestId("research-runtime-progress")).not.toBeInTheDocument();
    expect(screen.queryByText("查看搜索详情")).not.toBeInTheDocument();
    expect(executeResearchRuntime).not.toHaveBeenCalled();
  });
  it("does not let a poll issued before a progress snapshot roll its stage back", async () => {
    const initial = { ...runtimeFixture("report"), report: null };
    vi.mocked(getResearchRuntimeProgress).mockResolvedValue({ busy: false } as Awaited<ReturnType<typeof getResearchRuntimeProgress>>);
    let finishPoll!: (state: typeof initial) => void;
    let emit!: NonNullable<Parameters<typeof executeResearchRuntime>[1]>;
    vi.mocked(getResearchRuntime).mockResolvedValueOnce(initial);
    vi.mocked(getResearchRuntimeProgress).mockImplementationOnce(() => new Promise((resolve) => { finishPoll = (value) => resolve({ type: "patch", sessionId: value.sessionId, version: value.version, revision: value.revision, changes: value, removed: [] }); }));
    vi.mocked(executeResearchRuntime).mockImplementation((_input, callback) => { emit = callback!; return new Promise(() => undefined); });
    vi.useFakeTimers();
    await act(async () => { render(<GuidedResearchLive sessionId={initial.sessionId} onBack={vi.fn()} />); });
    fireEvent.click(screen.getByRole("button", { name: "生成报告" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    const snapshot = { ...initial, version: 5, busy: true, leaseUntil: "2099-01-01T00:00:00.000Z", currentNode: "report" as const, progress: { stage: "writing" as const, completed: 1, total: 2 }, reportTimeline: [{ id: "c", stage: "chapter" as const, status: "running" as const, attempts: 1, sectionId: "o1" }] };
    await act(async () => { emit({ type: "snapshot", state: snapshot }); });
    await act(async () => { finishPoll({ ...snapshot, progress: { stage: "organizing", completed: 0, total: 2 }, reportTimeline: [] }); });
    expect(screen.getByTestId("research-execution-timeline")).toHaveTextContent("章节撰写");
  });
  it("resolves refreshed preview aliases only to accepted sources and groups unknown citations as pending", () => {
    const initial = runtimeFixture("report");
    const state = { ...initial, report: null, reportSourceAliases: [{ alias: "S1", sourceId: "source1" }, { alias: "S2", sourceId: "excluded" }], sources: [...initial.sources, { ...initial.sources[0]!, id: "excluded", decision: "excluded" as const }], reportStream: { requestId: "r", sequence: 3, status: "streaming" as const, text: '{"summary":"真实结论[[source:S1]]。待证实[[source:S2]][[source:missing]]' } };
    render(<GuidedResearchReportPreview state={state} />);
    expect(screen.getByTestId("research-inline-citation")).toHaveAttribute("href", initial.sources[0]!.url);
    expect(screen.getByTestId("research-preview-citations-pending")).toHaveTextContent("2 处内容引用待核对");
    expect(screen.queryByText(/来源不可用/)).not.toBeInTheDocument();
    expect(within(screen.getByTestId("research-report-references")).getAllByRole("listitem")).toHaveLength(1);
  });
  it("keeps invalid final citations visible and does not accept draft aliases for a final report", () => {
    const initial = runtimeFixture("report");
    const doc = researchReportDocument({ title: "Report", summary: "[[source:S1]][[source:missing", sections: [] }, initial.sources, initial.outline, { aliases: [{ alias: "S1", sourceId: "source1" }] });
    expect(doc.references).toHaveLength(0); expect(doc.summary).toBe("[Source unavailable][Source unavailable]");
  });
  it("keeps checkpoint chapters on refresh and retries remaining chapters through one streaming command", async () => {
    const initial = runtimeFixture("report");
    const state = { ...initial, report: null, errorCode: "RESEARCH_WORKFLOW_UNAVAILABLE", progress: { stage: "writing" as const, completed: 1, total: 2, sectionId: "o1" }, reportCheckpoint: { basis: "basis", chapters: [{ sectionId: "o1", body: "已经保存的章节[[source:source1]]", sourceIds: ["source1"] }] } };
    vi.mocked(getResearchRuntime).mockResolvedValue(state); vi.mocked(executeResearchRuntime).mockImplementation(() => new Promise(() => undefined));
    render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
    expect(await screen.findByText("已经保存的章节")).toBeInTheDocument();
    expect(screen.queryByTestId("research-runtime-progress")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("alert")).not.toHaveTextContent("模型服务暂时不可用");
    expect(screen.getByRole("alert")).toHaveTextContent("研究流程");
    fireEvent.click(screen.getByRole("button", { name: "继续生成" }));
    await waitFor(() => expect(executeResearchRuntime).toHaveBeenCalledTimes(1));
    expect(executeResearchRuntime).toHaveBeenCalledWith(expect.objectContaining({ action: "retry", node: "report", expectedVersion: state.version }), expect.any(Function), expect.any(AbortSignal), expect.objectContaining({ sessionId: expect.any(String) }));
  });
  it("resumes checkpoint chapters after a server lease expires without an error code", async () => {
    const initial = runtimeFixture("report");
    const state = { ...initial, report: null, busy: true, leaseUntil: "2000-01-01T00:00:00.000Z", errorCode: null, reportCheckpoint: { basis: "basis", chapters: [{ sectionId: "o1", body: "重启前保存的章节", sourceIds: ["source1"] }] } };
    vi.mocked(getResearchRuntime).mockResolvedValue(state); vi.mocked(executeResearchRuntime).mockImplementation(() => new Promise(() => undefined));
    render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
    const resume = await screen.findByRole("button", { name: "继续生成" });
    expect(resume).toBeEnabled();
    expect(screen.getByText("重启前保存的章节")).toBeInTheDocument();
    fireEvent.click(resume);
    expect(executeResearchRuntime).toHaveBeenCalledWith(expect.objectContaining({ action: "retry", node: "report", expectedVersion: state.version }), expect.any(Function), expect.any(AbortSignal), expect.objectContaining({ sessionId: expect.any(String) }));
    expect(screen.getByText("重启前保存的章节")).toBeInTheDocument();
  });
  it("still exposes full regeneration separately from checkpoint resume", async () => {
    const initial = runtimeFixture("report");
    const state = { ...initial, report: null, errorCode: "RESEARCH_WORKFLOW_UNAVAILABLE", reportCheckpoint: { basis: "basis", chapters: initial.report!.sections } };
    vi.mocked(getResearchRuntime).mockResolvedValue(state); vi.mocked(executeResearchRuntime).mockImplementation(() => new Promise(() => undefined));
    render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
    const preview = await screen.findByTestId("research-report-preview");
    fireEvent.pointerDown(within(preview).getByRole("button", { name: "更多操作" }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: "重新生成报告" }));
    expect(executeResearchRuntime).toHaveBeenCalledWith(expect.objectContaining({ action: "generate_report", node: "report" }), expect.any(Function), expect.any(AbortSignal), expect.objectContaining({ sessionId: expect.any(String) }));
  });
  it("keeps a regeneration action when a failed stream has no renderable report content", async () => {
    const initial = runtimeFixture("report");
    const state = { ...initial, report: null, reportDraft: null, errorCode: "RESEARCH_WORKFLOW_UNAVAILABLE", reportStream: { requestId: "r", sequence: 4, status: "failed" as const, text: '{"sections":[' } };
    vi.mocked(getResearchRuntime).mockResolvedValue(state);
    vi.mocked(executeResearchRuntime).mockImplementation(() => new Promise(() => undefined));
    render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);

    expect(await screen.findByRole("button", { name: "继续生成" })).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole("button", { name: "更多操作" }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: "重新生成报告" }));
    expect(executeResearchRuntime).toHaveBeenCalledWith(expect.objectContaining({ action: "generate_report", node: "report" }), expect.any(Function), expect.any(AbortSignal), expect.objectContaining({ sessionId: expect.any(String) }));
  });
  it("keeps completion in the document and groups secondary actions in the report header", async () => {
    const initial = runtimeFixture("report");
    vi.mocked(getResearchRuntime).mockResolvedValue(initial);
    vi.mocked(executeResearchRuntime).mockImplementation(() => new Promise(() => undefined));
    render(<GuidedResearchLive sessionId={initial.sessionId} onBack={vi.fn()} />);
    await screen.findByTestId("research-report");

    const report = screen.getByTestId("research-report");
    const toolbar = within(report).getByTestId("research-report-actions");
    expect(within(toolbar).getByRole("button", { name: "完成研究" })).toBeInTheDocument();
    expect(within(report).queryByRole("button", { name: "更多操作" })).not.toBeInTheDocument();
    const more = screen.getByRole("button", { name: "更多操作" });
    expect(more.closest("#research-activity > header")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "下载 Word" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成 Word" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成 PDF" })).not.toBeInTheDocument();
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false });
    expect(await screen.findByRole("menuitem", { name: "重新生成报告" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "重新生成报告" }));
    expect(executeResearchRuntime).toHaveBeenCalledWith(expect.objectContaining({ action: "generate_report", node: "report" }), expect.any(Function), expect.any(AbortSignal), expect.objectContaining({ sessionId: expect.any(String) }));
  });
});
