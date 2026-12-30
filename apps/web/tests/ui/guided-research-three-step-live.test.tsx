import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { runtimeFixture } from "../guided-runtime-fixture";
import { GuidedResearchLive } from "@/components/research-studio/guided-research-live";
const { read, execute, progress } = vi.hoisted(() => ({ read: vi.fn(), execute: vi.fn(), progress: vi.fn() }));
vi.mock("@/lib/guided-research-api", () => ({ getResearchRuntime: read, getResearchRuntimeProgress: progress, executeResearchRuntime: execute, mergeResearchProgress: vi.fn((_current, next) => next) }));
vi.mock("@/lib/guided-research-memory", () => ({ readResearchMemory: () => undefined, getResearchMemoryScope: () => null, writeResearchMemory: vi.fn(), forgetResearchMemory: vi.fn(), readResearchOnce: (_id: string, _kind: string, _scope: string | null, read: () => Promise<unknown>) => read() }));
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); sessionStorage.clear(); });

it("prepares the complete plan once for a newly created confirmed intake", async () => {
  read.mockResolvedValue({ ...runtimeFixture("brief"), version: 0, generatedNodes: [] });
  execute.mockResolvedValue(runtimeFixture("outline"));
  render(<GuidedResearchLive sessionId="grs-live" initialNode="outline" visualStage="plan" onBack={vi.fn()} />);
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
  expect(execute.mock.calls[0]?.[0]).toMatchObject({ node: "brief", action: "prepare_plan", expectedVersion: 0 });
  expect(execute.mock.calls[0]?.[1]).toEqual(expect.any(Function));
  expect(await screen.findByTestId("guided-research-plan-panel")).toBeVisible();
});

it("restores a legacy research link into the report step without replay, then starts one durable report command", async () => {
  read.mockResolvedValue(runtimeFixture("research"));
  execute.mockResolvedValue({ ...runtimeFixture("report"), completed: true });
  render(<GuidedResearchLive sessionId="grs-live" initialNode="research" visualStage="research" onBack={vi.fn()} />);
  const progress = within(await screen.findByTestId("research-flow-progress"));
  await screen.findByTestId("guided-research-source-evidence");
  expect(execute).not.toHaveBeenCalled();
  expect(progress.getAllByRole("listitem")).toHaveLength(3);
  expect(progress.queryByText("资料研究")).toBeNull();
  expect(screen.queryByRole("button", { name: "下一步：研究计划" })).toBeNull();
  fireEvent.click(screen.getByTestId("research-report-primary-action"));
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
  expect(execute.mock.calls[0]?.[0]).toMatchObject({ node: "research", action: "generate_report" });
  expect(execute.mock.calls[0]?.[1]).toEqual(expect.any(Function));
});

it("keeps a failed historical topic on the plan step until explicit retry", async () => {
  read.mockResolvedValue({ ...runtimeFixture("directions"), errorCode: "RESEARCH_WORKFLOW_UNAVAILABLE" });
  render(<GuidedResearchLive sessionId="grs-live" initialNode="directions" visualStage="topic" onBack={vi.fn()} />);
  expect(await screen.findByRole("button", { name: "生成研究计划" })).toBeVisible();
  expect(execute).not.toHaveBeenCalled();
  expect(window.location.pathname).toBe("/research/grs-live/plan");
});

async function openChapters() {
  fireEvent.pointerDown(await screen.findByRole("button", { name: "更多操作" }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole("menuitem", { name: "调整报告章节" }));
  return screen.findByRole("textbox", { name: "章节标题" });
}
async function editedChapter() {
  read.mockResolvedValue(runtimeFixture("report"));
  render(<GuidedResearchLive sessionId="grs-live" initialNode="report" visualStage="report" onBack={vi.fn()} />);
  const input = await openChapters();
  fireEvent.change(input, {target:{value:"编辑后的章节"}});
  return input;
}
it("keeps unsaved chapter edits through returning to the report and reopening from More", async () => {
  const input = await editedChapter();
  fireEvent.click(screen.getByRole("button", { name: "返回正文" }));
  expect(input).not.toBeVisible();
  expect(screen.getByTestId("research-report-document")).toBeVisible();
  expect(await openChapters()).toHaveValue("编辑后的章节");
  expect(screen.getByRole("button", {name:"保存章节结构"})).toBeEnabled();
  expect(execute).not.toHaveBeenCalled();
});
it("keeps failed chapter changes in the report editor and allows a retry", async () => {
  execute.mockResolvedValueOnce({ ...runtimeFixture("report"), version: 5, errorCode: "RESEARCH_SAVE_FAILED" })
    .mockResolvedValueOnce({ ...runtimeFixture("research"), version: 6 });
  await editedChapter();
  fireEvent.click(screen.getByRole("button", { name: "保存章节结构" }));
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole("button", { name: "保存章节结构" })).toBeEnabled());
  expect(screen.getByRole("textbox", { name: "章节标题" })).toHaveValue("编辑后的章节");
  expect(screen.queryByTestId("guided-research-plan-panel")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "保存章节结构" }));
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(2));
  expect(execute.mock.calls[1]?.[0]).toMatchObject({ action: "save_chapters", expectedVersion: 5 });
});

it.each([true, false])("respects the recovery choice after a disconnected chapter save (keep=%s)", async keep => {
  await editedChapter();
  execute.mockRejectedValueOnce(new Error("offline"));
  const latest = runtimeFixture("report");
  if (keep) latest.outline[0]!.title = "另一人修改的标题";
  read.mockResolvedValueOnce({ ...latest, version: 5 });
  fireEvent.click(screen.getByRole("button", { name: "保存章节结构" }));
  const recovery = await screen.findByTestId("research-recovery");
  fireEvent.click(within(recovery).getByText(/需要核对研究进度/));
  const choice = await within(recovery).findByRole("button", { name: keep ? "继续编辑保留的内容" : "使用最新进度" });
  await waitFor(() => expect(choice).toBeEnabled());
  fireEvent.click(choice);
  if (keep) {
    expect(screen.getByRole("textbox", { name: "章节标题" })).toHaveValue("编辑后的章节");
    expect(screen.getByRole("textbox", { name: "章节标题" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "保存章节结构" })).toBeEnabled();
  } else {
    expect(screen.getByTestId("research-report-document")).toBeVisible();
    expect(await openChapters()).toHaveValue("政策章节");
  }
  expect(execute).toHaveBeenCalledTimes(1);
});

it("closes the chapter editor when polling confirms the save before the POST returns", async () => {
  await editedChapter();
  execute.mockImplementationOnce(() => new Promise(() => undefined));
  progress.mockResolvedValueOnce({ ...runtimeFixture("research"), version: 5 });
  fireEvent.click(screen.getByRole("button", { name: "保存章节结构" }));
  await waitFor(() => expect(progress).toHaveBeenCalled(), { timeout: 3500 });
  expect(await screen.findByTestId("research-report-primary-action")).toBeEnabled();
  expect(screen.queryByTestId("research-chapters-workspace")).toBeNull();
  expect(screen.queryByTestId("research-report-document")).toBeNull();
  expect(execute).toHaveBeenCalledTimes(1);
});

it("regenerates from the unlocked server node after saving chapters", async () => {
  const next = {...runtimeFixture("research"), version:5};
  execute.mockResolvedValueOnce(next).mockResolvedValueOnce(runtimeFixture("report"));
  await editedChapter();
  fireEvent.click(screen.getByRole("button", {name:"保存章节结构"}));
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByTestId("research-report-primary-action")).toBeEnabled());
  fireEvent.click(screen.getByTestId("research-report-primary-action"));
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(2));
  expect(execute.mock.calls[1]?.[0]).toMatchObject({node:"research",action:"generate_report"});
});

it("stops showing search loading once the composite server starts report writing", async () => {
  read.mockResolvedValue(runtimeFixture("outline"));
  execute.mockImplementation((_input, onEvent) => {
    onEvent({ type: "snapshot", state: { ...runtimeFixture("report"), version: 5, busy: true, completed: false, report: null, executionGoal: "report", leaseUntil: "2099-01-01T00:00:00Z" } });
    return new Promise(() => undefined);
  });
  render(<GuidedResearchLive sessionId="grs-live" onBack={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: /^确认计划，开始研究$/ }));
  await screen.findByTestId("research-execution-timeline");
  expect(screen.queryByText("正在获取资料")).not.toBeInTheDocument();
  expect(screen.getByTestId("research-execution-timeline")).toHaveTextContent("正在执行研究计划");
});
