import * as React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { GuidedResearchLive } from "@/components/research-studio/guided-research-live";
import { executeResearchRuntime, getResearchRuntime, type GuidedResearchRuntime as Runtime } from "@/lib/guided-research-api";
import { runtimeFixture } from "../guided-runtime-fixture";

vi.mock("@/lib/guided-research-api", async original => ({
  ...await original<typeof import("@/lib/guided-research-api")>(),
  getResearchRuntime: vi.fn(), executeResearchRuntime: vi.fn(), getResearchRuntimeProgress: vi.fn(() => new Promise(() => {})),
}));
beforeEach(() => vi.clearAllMocks());

function generating(): Runtime {
  const base = runtimeFixture("report");
  const outline = Array.from({ length: 5 }, (_, i) => ({
    id: "s" + i, title: "研究章节 " + (i + 1), order: i, enabled: true,
    questions: Array.from({ length: 8 }, (_, j) => "研究问题 " + i + "-" + j),
  }));
  return {
    ...base, outline, version: 5, report: null, busy: true, leaseUntil: "2099-01-01T00:00:00Z", executionGoal: "report",
    progress: { stage: "synthesizing", completed: 5, total: 5, executionVersion: 5 },
    reportTimeline: [{ id: "synthesis", stage: "synthesis", status: "running", attempts: 1 }],
    reportStream: { requestId: "new", status: "streaming", sequence: 1, text: '{"summary":"综合摘要' },
    reportCheckpoint: { basis: "basis", chapters: outline.map(section => ({ sectionId: section.id, body: "已保存的正文", sourceIds: [] })) },
    coverage: outline.flatMap((section, i) => section.questions.map((_, j) => ({
      sectionId: section.id, questionId: `chapter:${i}/question:${j}`, status: "missing" as const, evidenceIds: [], reasons: [],
    }))),
    sources: Array.from({ length: 38 }, (_, i) => ({
      ...base.sources[0]!, id: "source" + i, url: "https://example.org/" + i,
    })),
  };
}
const sidebar = () => within(document.querySelector<HTMLElement>(".research-chat")!);
function show(state: Runtime) {
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  return render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
}

it.each([
  ["research", "继续生成", "retry"],
  ["report", "从头重新生成", "generate_report"],
] as const)("tracks %s via %s and waits for verified coverage", async (node, label, action) => {
  const run = generating();
  let emit: Parameters<typeof executeResearchRuntime>[1];
  let finish!: (state: Runtime) => void;
  vi.mocked(executeResearchRuntime).mockImplementation((_input, callback) => {
    emit = callback;
    return new Promise(resolve => { finish = resolve; });
  });
  show({ ...runtimeFixture(node), report: null, outline: run.outline, coverage: run.coverage, executionGoal: "report",
    reportCheckpoint: node === "report" ? run.reportCheckpoint : null, errorCode: "RESEARCH_EXECUTION_INTERRUPTED" });
  const button = await screen.findByRole("button", { name: label });
  expect(sidebar().queryByText("已答问题 0/40")).toBeNull();
  fireEvent.click(button);
  expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
  expect(vi.mocked(executeResearchRuntime).mock.calls[0]![0].action).toBe(action);
  expect(sidebar().queryByRole("alert")).toBeNull();
  expect(sidebar().getByText(/正在提交研究/)).toBeVisible();
  expect(screen.queryByText(/生成中断 ·/)).toBeNull();
  // The next execution can publish its lease before replacing the failed stream.
  await act(async () => emit!({ type: "snapshot", state: {
    ...run, progress: null, reportTimeline: [], reportStream: { requestId: "old", status: "failed", sequence: 3, text: "" },
  } }));
  expect(screen.getByTestId("research-report-preview")).toHaveAttribute("aria-busy", "true");
  expect(screen.getByTestId("research-report-preview")).toHaveTextContent("已保存的正文");
  expect(screen.queryByText(/生成中断 ·/)).toBeNull();
  await act(async () => emit!({ type: "snapshot", state: run }));
  expect(sidebar().getByText("综合研究结论")).toBeVisible();
  expect(screen.queryByTestId("research-report-primary-action")).toBeNull();
  expect(sidebar().getByText("已保存 5/5 章")).toBeVisible();
  expect(sidebar().getAllByText(/38 个来源/)).toHaveLength(1);
  expect(screen.getByTestId("research-report-validation-status")).toHaveTextContent("已保存 5 / 5 个章节");
  expect(sidebar().queryByText(/已答问题/)).toBeNull();
  fireEvent.click(sidebar().getByText("共 40 个问题"));
  expect(sidebar().queryByText("暂无证据")).toBeNull();
  expect(sidebar().getAllByText("待核对")).toHaveLength(40);
  fireEvent.click(sidebar().getByText("共 40 个问题"));
  fireEvent.click(sidebar().getByRole("button", { name: /研究动态 · 已收集 38 个来源/ }));
  expect(screen.getByTestId("research-execution-timeline").querySelector("summary")).toBeVisible();
  expect(screen.getByTestId("research-report-preview")).not.toBeVisible();
  fireEvent.click(sidebar().getByRole("button", { name: /返回正文/ }));
  expect(screen.getByTestId("research-report-preview")).toBeVisible();

  await act(async () => emit!({ type: "snapshot", state: { ...run, reportTimeline: [
    { id: "validation", stage: "validation", status: "running", attempts: 1 },
  ] } }));
  expect(sidebar().getByText("质量检查与保存")).toBeVisible();
  expect(screen.getByText(/正在核验报告与引用/)).toBeVisible();
  expect(screen.queryByText(/仍需综合与最终校验/)).toBeNull();
  expect(sidebar().queryByText("综合研究结论")).toBeNull();
  expect(sidebar().queryByText(/报告已生成/)).toBeNull();
  await act(async () => finish({ ...run, busy: false, leaseUntil: null, completed: true, reportStream: null,
    report: { title: "正式报告", summary: "摘要", sections: run.reportCheckpoint!.chapters },
    coverage: run.coverage!.map((question, i) => i < 32 ? { ...question, status: "answered", evidenceIds: ["e"] } : question),
  }));
  expect(await screen.findByText("已答问题 32/40")).toBeVisible();
  expect(sidebar().queryByText("质量检查与保存")).toBeNull();
  expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
});

it("uses the saved projection on reload, never evidence batch counts or answers from a previous run", async () => {
  const run = generating();
  show({ ...run, progress: { stage: "organizing", completed: 17, total: 18, executionVersion: run.version },
    reportTimeline: [], reportSavedChapterCount: 2, reportCheckpoint: null,
    coverage: run.coverage!.map(item => ({ ...item, status: "answered", evidenceIds: ["previous"] })),
  });
  await screen.findByTestId("research-report-preview");
  expect(sidebar().getByText("整理来源证据")).toBeVisible();
  expect(sidebar().getByText("已保存 2/5 章")).toBeVisible();
  expect(sidebar().queryByText(/17.*18|已答问题/)).toBeNull();
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

it("ignores an inherited phase and honors a retrying timeline entry", async () => {
  const run = generating();
  show({ ...run, progress: { stage: "synthesizing", completed: 5, total: 5, executionVersion: 4 },
    reportTimeline: [{ id: "c", stage: "chapter", sectionId: "s1", status: "retrying", attempts: 2 }],
    reportSavedChapterCount: 1,
  });
  await screen.findByTestId("research-report-preview");
  expect(sidebar().getByText(/撰写报告章节.*研究章节 2/)).toBeVisible();
  expect(sidebar().queryByText("综合研究结论")).toBeNull();
  expect(sidebar().getByText("已保存 1/5 章")).toBeVisible();
});

it("keeps saved text while submitting and restores recovery if this attempt fails too", async () => {
  const prior = { ...generating(), busy: false, leaseUntil: null, version: 4, errorCode: "RESEARCH_EXECUTION_INTERRUPTED" };
  let fail!: (state: Runtime) => void;
  vi.mocked(executeResearchRuntime).mockImplementation(() => new Promise(resolve => { fail = resolve; }));
  show(prior);
  fireEvent.click(await screen.findByRole("button", { name: "继续生成" }));
  expect(screen.getByTestId("research-report-preview")).toHaveTextContent("已保存的正文");
  expect(screen.getByText(/正在提交生成请求/)).toBeVisible();
  expect(sidebar().queryByText("已保存 5/5 章")).toBeNull();
  await act(async () => fail({ ...prior, version: 5, errorCode: "RESEARCH_WORKFLOW_UNAVAILABLE" }));
  expect(sidebar().getByRole("alert")).toHaveTextContent("研究流程暂时无法完成");
  expect(screen.getByRole("button", { name: "继续生成" })).toBeEnabled();
  expect(sidebar().queryByText(/正在提交研究/)).toBeNull();
  expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
});

it("switches a legacy search retry to live progress only when acknowledged", async () => {
  let emit: Parameters<typeof executeResearchRuntime>[1];
  vi.mocked(executeResearchRuntime).mockImplementation((_input, callback) => {
    emit = callback;
    return new Promise(() => {});
  });
  show({ ...runtimeFixture("research"), errorCode: "RESEARCH_SEARCH_UNAVAILABLE" });
  fireEvent.click(await screen.findByRole("button", { name: "继续生成" }));
  expect(screen.getByRole("button", { name: "继续生成" })).toBeDisabled();
  await act(async () => emit!({ type: "snapshot", state: generating() }));
  expect(sidebar().getByText("综合研究结论")).toBeVisible();
  expect(sidebar().getByText("已保存 5/5 章")).toBeVisible();
  expect(screen.queryByRole("button", { name: "继续生成" })).toBeNull();
  expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
});
