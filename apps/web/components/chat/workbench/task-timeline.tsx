"use client";
import * as React from "react";
import { failureTraceKey, isSettledFailureTrace } from "@/lib/chat-workbench/failure-trace-visibility";
import { awaitingCanvasAnswer, hasCompletedCanvas } from "@/lib/chat-workbench/streamed-canvas";
import { LiveMessagesContext, useLiveMessages } from "@/lib/chat-workbench/tool-preamble";
import { MessageRunContext } from "@/lib/chat-workbench/trace-context";
import { CopilotChatMessageView, CopilotChatAssistantMessage, useRenderToolCall } from "@copilotkit/react-core/v2";
import { progressMessageIds, type TraceStore, type TraceEntry } from "@/lib/chat-workbench/run-trace";
import { V2AssistantMessage } from "@/components/chat/copilotkit-v2-assistant-message";
import { AgentIdentityRow } from "@/components/chat/copilotkit-v2-agent-identity";
import { useCopilotKitV2MessageActions } from "@/components/chat/copilotkit-v2-message-actions";
import { useChatEntryLayout } from "@/components/chat/chat-entry-layout";
import { RunInterjections } from "./run-interjections";
import { RunTracePanel } from "./run-trace-panel";
import { RunTraceCoveredContext, isDecisionTool, isInlineNoticeTool } from "@/lib/chat-workbench/trace-context";
import { JournalToolOutcomeContext } from "@/lib/chat-workbench/tool-outcome";

function ExecutionTool({ entry }: { entry: TraceEntry }): React.ReactNode {
  const render = useRenderToolCall();
  /*
   * issue #3204 ① —— 把执行日志的权威成败下发给工具卡。
   *
   * `useRenderToolCall` 只认「有没有 toolMessage」：有就一律发
   * `ToolCallStatus.Complete`（框架三态里没有失败态）。于是 `tool_end.ok === false`
   * 这件事在这条边界上被丢掉，卡片重新发明出一个"成功"，与外层折叠行读同一条
   * `entry.status` 得出的「执行工具操作失败」当场打架。
   * 收敛的办法不是让两处各自改对，是让内层不要再自己算：状态从这里下发，
   * `useToolCardStatus` 在拿得到它时一律以它为准。
   */
  return <JournalToolOutcomeContext.Provider value={entry.status}>{render({
    toolCall: { id: entry.id, type: "function", function: { name: entry.kind === "skill" ? "call_skill" : entry.text, arguments: JSON.stringify(entry.args ?? {}) } },
    toolMessage: entry.result === undefined ? undefined : { id: `${entry.id}:result`, role: "tool", toolCallId: entry.id, content: typeof entry.result === "string" ? entry.result : JSON.stringify(entry.result) ?? "" },
  })}</JournalToolOutcomeContext.Provider>;
}
const EMPTY_IDS: ReadonlySet<string> = new Set();
export const renderExecutionTool = (entry: TraceEntry) => {
  const toolName = entry.kind === "skill" ? "call_skill" : entry.text;
  // write_todos is already projected as the single durable plan ledger. Keep its
  // trace row, arguments and status for audit, but do not turn every journal
  // snapshot into another full plan card inside the expanded trace.
  // UIUX r4：行内提示（转交被拒）已画在消息里，执行轨迹里再画一份就是同一句话出现两次。
  return isDecisionTool(toolName) || isInlineNoticeTool(toolName) || toolName === "write_todos" ? null : <ExecutionTool entry={entry} />;
};
type TraceContext = { hiddenFailureKeys?: ReadonlySet<string>; setFailureHidden?: (key: string, hidden: boolean) => void; failureScope?: string; retryFailureRunId?: string | null; onRetryFailure?: () => void; events: TraceStore; messageRuns: Readonly<Record<string, string>>; toolCallMessageIds?: ReadonlySet<string>; resolvePersistedMessageId?: (messageId: string) => string | null; isSettledMessageId?: (messageId: string) => boolean; expanded?: Record<string, boolean>; toggle?: (runId: string, value: boolean) => void;
  /** issue #3399 ② —— 未被采纳的插话必须有一条真的能把它发出去的路径。 */
  onResendInterjection?: (text: string) => void;
  /** UB-45: persist painted body keys across child re-mounts during live streaming. */
  paintedBodiesRef?: React.MutableRefObject<Set<string>>;
};
const TraceContext = React.createContext<TraceContext & { anchors?: Readonly<Record<string, string>> }>({ events: {}, messageRuns: {} });
/**
 * 每个 run 的执行轨迹面板挂在哪条消息下——**唯一**一份事实。
 *
 * 以前这条事实被声明了两次：`TraceAssistant` 自己用 `props.messages.find(...)` 算一次
 * 决定「我要不要画面板」，`TaskTimeline` 底部又用 `displayed` 算一次决定「fallback 槽
 * 要不要画」。两处算法看着等价，实际会分叉——`props.messages` 经过
 * `MemoizedAssistantMessage` 的 `React.memo`，可能是**旧数组**；长线程里被选中的锚点
 * 还可能落在虚拟化窗口之外**根本没渲染**。两边一分叉就是最坏情况：inline 不画、
 * fallback 又被抑制，用户一个面板都看不到（issue #3168 引入的 D2 回归）。
 *
 * 现在只算一次、从 context 下发，`displayed` 就是 `Object.keys(anchors)`。
 *
 * `toolCallMessageIds` = `@ag-ui/client` 为不带 `parentMessageId` 的 `TOOL_CALL_START`
 * 新造的合成气泡（见 `use-run-trace.ts`）。它们**绑**到 run（D1 需要，否则定制卡片
 * 掉回 legacy 分组），但**不当锚点**：它们排在本轮回答正文前面，会把面板从回答上方
 * 拽到用户提问正下方。
 */
export function resolveTraceAnchors(
  messages: readonly { id: string; role?: string }[] | undefined,
  messageRuns: Readonly<Record<string, string>>,
  toolCallMessageIds: ReadonlySet<string>,
): Record<string, string> {
  const anchors: Record<string, string> = {};
  for (const message of messages ?? []) {
    if (message.role !== "assistant" || toolCallMessageIds.has(message.id)) continue;
    const runId = messageRuns[message.id];
    if (runId && anchors[runId] === undefined) anchors[runId] = message.id;
  }
  return anchors;
}
function isSubstantiveStreamedContent(content: unknown): boolean {
  if (typeof content !== "string") return false;
  const trimmed = content.trim();
  if (trimmed.length >= 160) return true;
  if (trimmed.includes("\n\n")) return true;
  if (/^#{1,6}\s/m.test(trimmed)) return true;
  return false;
}

function TraceAuthor({ runId }: { runId: string }) {
  const actions = useCopilotKitV2MessageActions();
  return <AgentIdentityRow agentId={actions?.agentId} runId={runId} />;
}

function TraceAssistant(props: React.ComponentProps<typeof CopilotChatAssistantMessage>): JSX.Element {
  const { hiddenFailureKeys, setFailureHidden, failureScope, retryFailureRunId, onRetryFailure, events, messageRuns, anchors, expanded, toggle, onResendInterjection, resolvePersistedMessageId, isSettledMessageId, paintedBodiesRef } = React.useContext(TraceContext);
  const runId = messageRuns[props.message.id];
  const trace = runId ? events[runId] : undefined;
  const failureKey = runId && trace ? failureTraceKey(failureScope, runId, trace) : null;
  const hiddenFailure = Boolean(failureKey && hiddenFailureKeys?.has(failureKey) && trace && isSettledFailureTrace(trace));
  // 锚点从 context 读（永远是最新的一份），不再从可能被 memo 冻住的 `props.messages` 里重算。
  const isAnchor = runId !== undefined && anchors?.[runId] === props.message.id;
  // A journal poll can discover a tool boundary while the live wire is still streaming.
  // Preserve a body already painted for this bubble until the run settles (UB-45).
  // Short single-line progress notes still collapse once final_message arrives;
  // substantive multi-paragraph / heading content stays visible throughout streaming so
  // earlier sections never vanish mid-stream and suddenly reappear at RUN_FINISHED.
  const localPaintedBody = React.useRef<string | null>(null);
  const bodyKey = JSON.stringify([runId, props.message.id]);
  const wasPainted = paintedBodiesRef?.current.has(bodyKey) || localPaintedBody.current === bodyKey;
  const hasFinalMessage = Boolean(trace?.some((event) => event.kind === "final_message"));
  // 同一轮的轨迹锚点和终稿可能是两条不同的消息。用 run 的公开正文事件判定，
  // 让这两条消息共同使用一个身份头，工具确认卡没有正文时仍按原来的规则显示。
  const identityInTrace = useChatEntryLayout() !== null && Boolean(runId && anchors?.[runId]
    && (hasFinalMessage || trace?.some((event) => event.kind === "text_delta" && event.delta.trim())));
  const awaitingFinalIdentity = props.isRunning && !hasFinalMessage;
  const liveMessages = useLiveMessages(props.messages);
  const progress = trace && progressMessageIds(trace, resolvePersistedMessageId).has(props.message.id);
  const canvas = React.useMemo(() => progress && hasCompletedCanvas(props.message.content),
    [progress, props.message.content]);
  // TEXT_MESSAGE_END settles a segment even when the run later resumes via REST.
  // Only the assembled answer retires those canvas segments, including settled ones.
  const preserveLiveStreamedBody = canvas && trace
    ? awaitingCanvasAnswer(trace, liveMessages, messageRuns, resolvePersistedMessageId)
    : isSettledMessageId?.(props.message.id) || (props.isRunning && wasPainted
      && (awaitingFinalIdentity || isSubstantiveStreamedContent(props.message.content)));
  const hideProgress = progress && !preserveLiveStreamedBody;
  React.useLayoutEffect(() => {
    if (!hideProgress && typeof props.message.content === "string" && props.message.content.length > 0) {
      localPaintedBody.current = bodyKey;
      paintedBodiesRef?.current.add(bodyKey);
    }
  }, [bodyKey, hideProgress, paintedBodiesRef, props.message.content]);
  return <>
    {runId && trace?.length && isAnchor ? <RunTracePanel
      author={identityInTrace ? <TraceAuthor runId={runId} /> : null}
      hidden={hiddenFailure} onHiddenChange={setFailureHidden} failureScope={failureScope}
      onRetryFailure={retryFailureRunId === runId ? onRetryFailure : undefined}
      runId={runId} events={trace} renderTool={renderExecutionTool} running={props.isRunning && !hasFinalMessage}
      expanded={expanded?.[runId] ?? false} onExpandedChange={(value) => toggle?.(runId, value)} /> : null}
    {trace && isAnchor && !hiddenFailure ? <RunInterjections events={trace} readHistory={runId ? expanded?.[runId] : false} onResend={onResendInterjection} /> : null}
    {!hiddenFailure ? <MessageRunContext.Provider value={runId ?? null}><RunTraceCoveredContext.Provider value={Boolean(trace?.length)}><V2AssistantMessage {...props} identityInTrace={identityInTrace} message={
      hideProgress
        ? { ...props.message, content: "" }
        : props.message
    } /></RunTraceCoveredContext.Provider></MessageRunContext.Provider> : null}
  </>;
}
const TraceAssistantSlot = Object.assign(TraceAssistant, CopilotChatAssistantMessage);
export function TaskTimeline({ failureScope, retryFailureRunId, onRetryFailure, events, messageRuns, toolCallMessageIds = EMPTY_IDS, resolvePersistedMessageId, isSettledMessageId, onResendInterjection, ...props }: React.ComponentProps<typeof CopilotChatMessageView> & TraceContext): JSX.Element {
  const [hiddenFailureKeys, setHiddenFailureKeys] = React.useState<ReadonlySet<string>>(new Set());
  React.useEffect(() => {
    const hidden = new Set<string>();
    for (const [runId, trace] of Object.entries(events)) {
      const key = failureTraceKey(failureScope, runId, trace);
      try { if (key && localStorage.getItem(key) === "1") hidden.add(key); } catch { /* Browser storage is optional. */ }
    }
    setHiddenFailureKeys(hidden);
  }, [events, failureScope]);
  const setFailureHidden = React.useCallback((key: string, hidden: boolean) => {
    setHiddenFailureKeys((previous) => {
      const next = new Set(previous);
      if (hidden) next.add(key); else next.delete(key);
      return next;
    });
  }, []);
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});
  const toggle = React.useCallback((runId: string, state: boolean) => setExpanded((previous) => ({ ...previous, [runId]: state })), []);
  const paintedBodiesRef = React.useRef<Set<string>>(new Set());
  const anchors = React.useMemo(() => resolveTraceAnchors(props.messages, messageRuns, toolCallMessageIds), [props.messages, messageRuns, toolCallMessageIds]);
  const value = React.useMemo(() => ({ hiddenFailureKeys, setFailureHidden, failureScope, retryFailureRunId, onRetryFailure, events, messageRuns, anchors, expanded, toggle, onResendInterjection, resolvePersistedMessageId, isSettledMessageId, paintedBodiesRef }), [hiddenFailureKeys, setFailureHidden, failureScope, retryFailureRunId, onRetryFailure, events, messageRuns, anchors, expanded, toggle, onResendInterjection, resolvePersistedMessageId, isSettledMessageId]);
  // 同一份事实的另一面：有锚点的 run 由 inline 槽画，没锚点的才由 fallback 槽画。
  const displayed = new Set(Object.keys(anchors));
  return <TraceContext.Provider value={value}>
    <LiveMessagesContext.Provider value={props.messages ?? null}><CopilotChatMessageView {...props} assistantMessage={TraceAssistantSlot} /></LiveMessagesContext.Provider>
    {Object.entries(events).filter(([runId]) => !displayed.has(runId)).map(([runId, trace]) =>
      <React.Fragment key={runId}>{!(isSettledFailureTrace(trace) && hiddenFailureKeys.has(failureTraceKey(failureScope, runId, trace) ?? "")) ? <RunInterjections events={trace} readHistory={runId ? expanded?.[runId] : false} onResend={onResendInterjection} /> : null}<RunTracePanel hidden={hiddenFailureKeys.has(failureTraceKey(failureScope, runId, trace) ?? "")} onHiddenChange={setFailureHidden} failureScope={failureScope} onRetryFailure={retryFailureRunId === runId ? onRetryFailure : undefined} runId={runId} events={trace} renderTool={renderExecutionTool} running={props.isRunning && !trace.some((event) => event.kind === "final_message")} expanded={expanded?.[runId] ?? false} onExpandedChange={(value) => toggle?.(runId, value)} /></React.Fragment>)}
  </TraceContext.Provider>;
}
