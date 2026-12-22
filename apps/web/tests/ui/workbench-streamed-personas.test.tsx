import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import type { ExecutionEvent } from "@repo/contracts/execution-journal";
import { CopilotKit } from "@copilotkit/react-core/v2";
import { TaskTimeline } from "@/components/chat/workbench/task-timeline";

const cssPath = vi.hoisted(() => require.resolve("@copilotkit/react-core/v2/styles.css"));
vi.mock(cssPath, () => ({}));

const base = { runId: "run", emittedAt: "2026-12-22T11:00:00Z" };
const cards = ["退役冠军", "普通爱好者", "成长型职场人"].map((name, i) => ({
  id: "persona-" + i, role: "assistant" as const,
  content: [i === 1 ? "```persona" : "```canvas\n模板: persona", "姓名: " + name, "## 用户描述", "- " + name, "```"].join("\n"),
}));
const final = { id: "answer", role: "assistant" as const, content: cards.map(c => c.content).join("\n\n") };
const surfaces = () => screen.queryAllByTestId("chat-canvas-fabric-surface");
const tool = (name: string) => ({ id: "tool", type: "function" as const, function: { name, arguments: "{}" } });
type Bubble = typeof final & { toolCalls?: ReturnType<typeof tool>[] };

function view(messages: Bubble[], trace: ExecutionEvent[], running: boolean, resumed = false) {
  return <CopilotKit runtimeUrl="/api/copilotkit" useSingleEndpoint={false}>
    <TaskTimeline messages={messages} isRunning={running}
      isSettledMessageId={id => resumed && id === cards[0]!.id}
      resolvePersistedMessageId={id => resumed && id === final.id ? id : null}
      messageRuns={Object.fromEntries(messages.map(m => [m.id, base.runId]))}
      events={{ run: [...trace] }} />
  </CopilotKit>;
}

describe("画像画布在工具步骤之间持续可见 (#8594)", () => {
  it.each([true, false])("逐张更新计划，最终正文接管前不丢失、接管后不重复 (实时连接 %s)", async running => {
    const trace: ExecutionEvent[] = [];
    const { rerender } = render(view([], trace, running));
    const shown: HTMLElement[] = [];
    for (const [i, card] of cards.entries()) {
      const messages = cards.slice(0, i + 1);
      trace.push({ ...base, seq: trace.length, kind: "text_delta", messageId: card.id, delta: card.content });
      rerender(view(messages, trace, running));
      await waitFor(() => expect(surfaces()).toHaveLength(i + 1));
      shown.push(surfaces()[i]!);
      const plan = { ...base, toolName: "write_todos", toolCallId: "plan-" + i };
      trace.push({ ...plan, seq: trace.length, kind: "tool_start", args: {} });
      rerender(view(messages, trace, running));
      shown.forEach((surface, j) => expect(surfaces()[j]).toBe(surface));
      trace.push({ ...plan, seq: trace.length, kind: "tool_end", result: "ok", ok: true });
    }
    // A journal page can announce the final ID before the actual answer reaches the UI.
    trace.push({ ...base, seq: trace.length, kind: "final_message", messageId: final.id });
    rerender(view(cards, trace, running));
    expect(surfaces()).toHaveLength(3);
    await waitFor(() => expect(screen.queryAllByTestId("chat-canvas-loading")).toHaveLength(0));
    rerender(view([...cards, final], trace, false));
    expect(screen.queryAllByTestId("chat-canvas-loading")).toHaveLength(0);
    await waitFor(() => expect(surfaces()).toHaveLength(3));
    expect(screen.getAllByTestId("chat-ai-markdown").filter(el => el.querySelector("canvas"))).toHaveLength(1);
  });

  it("冷恢复收到完整画布和计划后，保留到正式消息接管，失败时不复活草稿", async () => {
    const trace: ExecutionEvent[] = cards.flatMap<ExecutionEvent>((card, i) => [
      { ...base, seq: i * 2, kind: "text_delta", messageId: card.id, delta: card.content },
      { ...base, seq: i * 2 + 1, kind: "tool_start", toolName: "write_todos", toolCallId: "t" + i, args: {} },
    ]);
    const summary = { ...final, id: "summary", content: "共三类用户" };
    trace.push({ ...base, seq: 6, kind: "text_delta", messageId: summary.id, delta: summary.content },
      { ...base, seq: 7, kind: "final_message", messageId: summary.id });
    const { rerender } = render(view([...cards, summary], trace, false));
    await waitFor(() => expect(surfaces()).toHaveLength(3));
    rerender(view([...cards, summary], [...trace, { ...base, seq: 8, kind: "status", status: "failed" }], false));
    expect(surfaces()).toHaveLength(0);
  });

  it("实时流结束第一段后转为轮询，仅在合并回复实际到达时替换已结束的段落", async () => {
    const card = cards[0]!;
    const trace: ExecutionEvent[] = [
      { ...base, seq: 0, kind: "text_delta", messageId: card.id, delta: card.content },
      { ...base, seq: 1, kind: "tool_start", toolName: "write_todos", toolCallId: "plan", args: {} },
      { ...base, seq: 2, kind: "final_message", messageId: "summary" },
      { ...base, seq: 3, kind: "status", status: "succeeded" },
    ];
    const { rerender } = render(view([card], trace, false, true));
    const surface = await screen.findByTestId("chat-canvas-fabric-surface");
    rerender(view([card, final], trace, false, true));
    expect(surface).not.toBeInTheDocument();
    await waitFor(() => expect(surfaces()).toHaveLength(3));
  });

  it("同一气泡新增工具调用时保留完整画布，仍折叠普通旁白和无效围栏", async () => {
    const card = cards[0]!;
    const trace: ExecutionEvent[] = [{ ...base, seq: 0, kind: "text_delta", messageId: card.id, delta: card.content }];
    const { rerender } = render(view([card], trace, true));
    const surface = await screen.findByTestId("chat-canvas-fabric-surface");
    const withTool = { ...card, toolCalls: [tool("read_file")] };
    rerender(view([withTool], trace, true));
    expect(surfaces()[0]).toBe(surface);
    rerender(view([{ ...withTool, content: "正在读取文件\n```canvas\n无效\n```" }], trace, true));
    expect(screen.queryByTestId("chat-ai-markdown")).toBeNull();
  });
});
