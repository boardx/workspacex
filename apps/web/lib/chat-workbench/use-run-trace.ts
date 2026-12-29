"use client";
import * as React from "react";
import type { AbstractAgent } from "@ag-ui/client";
import { dispositionOf } from "@repo/contracts/agui-run-error";
import { AGUI_EXECUTION_EVENT_NAME, parseExecutionEvent } from "@repo/contracts/execution-journal";
import { ApiError } from "@/lib/api-client";
import type { ExecutionEvent } from "@repo/contracts/execution-journal";
import { trackTurnTiming } from "./turn-timing";
import { readExecutionPage } from "./execution-events-api";
import { reduceTrace, type TraceStore } from "./run-trace";
export interface LiveRunSignal { readonly generation: number; readonly event: Extract<ExecutionEvent, { kind: "status" }> | null }

export function useRunTrace(agent: AbstractAgent, threadId: string | null) {
  const [events, setEvents] = React.useState<TraceStore>({});
  const storeRef = React.useRef<TraceStore>({});
  const ingest = React.useCallback((incoming: readonly ExecutionEvent[]) => {
    const next = reduceTrace(storeRef.current, incoming);
    storeRef.current = next;
    setEvents(next);
    return next;
  }, []);
  const [messageRuns, setMessageRuns] = React.useState<Record<string, string>>({});
  /** Ids of the assistant bubbles `@ag-ui/client` mints for a `TOOL_CALL_START` that carries no
   * `parentMessageId` — the bubble's id *is* the `toolCallId`. They are bound to their run like any
   * other message, but they must never become the run trace panel's anchor: see the note on
   * `onToolCallStartEvent` below. */
  const [toolCallMessageIds, setToolCallMessageIds] = React.useState<ReadonlySet<string>>(() => new Set());
  const timing = React.useRef<ReturnType<typeof trackTurnTiming> | null>(null);
  const startTiming = React.useCallback((submitted: number) => {
    timing.current = trackTurnTiming(submitted);
    timing.current.dispatch();
  }, []);
  const currentRun = React.useRef<string | null>(null);
  const liveStatus = React.useRef<LiveRunSignal["event"]>(null);
  const streamGeneration = React.useRef(0);
  const [, refreshLiveIdentity] = React.useReducer((revision: number) => revision + 1, 0);
  /** Message ids whose run was not yet known when their first event arrived.
   * `currentRun` is established by the durable execution events, and a tool call
   * or text message can start before the first of them lands on the wire. Without
   * this buffer that message never gets bound to its run, so `TraceAssistant`
   * treats it as legacy and renders the tool-calls group *in addition to* the
   * durable run trace — the same call shown to the user twice (#3137). */
  const unbound = React.useRef<string[]>([]);
  const acceptedRunEpoch = React.useRef(0);
  const previousThread = React.useRef(threadId);
  const generation = React.useRef(0);
  const controllers = React.useRef(new Set<AbortController>());
  const cancelHydration = React.useCallback(() => {
    generation.current += 1;
    for (const controller of controllers.current) controller.abort();
    controllers.current.clear();
  }, []);
  const reset = React.useCallback(() => {
    cancelHydration();
    timing.current = null;
    currentRun.current = null;
    liveStatus.current = null;
    streamGeneration.current += 1;
    storeRef.current = {};
    setEvents({});
    setMessageRuns({});
    setToolCallMessageIds(new Set());
    unbound.current = [];
  }, [cancelHydration]);
  React.useEffect(() => {
    const resolvedInPlace = previousThread.current === null && threadId !== null && currentRun.current !== null;
    previousThread.current = threadId;
    if (resolvedInPlace) return;
    reset();
    return cancelHydration;
  }, [agent, threadId, reset, cancelHydration]);
  const bind = React.useCallback((messageId: string) => {
    const runId = currentRun.current;
    if (runId) setMessageRuns((previous) => ({ ...previous, [messageId]: runId }));
    else if (!unbound.current.includes(messageId)) unbound.current.push(messageId);
  }, []);
  React.useEffect(() => {
    const { unsubscribe } = agent.subscribe({
      onRunStartedEvent: () => { currentRun.current = null; liveStatus.current = null; streamGeneration.current += 1; unbound.current = []; refreshLiveIdentity(); },
      onCustomEvent: ({ event }) => {
        if (event.name !== AGUI_EXECUTION_EVENT_NAME) return;
        const parsed = parseExecutionEvent(event.value);
        if (!parsed) return;
        timing.current?.event(parsed);
        if (currentRun.current !== parsed.runId) { currentRun.current = parsed.runId; liveStatus.current = null; refreshLiveIdentity(); }
        if (parsed.kind === "status") { liveStatus.current = parsed; refreshLiveIdentity(); }
        if (unbound.current.length) {
          const pending = unbound.current;
          unbound.current = [];
          setMessageRuns((previous) => ({ ...previous, ...Object.fromEntries(pending.map((messageId) => [messageId, parsed.runId])) }));
        }
        if (parsed.kind === "status" && parsed.status === "running") acceptedRunEpoch.current += 1;
        if (parsed.kind === "text_delta") setMessageRuns((previous) => ({ ...previous, [parsed.messageId]: parsed.runId }));
        ingest([parsed]);
      },
      /*
       * issue #3137 的**真正**形态（本仓 wire 实测，见 `.copilotkit-v2-tool-rendering/
       * wire-known-limitation-3-evidence.txt`）：本仓服务端 `copilotkit-agui.controller.ts`
       * 的 `writeToolCallStep` 发出的 `TOOL_CALL_START` **从来不带 `parentMessageId`**
       * ——那个字段在该文件的 `AguiEvent` 联合类型里逐字不存在。
       *
       * `@ag-ui/client` 收到不带 `parentMessageId` 的 `TOOL_CALL_START` 时，会**新造**一条
       * assistant 消息，并把 **`toolCallId` 本身当作这条消息的 id**（0.0.57 的 `applyEvents`：
       * `{ id: toolCallId, role: "assistant", toolCalls: [] }`）。于是旧代码那句
       * `if (!event.parentMessageId) return;` 让 `bind` 在本仓**一次都没被调用过**——
       * 这条合成消息永远进不了 `messageRuns`，`TraceAssistant` 把它当 legacy，
       * 于是同一次工具调用被渲染两份：一份在 `copilotkit-v2-tool-calls-group` 里、
       * 一份在 `run-trace-panel` 里，而定制卡片挂在**前者**下面。
       * DA-19c（矩阵 D1）在 CI 上稳定红的逐字错误就是这个：
       * 「定制卡片不在任何 run-trace-panel 里（legacy 工具调用分组祖先 1 个）」。
       *
       * ⚠ 为什么单测没拦住：`tests/ui/workbench-trace-acceptance.test.tsx` 三条用例都
       * **手喂** `parentMessageId`——替身说的是上游不说的方言。本次同时把夹具改成 wire 的
       * 真实形状（只有 `toolCallId`），并保留一条带 `parentMessageId` 的用例覆盖
       * 「上游哪天开始发它」的情形。
       */
      onToolCallStartEvent: ({ event }) => {
        /*
         * D2 回归（#3168 引入）：绑是对的，**当锚点**是错的。
         * `parentMessageId` 缺席时绑的是 `@ag-ui/client` **新造**的那条气泡
         * （id 就是 `toolCallId`）。它在 `agent.messages` 里的位置远早于本轮回答正文
         * ——`execution-journal-relay.ts` 的 `finish()` 会用
         * `assistant_message_replaced` 把已流出的正文气泡撤回、再追加到**队尾**，
         * 于是「第一条绑到本 run 的 assistant 消息」从队尾的回答正文变成了队首的
         * 合成工具气泡。`TaskTimeline` 正是拿这一条当执行轨迹面板的锚点，面板因此
         * 从回答上方跳到用户提问正下方；线程一长（e2e 「项目」档带历史）锚点落在
         * 虚拟化窗口之外不再绘制，而抑制 fallback 槽的 `displayed` 仍然算得到这个 run
         * ⇒ 两条渲染路径同时熄火，整页一个 `run-trace-panel` 都不剩。
         *
         * 所以这里把「合成气泡」的身份**如实记下来**（不靠形状猜），交给
         * `TaskTimeline` 把它排除在锚点候选之外：绑定照旧（D1 要的是这条气泡被
         * `messageRuns` 覆盖，好让 legacy 分组消失、定制卡片落进面板），锚点回到
         * 本轮真实的回答气泡上——也就是 #3168 之前的位置。
         */
        if (event.parentMessageId) { bind(event.parentMessageId); return; }
        setToolCallMessageIds((previous) => previous.has(event.toolCallId) ? previous : new Set(previous).add(event.toolCallId));
        bind(event.toolCallId);
      },
      onTextMessageContentEvent: ({ event }) => { timing.current?.first(event.delta, currentRun.current); },
      onRunFinishedEvent: () => { timing.current = null; },
      onTextMessageStartEvent: ({ event }) => { bind(event.messageId); },
      onRunErrorEvent: ({ event }) => {
        if (dispositionOf(event.code) !== "settled") return;
        const settledEvents: ExecutionEvent[] = [];
        const emittedAt = new Date().toISOString();
        const candidateRunIds = new Set<string>();
        if (currentRun.current) candidateRunIds.add(currentRun.current);
        for (const [runId, runEvents] of Object.entries(storeRef.current)) {
          const lastStatus = [...runEvents].reverse().find((item) => item.kind === "status");
          if (lastStatus?.kind === "status" && lastStatus.status === "running") {
            candidateRunIds.add(runId);
          }
        }
        for (const runId of candidateRunIds) {
          const prior = storeRef.current[runId] ?? [];
          const lastStatus = [...prior].reverse().find((item) => item.kind === "status");
          if (lastStatus?.kind === "status" && lastStatus.status !== "running") continue;
          const nextSeq = prior.reduce((max, item) => Math.max(max, item.seq), -1) + 1;
          const terminal: Extract<ExecutionEvent, { kind: "status" }> = {
            kind: "status",
            status: "failed",
            runId,
            seq: nextSeq,
            emittedAt,
          };
          settledEvents.push(terminal);
          if (currentRun.current === runId) {
            liveStatus.current = terminal;
          }
        }
        if (settledEvents.length > 0) {
          ingest(settledEvents);
          refreshLiveIdentity();
        }
      },
    });
    return unsubscribe;
  }, [agent, bind, ingest]);
  const hydrate = React.useCallback(async (messages: readonly { id: string; agentRunId?: string | null }[], bearer?: string, cached?: readonly ExecutionEvent[]) => {
    const token = generation.current;
    const pairs = messages.filter((message) => message.agentRunId).map((message) => [message.id, message.agentRunId!] as const);
    setMessageRuns((previous) => ({ ...previous, ...Object.fromEntries(pairs) }));
    if (cached) {
      ingest(cached);
      return cached;
    }
    const restored: ExecutionEvent[] = [];
    const controller = new AbortController();
    controllers.current.add(controller);
    const pending = [...new Set(pairs.map(([, runId]) => runId))];
    const failures: unknown[] = [];
    const worker = async () => {
      while (pending.length && !controller.signal.aborted) {
        const runId = pending.shift()!;
        let afterSeq = -1;
        try {
          while (!controller.signal.aborted) {
            const result = await readExecutionPage(runId, afterSeq, bearer, controller.signal);
            if (generation.current !== token) return;
            const parsed = result.events;
            restored.push(...parsed);
            if (result.nextSeq === null || result.nextSeq <= afterSeq) break;
            afterSeq = result.nextSeq;
          }
        } catch (error) {
          if (!controller.signal.aborted && !(error instanceof ApiError && error.status === 404)) failures.push(error);
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(3, pending.length) }, worker));
      if (generation.current !== token || controller.signal.aborted) return [];
      ingest(restored);
      if (failures.length) throw failures[0];
      return restored;
    } finally { controllers.current.delete(controller); }

  }, [ingest]);
  const append = React.useCallback((incoming: readonly ExecutionEvent[]) => {
    const next = ingest(incoming);
    const deltas = incoming.filter((event) => event.kind === "text_delta");
    setMessageRuns((previous) => ({ ...previous, ...Object.fromEntries(deltas.map((event) => [event.messageId, event.runId])) }));
    if (agent.isRunning || !deltas.length) return;
    const messages = [...agent.messages];
    let changed = false;
    for (const id of new Set(deltas.map((event) => event.messageId))) {
      const runId = deltas.find((event) => event.messageId === id)!.runId;
      const content = (next[runId] ?? []).filter((event) => event.kind === "text_delta" && event.messageId === id)
        .map((event) => event.kind === "text_delta" ? event.delta : "").join("");
      const index = messages.findIndex((message) => message.id === id);
      if (index < 0) {
        if (content !== "") { messages.push({ id, role: "assistant", content }); changed = true; }
      } else if (messages[index]?.role === "assistant") {
        const visible = String(messages[index]!.content ?? "");
        // Tail reads can stop between pages. They may extend a visible prefix, but an empty,
        // shorter or divergent partial projection must never erase already rendered bytes.
        if (content !== visible && content !== "" && (visible === "" || content.startsWith(visible))) {
          messages[index] = { ...messages[index]!, role: "assistant", content };
          changed = true;
        }
      }
    }
    if (changed) agent.setMessages(messages);
  }, [agent, ingest]);
  const bindMessages = React.useCallback((messages: readonly { id: string; agentRunId?: string | null }[]) => {
    setMessageRuns((previous) => ({ ...previous, ...Object.fromEntries(messages.filter((message) => message.agentRunId).map((message) => [message.id, message.agentRunId!])) }));
  }, []);
  return { startTiming, events, messageRuns, toolCallMessageIds, hydrate, reset, acceptedRunEpoch, append, bindMessages, liveRunId: currentRun.current,
    liveSignal: { generation: streamGeneration.current, event: liveStatus.current } as LiveRunSignal };
}
