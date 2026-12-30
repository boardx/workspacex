import * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { GuidedResearchLive } from "@/components/research-studio/guided-research-live";
import { ResearchReportPlan } from "@/components/research-studio/research-report-menu";
import { readableSummary } from "@/components/research-studio/research-reading";
import { executeResearchRuntime, getResearchRuntime, type GuidedResearchRuntime as Runtime } from "@/lib/guided-research-api";
import { runtimeFixture } from "../guided-runtime-fixture";

const account = vi.hoisted(() => ({ userId: "reader", currentOrgId: "org" }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ session: account }) }));
vi.mock("@/lib/guided-research-api", () => ({ getResearchRuntime: vi.fn(), executeResearchRuntime: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  account.currentOrgId = "org";
  account.userId = "reader";
  localStorage.clear();
});

async function openReport(extra: Partial<Runtime> = {}) {
  const state = { ...runtimeFixture("report"), completed: true, ...extra };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  render(<GuidedResearchLive sessionId={state.sessionId} researchName="项目 A" onBack={vi.fn()} />);
  await screen.findByTestId("research-report-document");
}

it("opens sources directly and restores the reader position, including after focus mode", async () => {
  await openReport();
  const article = screen.getByTestId("research-report-document");
  const reader = document.getElementById("research-activity")!;
  expect(reader).toHaveAccessibleName("项目 A");
  expect(screen.getByTestId("research-report-stamp")).toHaveTextContent(/^工作区 v4$/);
  reader.scrollTop = 184;
  fireEvent.scroll(reader);
  fireEvent.click(screen.getByRole("button", { name: "查看资料" }));
  expect(article).not.toBeVisible();
  expect(screen.getByRole("combobox", { name: "研究视图" })).toHaveValue("sources");
  fireEvent.click(screen.getByRole("button", { name: "查看正文" }));
  expect(article).toBeVisible();
  expect(reader.scrollTop).toBe(184);
  fireEvent.click(screen.getByRole("button", { name: "专注阅读" }));
  expect(document.querySelector(".research-chat")).toHaveAttribute("hidden");
  fireEvent.click(screen.getByRole("button", { name: "显示研究侧栏" }));
  expect(document.querySelector(".research-chat")).not.toHaveAttribute("hidden");
  expect(reader.scrollTop).toBe(184);
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

it("shares the visible, server-authored version stamp with Markdown", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  const previous = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  try {
    await openReport({
      reportTimeline: [{ id: "validation", stage: "validation", attempts: 1, status: "completed", finishedAt: "2025-11-10T08:00:00Z" }],
      reportEditedAt: "2026-01-15T08:15:00Z",
    });
    const stamp = screen.getByTestId("research-report-stamp").textContent!;
    expect(stamp).toBe("工作区 v4 · 生成于 2025-11-10 16:00 UTC+8 · 修改于 2026-01-15 16:15 UTC+8");
    fireEvent.click(screen.getByTestId("canvas-share"));
    fireEvent.click(screen.getByTestId("research-copy-markdown"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining(stamp)));
  } finally {
    if (previous) Object.defineProperty(navigator, "clipboard", previous);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("shows a durable run, remaining questions and complete search query without suggesting a disabled action", async () => {
  const initial = runtimeFixture("research", "grs_reader");
  const query = initial.brief.topic + " 城市接入";
  const state: Runtime = { ...initial, busy: true, leaseUntil: "2099-01-01T00:00:00Z", executionGoal: "report",
    outline: [{ ...initial.outline[0]!, questions: ["政策？", "费用？", "政策？"] }],
    coverage: [
      { sectionId: "o1", questionId: "chapter:0/question:0", status: "answered", evidenceIds: ["x"], reasons: [] },
      { sectionId: "o1", questionId: "chapter:0/question:1", status: "weak", evidenceIds: ["y"], reasons: [] },
    ],
    activity: [{ id: "live", stage: "searching", status: "started", taskId: null, sequence: 1, summary: "检索中", occurredAt: "2026-12-01", executionVersion: initial.version }],
    tasks: [{ ...initial.tasks[0]!, query, status: "running" }], sources: [] };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  const count = await screen.findByText("已答问题 1/2");
  fireEvent.click(count);
  expect(screen.getByText("依据不足")).toBeVisible();
  expect(screen.getByTestId("research-step-loading")).toHaveTextContent("政策章节");
  expect(screen.getByText(/离开后研究会继续/)).toBeVisible();
  const input = screen.getByTestId("research-skill-input");
  expect(input).toBeDisabled();
  expect(input).toHaveAttribute("placeholder", expect.stringContaining("结束后"));
  const notes = within(screen.getByTestId("research-live-notes"));
  expect(notes.getByText("正在检索").parentElement).toHaveTextContent(/^正在检索 · 城市接入/);
  fireEvent.click(notes.getByText("原始检索词"));
  expect(notes.getByText(query)).toBeVisible();
});

it("stores only the plan disclosure preference for this account, organization and project", async () => {
  function show(sessionId = "project") {
    return render(<ResearchReportPlan sessionId={sessionId} outline={runtimeFixture().outline} coverage={undefined}
      running={false} onShowReport={vi.fn()} />);
  }
  const plan = () => screen.getByText("研究计划 · 1").closest("details")!;
  const first = show();
  fireEvent.click(screen.getByText("研究计划 · 1"));
  await waitFor(() => expect(localStorage.length).toBe(1));
  first.unmount();
  const otherProject = show("project-2");
  expect(plan().open).toBe(false);
  otherProject.unmount();
  account.currentOrgId = "org-2";
  const otherOrg = show();
  expect(plan().open).toBe(false);
  otherOrg.unmount();
  account.currentOrgId = "org"; account.userId = "reader-2";
  const otherReader = show();
  expect(plan().open).toBe(false);
  otherReader.unmount();
  account.userId = "reader";
  show();
  expect(plan().open).toBe(true);
  fireEvent.keyDown(plan(), { key: "Escape" });
  await waitFor(() => expect(localStorage.length).toBe(0));
});

it("shows an unapplied chapter diff without modifying the report or sending any command", async () => {
  const base = runtimeFixture("report");
  await openReport({ proposal: { id: "review", version: base.version, action: "save", draft: {
    node: "report", value: { ...base.report!, sections: [{ ...base.report!.sections[0]!, body: "提议中的新结论" }] },
  } } });
  fireEvent.click(screen.getByText("对照修改"));
  const diff = screen.getByTestId("report-change-preview");
  expect(diff).toHaveTextContent("政策章节");
  expect(diff.querySelector("del")).toHaveTextContent(base.report!.sections[0]!.body);
  expect(diff.querySelector("ins")).toHaveTextContent("提议中的新结论");
  expect(screen.getByTestId("research-report-document")).not.toHaveTextContent("提议中的新结论");
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

it("breaks dense Chinese summaries without touching structured Markdown", () => {
  const prose = "政策与价格变化。".repeat(30);
  expect(readableSummary(prose)).toContain("。\n\n政策");
  expect(readableSummary("**" + prose + "**")).toBe("**" + prose + "**");
});
