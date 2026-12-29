import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ExecutionEvent } from "@repo/contracts/execution-journal";
import { RunTracePanel } from "@/components/chat/workbench/run-trace-panel";
vi.mock("@/components/chat/subtask-run-live-panel", () => ({
  SubtaskRunLivePanel: ({ parentRunId }: { parentRunId: string | null }) => <div data-testid="subtask-live">{parentRunId}</div>,
}));
const base = { runId: "run-1", emittedAt: "2026-09-07T00:00:00Z" };
const start: ExecutionEvent = { ...base, seq: 1, kind: "tool_start", toolCallId: "tool-1", toolName: "search", args: { query: "资料" } };
describe("run trace disclosure", () => {
  it("collapses even one tool by default and retains user expansion as streaming updates arrive", () => {
    const { rerender } = render(<RunTracePanel runId="run-1" events={[start]} running />);
    const toggle = screen.getByTestId("run-trace-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("copilotkit-v2-thinking-mark")).toHaveClass("animate-butterfly-fly", "motion-reduce:animate-none");
    expect(screen.getByTestId("run-trace-body")).not.toBeVisible();
    expect(toggle).toHaveAttribute("aria-controls", screen.getByTestId("run-trace-body").id);
    fireEvent.click(toggle);
    const end: ExecutionEvent = { ...base, seq: 2, kind: "tool_end", toolCallId: "tool-1", toolName: "search", result: "done", ok: true };
    rerender(<RunTracePanel runId="run-1" events={[start, end]} />);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("run-trace-entry")).toHaveAttribute("data-status", "succeeded");
    expect(screen.getByText("done")).not.toBeVisible();
    /*
     * issue #3316 ② —— 这一行必须说出**调用的是哪件工具**。
     * 原断言写的是反面（`not.toHaveTextContent("search")`），把「已执行工具操作」这句
     * 通用话钉成了规格。人类跑 pptx 生成时看到的一串同样的「已执行工具操作」就是它：
     * 事件里一直带着 `toolName`，只有折叠行不说。名字没有隐私顾虑——它在展开层的
     * 工具卡标题上本来就逐字印着（`copilotkit-v2-tool-generic`）。
     */
    // 2026-09-16：折叠行在工具名后面再说一句「对这个对象做的」（`toolObject`）——
    // 人类实测里七行一模一样的「已执行 · read_file」缺的就是这半句。
    expect(screen.getByTestId("chat-task-workbench-event-row")).toHaveTextContent("已执行 · search · 资料");
    expect(screen.getByTestId("run-trace-entry")).toHaveAttribute("data-tool-name", "search");
    fireEvent.click(screen.getByText("已执行 · search · 资料"));
    expect(screen.getByText("done")).toBeVisible();
  });
  it("UIUX r5：本轮 succeeded 后消息流计划卡与脚注一致（3/3），失败时保持原样", () => {
    const todos = [{ content: "a", status: "completed" }, { content: "b", status: "in_progress" }, { content: "c", status: "pending" }];
    const plan: ExecutionEvent = { ...base, seq: 1, kind: "tool_start", toolCallId: "t-plan", toolName: "write_todos", args: { todos } };
    const planEnd: ExecutionEvent = { ...base, seq: 2, kind: "tool_end", toolCallId: "t-plan", toolName: "write_todos", result: "ok", ok: true };
    const done: ExecutionEvent = { ...base, seq: 3, kind: "status", status: "succeeded" };
    const { unmount } = render(<RunTracePanel runId="run-1" events={[plan, planEnd, done]} />);
    const completed = screen.getByTestId("run-trace-toggle");
    expect(completed).toHaveTextContent("用时");
    expect(screen.queryByTestId("agent-plan-panel")).toBeNull();
    fireEvent.click(completed);
    expect(screen.getByTestId("agent-plan-panel")).toHaveAttribute("data-plan-done", "3");
    unmount();
    render(<RunTracePanel runId="run-1" events={[plan, planEnd, { ...done, status: "failed" }]} />);
    expect(screen.queryByTestId("agent-plan-panel")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("run-trace-toggle"));
    expect(screen.getByTestId("agent-plan-panel")).toHaveAttribute("data-plan-done", "1");
  });
  it("mounts durable subtask projection only when the journal recorded a dispatch", () => {
    const spawn: ExecutionEvent = { ...base, seq: 1, kind: "tool_start", toolCallId: "tool-sub", toolName: "spawn_async_task", args: { description: "检索资料" } };
    render(<RunTracePanel runId="run-1" events={[spawn]} running />);
    /*
     * issue #3100 D6 —— 「有子任务在后台跑」这件事**不许**被埋在执行过程的折叠区里。
     * 面板此前挂在 `run-trace-body` 内，而那个区块默认 `hidden`：TW-P0-7③ 要断言的
     * 「子 Agent 节点默认是收起的摘要态」在真实浏览器里根本不可见，用户不点开执行
     * 过程就看不到后台任务。这两行就是那道闸的会红断言——把面板挪回折叠区内，
     * 第二行立刻红。
     */
    expect(screen.getByTestId("run-trace-body")).not.toBeVisible();
    expect(screen.getByTestId("subtask-live")).toBeVisible();
    expect(screen.getByTestId("subtask-live")).toHaveTextContent("run-1");
    fireEvent.click(screen.getByTestId("run-trace-toggle"));
    expect(screen.getByTestId("chat-task-workbench-event-row")).toHaveTextContent("正在执行 · 派发后台任务");
  });

  it("keeps the subtask projection unmounted when no dispatch was recorded", () => {
    render(<RunTracePanel runId="run-1" events={[start]} />);
    // 反面：挂载条件没有被放宽成"总是挂"——没派发过就一个都不挂。
    expect(screen.queryByTestId("subtask-live")).toBeNull();
  });
  it("shows a status-only disclosure and uses durable pause timestamps without a running spinner", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-07T00:00:20Z"));
    const statusEvents: ExecutionEvent[] = [
      { ...base, seq: 0, kind: "status", status: "running" },
      { ...base, seq: 1, emittedAt: "2026-09-07T00:00:04Z", kind: "status", status: "paused" },
    ];
    const { container } = render(<RunTracePanel runId="run-1" events={statusEvents} running />);
    expect(screen.getByTestId("run-trace-toggle")).toHaveTextContent("已暂停 · 历时 00:04");
    expect(container.querySelector(".animate-spin")).toBeNull();
    expect(screen.queryByTestId("copilotkit-v2-thinking-mark")).toBeNull();
    vi.useRealTimers();
  });

  it("labels legacy text as historical public content and never invents a live run", () => {
    const events: ExecutionEvent[] = [{ ...base, source: "legacy", seq: 0, kind: "text_delta", messageId: "legacy-text", delta: "旧公开记录" }];
    const { container } = render(<RunTracePanel runId="run-1" events={events} running />);
    expect(screen.getByTestId("run-trace-toggle")).toHaveTextContent("历史执行记录");
    expect(container.querySelector(".animate-spin")).toBeNull();
    fireEvent.click(screen.getByTestId("run-trace-toggle"));
    expect(screen.getByText("历史公开记录")).toBeVisible();
    expect(screen.getByText("旧公开记录")).toBeVisible();
  });


  /*
   * issue #3218 —— 首轮真的发生了 20 次 metadata_discovered，事实流如实记录是对的；
   * 平铺 20 行给用户看不是。这一条断言的是**结构事实**（顶层条目数、分组条目的
   * data-kind），不是截图字节数、不是元素存在与否——#3213 之前那种「PNG 体积比」
   * 判据既抓不到想抓的、又会被 1–2px 噪声打红。
   * 反证：把 `groupTraceRows` 换回 `entries.map(...)` 平铺，第一行立刻从 1 变 20。
   */
  it("collapses a burst of skill discoveries into one expandable row without dropping a single fact", () => {
    const names = Array.from({ length: 20 }, (_, index) => `skill-${index}`);
    const events: ExecutionEvent[] = names.map((name, index) => ({
      ...base, seq: index + 1, kind: "skill_activity" as const,
      fact: {
        contractVersion: 1 as const, stage: "metadata_discovered" as const, factId: `fact-${index}`,
        skillId: `id-${index}`, skillStableName: name, skillVersion: "1.0.0", packageDigest: "a".repeat(64),
      },
    }));
    render(<RunTracePanel runId="run-1" events={events} />);
    fireEvent.click(screen.getByTestId("run-trace-toggle"));
    // ① 顶层只有一条，不是 20 条。
    expect(screen.getAllByTestId("run-trace-entry")).toHaveLength(1);
    expect(screen.getByTestId("run-trace-entry")).toHaveAttribute("data-kind", "skill-group");
    expect(screen.getByTestId("chat-task-workbench-event-row")).toHaveTextContent("已发现 20 个技能");
    // ② 20 条事实一条不少，只是收在展开层里。
    const members = screen.getAllByTestId("run-trace-group-member");
    expect(members).toHaveLength(20);
    expect(members.map((node) => node.textContent)).toEqual(names);
    expect(members[0]).not.toBeVisible();
    fireEvent.click(screen.getByText("已发现 20 个技能"));
    expect(screen.getAllByTestId("run-trace-group-member")[0]).toBeVisible();
    // ③ 顶部摘要仍数事实（20），不数分组行——计数与明细同一来源。
    expect(screen.getByTestId("run-trace-toggle")).toHaveTextContent("可用技能 20 个");
    expect(screen.getByTestId("run-trace-toggle")).not.toHaveTextContent("实际调用");
    expect(screen.getByTestId("run-trace-counts")).toHaveTextContent("技能实际调用 0 次");
    expect(screen.getByLabelText("已读取技能目录")).toBeInTheDocument();
  });

  it("never groups a lone discovery into a group row", () => {
    const events: ExecutionEvent[] = [{
      ...base, seq: 1, kind: "skill_activity",
      fact: {
        contractVersion: 1 as const, stage: "metadata_discovered" as const, factId: "fact-solo",
        skillId: "id-solo", skillStableName: "solo", skillVersion: "1.0.0", packageDigest: "b".repeat(64),
      },
    }];
    render(<RunTracePanel runId="run-1" events={events} />);
    fireEvent.click(screen.getByTestId("run-trace-toggle"));
    expect(screen.getByTestId("run-trace-entry")).toHaveAttribute("data-kind", "skill");
    expect(screen.getByTestId("chat-task-workbench-event-row")).toHaveTextContent("发现技能元数据 · solo");
  });

});


it("keeps the inline plan without a duplicate recent-actions list, and retains expandable execution details", () => {
  const events: ExecutionEvent[] = [
    { ...base, seq: 1, kind: "status", status: "running" },
    { ...base, seq: 2, kind: "tool_start", toolCallId: "plan", toolName: "write_todos", args: { todos: [{ content: "生成报告", status: "in_progress" }] } },
    { ...base, seq: 3, kind: "tool_end", toolCallId: "plan", toolName: "write_todos", result: "ok", ok: true },
    { ...base, seq: 4, kind: "tool_start", toolCallId: "read", toolName: "read_file", args: { path: "guide.md" } },
  ];
  render(<RunTracePanel runId="run-1" events={events} />);
  expect(screen.getByTestId("run-trace-plan")).toBeVisible();
  expect(screen.queryByTestId("run-trace-live-preview")).toBeNull();
  fireEvent.click(screen.getByTestId("run-trace-toggle"));
  expect(screen.getByTestId("run-trace-body")).toBeVisible();
  expect(screen.getAllByTestId("run-trace-entry")).toHaveLength(2);
});

it("does not infer direct answers from incomplete traces, or count a tool and its matching skill fact twice", () => {
  const begin: ExecutionEvent = { ...base, kind: "status", status: "running", seq: 1 };
  const text: ExecutionEvent = { ...base, kind: "text_delta", messageId: "reply", delta: "42", seq: 2 };
  const done: ExecutionEvent = { ...base, kind: "status", status: "succeeded", seq: 3 };
  const { rerender } = render(<RunTracePanel runId="run-1" events={[begin, text, done]} expanded />);
  expect(screen.getByTestId("run-trace-direct")).toBeVisible();
  expect(screen.getByTestId("run-trace-toggle")).not.toHaveTextContent("工具 0 次");
  expect(screen.getByTestId("run-trace-counts")).toHaveTextContent("工具 0 次");
  rerender(<RunTracePanel runId="run-1" events={[text, done]} expanded />);
  expect(screen.queryByTestId("run-trace-direct")).toBeNull();
  const call: ExecutionEvent = { ...base, kind: "tool_start", seq: 2, toolName: "call_skill", toolCallId: "id", args: {} };
  const fact: ExecutionEvent = { ...base, kind: "skill_activity", seq: 3, fact: {
    stage: "execution_started", skillId: "s", skillVersion: "1", skillStableName: "demo", contractVersion: 1,
    factId: "start", toolCallId: "id", packageDigest: "a".repeat(64),
  } };
  rerender(<RunTracePanel runId="run-1" events={[begin, call, fact]} expanded />);
  expect(screen.getByTestId("run-trace-counts")).toHaveTextContent("技能实际调用 1 次");
  expect(screen.queryByTestId("run-trace-direct")).toBeNull();
});
