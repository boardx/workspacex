"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";
import { failureTraceKey, isSettledFailureTrace } from "@/lib/chat-workbench/failure-trace-visibility";
import { ChevronRight, Loader2, Check, CheckCircle2, AlertCircle, Circle, Wrench, Sparkles } from "lucide-react";
import { useChatEntryLayout } from "@/components/chat/chat-entry-layout";
import { formatElapsed } from "@/components/plan-control/plan-run-progress";
import { cn } from "@/lib/utils";
import { RunProgressButterfly } from "@/components/chat/run-progress-butterfly";
import type { ExecutionEvent } from "@repo/contracts/execution-journal";
import { summarizeTraceActivity } from "@/lib/chat-workbench/trace-activity";
import { traceEntries, groupTraceRows, type TraceEntry } from "@/lib/chat-workbench/run-trace";
import { toolLabel, toolObject, isEmptyToolResult } from "@/lib/chat-workbench/tool-label";
import { toolUrl } from "@/lib/chat-workbench/external-url";
import { requestOpenInRightPanel } from "@/lib/chat-workbench/panel-document";
import { RunTraceLivePreview } from "./run-trace-live-preview";
import { planFromTrace, settlePlanTodos, actionsByPlanStep } from "@/lib/chat-workbench/trace-plan";
import { PlanStepActionList } from "@/components/chat/plan-step-action-list";
import { LivePlanContext } from "@/lib/chat-workbench/live-plan-context";
import { AgentPlanPanel } from "@/components/chat/agent-plan-panel";
import { SubtaskRunLivePanel } from "@/components/chat/subtask-run-live-panel";
import { RunTraceLiveStrip } from "@/components/chat/workbench/run-trace-live-strip";
import { MarkdownProseBlock } from "@/components/chat/markdown-prose";

type TraceTranslate = ReturnType<typeof useI18n>["t"];

function detail(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2) ?? "";
}
const skillStageLabels: Record<string, MessageKey> = {
  metadata_discovered: "chatTrace.metadata", body_read: "chatTrace.body",
  execution_started: "chatTrace.skillRunning", execution_succeeded: "chatTrace.skillSuccess", execution_failed: "chatTrace.skillFailed",
};
function groupLabel(stage: string, count: number, t: TraceTranslate): string {
  return stage === "metadata_discovered"
    ? t("chatTrace.discoveredCount", { count })
    : t("chatTrace.group", { stage: t(skillStageLabels[stage] ?? "chatTrace.activity"), count });
}
function runningStatusLabel(active: boolean, t: TraceTranslate, skill = false): string {
  return active ? (skill ? t("chatTrace.calling") : t("chatTrace.running")) : t("chatTrace.unfinished");
}
function eventLabel(entry: TraceEntry, active: boolean, t: TraceTranslate, locale: Locale): string {
  if (entry.activityStage) return `${entry.status === "running" && !active ? runningStatusLabel(active, t) : t(skillStageLabels[entry.activityStage] ?? "chatTrace.activity")} · ${entry.text}`;
  if (entry.kind === "skill") return `${entry.status === "failed" ? t("chatTrace.callFailed") : entry.status === "running" ? runningStatusLabel(active, t, true) : t("chatTrace.called")} · ${entry.text}`;
  /**
   * issue #3316 ② —— 这一行**必须说出调用的是哪件工具**。
   *
   * 此前这里是第二份工具名映射：四件工具各有一句动词短语，**其余一律落进
   * 「执行工具操作」这句通用话，`entry.text` 里的真名当场丢掉**。人类跑 pptx 生成时
   * 看到的一串「已执行工具操作」就是这么来的——名字一直在事件里（`tool_start.toolName`），
   * 展开一层也看得见，只有折叠行不说。
   *
   * 现在读 `lib/chat-workbench/tool-label` 那**唯一**一张表，未知工具回落到真名
   * （那条纪律见该文件），一个工具名都不再被抹掉。
   *
   * ⚠ 这只修「已经拿到的事实被抹平」这一半（#3316 ② 的 (c)）。一次工具调用在账本里
   * 至今**只有开始与结束两个时刻**，中间的真实进展从来没有被产生过——那是能力缺失，
   * 按 #3316 的要求另立 **#3322**，不夹带进这个 PR。
   */
  /**
   * 2026-09-16 人类实测（非技术用户）—— 光有工具名仍然是七行一模一样的「已执行 ·
   * 读取文件」。**读的是哪个文件**这件事实一直在 `args` 里，此前只以 JSON 原文出现在
   * 展开层。`toolObject`（`lib/chat-workbench/tool-label`，与工具卡共用的那一份）把它
   * 抽成一句人话接在后面；认不出参数时返回 `null`，这一行就退回原来的样子，**不编**。
   */
  const verb = `${entry.status === "failed" ? t("chatTrace.failed") : entry.status === "running" ? runningStatusLabel(active, t) : t("chatTrace.executed")} · ${toolLabel(entry.text, locale)}`;
  const object = toolObject(entry.text, entry.args);
  return object === null ? verb : `${verb} · ${object}`;
}
/** 成组折叠行的抬头：「读取文件 · 7 次」。工具名走同一张表，计数就是成员数。 */
function toolGroupLabel(tool: string, count: number, t: TraceTranslate, locale: Locale): string {
  return t("chatTrace.toolGroup", { tool: toolLabel(tool, locale), count });
}
/**
 * issue #3316 ①（2026-09-10 devapp 人类实测）—— 「正在执行工具操作」那一行的小动画是
 * **静态的**，展开后里面卡片的动画却在转。
 *
 * 根因不是 CSS 把折叠态停掉了，是**「这轮 run 还活着吗」这件事实被声明在两处**：
 *   · 折叠行的标题、计时器、蝴蝶读的是 `active` —— 由执行账本最后一条 `status` 事件定，
 *     是这个面板自己的权威。
 *   · 而这一步的 spinner 此前读的是 `running` prop = `props.isRunning && !final_message`，
 *     其中 `props.isRunning` 是 CopilotKit **逐条消息**的标志。面板挂在本轮**第一条**
 *     assistant 消息上（`resolveTraceAnchors`），长任务里正文早发完、工具还在跑，那条
 *     消息的 `isRunning` 就是 false。
 * 两个答案一分叉，最坏情况就是人类看到的那一幕：抬头写着「正在执行 · 历时 03:54」、
 * 计时器在跳，底下那枚 `<Loader2>` 却不带 `animate-spin` —— 一个**长得像 spinner 的
 * 静态图标**，把「还活着」讲成了「卡死了」。
 *
 * 修法是收敛成一份事实：这枚图标跟着 `active` 走。语义一个字没放宽——run 已经结束、
 * 这一步却还停在 running（真的没收到 tool_end）时，`active` 为 false，图标照旧静态，
 * aria-label 照旧是「未收到完成状态」。
 *
 * 门控：`e2e/chat-trace-collapsed-spinner-liveness.spec.ts`。它**不判 class、不判
 * aria-label**——那两种判据静态图标能轻松通过，在本缺陷下无法被证伪；它判
 * `getAnimations()` 的 `playState` + 隔 20 帧的 transform 两帧比对 + 命中测试。
 */
/** A disclosure never changes the lifetime of the event subscription. */
/**
 * 「原始地址」——这次调用打开的那一页，可点。
 *
 * 地址来自「模型写的工具参数」，正文那层 `rehype-sanitize` 管不到这条新路径，
 * 由 `externalHttpUrl` 只放行 http/https；判不过就**整行不画**，而不是画一条
 * 点了没用（或更糟：点了会执行 javascript:）的链接。
 */
function SourceUrlLine({ args }: { readonly args: unknown }): React.JSX.Element | null {
  const { t } = useI18n();
  const url = toolUrl(args);
  if (url === null) return null;
  return (
    <p className="min-w-0">
      <span className="mr-2 text-11 text-muted-foreground">{t("chatTrace.source")}</span>
      <a
        data-testid="run-trace-entry-source-url"
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="break-all text-11 text-primary underline underline-offset-2"
      >{url}</a>
    </p>
  );
}

/**
 * 短于这个长度的结果不给「在右栏打开」——一行输出搬进右栏只是多绕一步，
 * 而多一颗没用的按钮会让真正需要它的那几条淹掉。
 */
const RESULT_PANEL_MIN_CHARS = 200;

export function RunTracePanel({ runId, author, events, running = false, expanded: controlledExpanded, onExpandedChange, renderTool, failureScope, onRetryFailure, hidden: controlledHidden, onHiddenChange }: {
  author?: React.ReactNode;
  hidden?: boolean; onHiddenChange?: (key: string, hidden: boolean) => void; failureScope?: string; onRetryFailure?: () => void; runId: string; events: readonly ExecutionEvent[]; running?: boolean; expanded?: boolean; onExpandedChange?: (expanded: boolean) => void; renderTool?: (entry: TraceEntry) => React.ReactNode;
}): JSX.Element | null {
  const { locale, t } = useI18n();
  const mainChat = useChatEntryLayout() !== null;
  const [localExpanded, setLocalExpanded] = React.useState(false);
  const expanded = controlledExpanded ?? localExpanded;
  const setExpanded = onExpandedChange ?? setLocalExpanded;
  const storageKey = failureTraceKey(failureScope, runId, events);
  const [hiddenKey, setHiddenKey] = React.useState<string | null>(null);
  React.useEffect(() => {
    try { setHiddenKey(storageKey && localStorage.getItem(storageKey) === "1" ? storageKey : null); }
    catch { setHiddenKey(null); }
  }, [storageKey]);
  const hideFailure = (hide: boolean) => {
    setHiddenKey(hide ? storageKey : null);
    if (storageKey) onHiddenChange?.(storageKey, hide);
    if (!storageKey) return;
    try { if (hide) localStorage.setItem(storageKey, "1"); else localStorage.removeItem(storageKey); } catch { /* Storage may be disabled; current view still works. */ }
  };
  const id = React.useId();
  const entries = React.useMemo(() => traceEntries(events), [events]);
  const { available, skills, tools, direct } = React.useMemo(() => summarizeTraceActivity(events), [events]);
  const rows = React.useMemo(() => groupTraceRows(entries), [entries]);
  // 2026-09-30 计划只留消息流这一处：每一步点开看它做过的动作（原右栏「进度」页签的内容搬到这里）。
  const stepActions = React.useMemo(() => actionsByPlanStep(entries), [entries]);
  const [now, setNow] = React.useState(Date.now);
  const status = [...events].reverse().find((event) => event.kind === "status");
  const legacy = events.every((event) => event.source === "legacy");
  const active = !legacy && (status?.kind === "status" ? status.status === "running" : running);
  const finishedOk = !legacy && !active && status?.kind === "status" && status.status === "succeeded";
  const planTodos = React.useMemo(() => settlePlanTodos(planFromTrace(entries), finishedOk), [entries, finishedOk]);
  // 进行中：读底部面板那份账本（同一份数据），底部展开时让位（同一时刻只一份完整列表）。
  // 结束后：本轮自己的计划快照。见 `LivePlanContext` 头注。
  const livePlan = React.useContext(LivePlanContext);
  const shownTodos = active && livePlan.todos !== null ? [...livePlan.todos] : planTodos;
  const showPlanHere = shownTodos !== null && !(active && livePlan.todos !== null && livePlan.expanded);
  React.useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  if (!events.length) return null;
  /*
   * 2026-09-22 —— 「屏幕上有没有别的东西可读」= 这一轮有没有产出过正文。两种正文事件都算：
   * 流式增量与终稿。只判 `final_message` 不够——正文流到一半时它还没来，而那时屏幕上已经
   * 有字在长出来，再摆一块预览就是添乱。给下面折叠区**外面**那块最近几步预览用。
   */
  const hasAssistantText = events.some((event) => event.kind === "text_delta" || event.kind === "final_message");
  const started = events.find((event) => event.kind === "status" && event.status === "running") ?? events[0]!;
  const start = Date.parse(started.emittedAt);
  const end = active ? now : Date.parse(events[events.length - 1]!.emittedAt);
  const seconds = Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, Math.floor((end - start) / 1000)) : 0;
  const elapsed = mainChat
    ? formatElapsed(seconds * 1000, locale).replace(/(\d)(\p{Script=Han})/gu, "$1 $2 ").trim()
    : `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const label = legacy ? t("chatTrace.legacy") : status?.kind === "status" && status.status === "cancelled" ? t("chatTrace.stopped") : status?.kind === "status" && status.status === "failed" ? t("chatTrace.failed") : status?.kind === "status" && status.status === "paused" ? t("chatTrace.paused") : status?.kind === "status" && status.status === "awaiting_tool_permission" ? t("chatTrace.awaiting") : active ? t("chatTrace.running") : t("chatTrace.trace");
  const runFailed = status?.kind === "status" && status.status === "failed";
  const failed = entries.some((entry) => entry.status === "failed");
  const showFailureControls = isSettledFailureTrace(events);
  const hasSubtasks = entries.some((entry) => entry.kind === "tool" && entry.text === "spawn_async_task");
  /**
   * issue #3320 的活性文案（此刻在做什么 · 已完成 N 步）现在就画在**这一行的最前面**，
   * 所以本行不再自己重复一句「正在执行」——那正是人类实测里「工具调用的 2 个消息重复了」
   * 的那两句。`active` 期间恒定不变的事实（历时 / 计数 / 有没有失败过）留在后半段。
   */
  const compact = finishedOk && !active && !failed;
  const head = active ? null : failed ? `${label} · ${t("chatTrace.hasFailures")}` : label;
  const tail = [
    active && failed ? t("chatTrace.hasFailures") : null,
    t("chatTrace.timing", { elapsed }),
    tools > 0 ? t("chatTrace.toolCount", { count: tools }) : null,
    available > 0 ? t("chatTrace.available", { count: available }) : null,
    skills > 0 ? t("chatTrace.skillCount", { count: skills }) : null,
  ].filter(Boolean).join(" · ");
  if (showFailureControls && storageKey && (controlledHidden ?? (hiddenKey === storageKey))) return <div data-testid="run-trace-hidden" className="my-1 flex items-center gap-2 text-11 text-muted-foreground">
    <span>{t("chatTrace.hiddenFailure")}</span><button type="button" className="underline" onClick={() => hideFailure(false)}>{t("chatTrace.restoreFailure")}</button>
  </div>;
  // An active plan stays visible. Completed plans remain behind the existing disclosure.
  const plan = showPlanHere && shownTodos !== null && ((active && !showFailureControls) || expanded) ? (
    <div className={mainChat ? (active ? "border-b border-border-subtle" : "border-t border-border-subtle") : "mb-1.5"} data-testid="run-trace-plan">
      <AgentPlanPanel steps={[]} stateSnapshotTodos={shownTodos} inline={mainChat}
        renderStepDetail={(todo) => <PlanStepActionList todo={todo} actions={stepActions.get(todo.content.trim()) ?? []} openWhenActive={false} />} />
    </div>
  ) : null;
  const compactSummary = [
    mainChat && compact && planTodos?.length
      ? t("chatPlanControl.completedProgress", { completed: planTodos.length, total: planTodos.length })
      : null,
    t("chatTrace.durationOnly", { elapsed }),
  ].filter(Boolean).join(" · ");
  const disclosure = (
    <button type="button" title={t("chatTrace.region")} aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}
      data-testid="run-trace-toggle" className={cn(
        "flex w-full max-w-full items-center gap-2 rounded-control px-2 py-1.5 text-left transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        mainChat && "min-h-7 w-fit gap-1 px-1 py-1",
      )}>
      {/* issue #3320 的活性动画就是这一枚：`active` 期间恒在、恒动（`animate-butterfly-fly`），
          挂在折叠区外面，不吃 `expanded`。它是这一行唯一的活性信号——活性文案此前另起一行、
          另带一枚 `Loader2`，两处讲同一件事，见 `run-trace-live-strip.tsx` 头注。 */}
      {active ? <RunProgressButterfly /> : mainChat && compact && author ? (
        <span aria-hidden className="mr-1 h-1 w-1 shrink-0 rounded-full bg-border" />
      ) : mainChat && compact ? <CheckCircle2 aria-hidden className="h-4 w-4 shrink-0 text-success" /> : null}
      {/* 活性文案与恒定事实是一句话，中间只有一个「 · 」：所以这两段不吃外层的 gap-2，
          自己合成一个不带间距的行内组（分隔符前的空格用 \u00A0，免得被行盒首尾空白折掉）。 */}
      <span className="flex min-w-0 items-center">
        <RunTraceLiveStrip entries={entries} active={active} />
        <span className="min-w-0">{compact && !expanded ? compactSummary : head === null ? ` · ${tail}` : `${head} · ${tail}`}</span>
      </span>
      <ChevronRight aria-hidden className={`ml-auto h-3.5 w-3.5 shrink-0 transition-transform duration-fast ${expanded ? "rotate-90" : ""}`} />
    </button>
  );
  return <section data-testid="run-trace-panel" data-run-id={runId} className={cn(
    "min-w-0 text-muted-foreground",
    mainChat
      ? ["mb-2 mt-3 text-12 tabular-nums", plan && "rounded-container border border-border bg-card"]
      : ["my-3 text-13", compact ? "border-b border-border-subtle" : "rounded-card bg-card px-1 py-1 shadow-sm"],
  )}>
    {mainChat && active ? plan : null}
    {mainChat ? (
      <div className={cn("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1", plan && "px-3 py-2")}>
        {author}
        {disclosure}
      </div>
    ) : disclosure}
    {showFailureControls ? <div className="flex items-center gap-3 px-2 text-11">
      {runFailed && onRetryFailure ? <button type="button" className="underline" onClick={onRetryFailure}>{t("ui.retry")}</button> : null}
      {storageKey ? <button type="button" className="underline" title={t("chatTrace.hideFailureHint")} onClick={() => hideFailure(true)}>{t("chatTrace.hideFailure")}</button> : null}
    </div> : null}
    {/*
      折叠区「外面」——与活性条、后台任务面板同一条先例（见 `RunTraceLivePreview` 头注：
      改默认展开值的那一版被 `fullstack-smoke` 按设计拦下来了）。展开与否一个字没改；
      这块只在「还活着 + 这一轮还没有任何正文 + 已经 ≥2 个动作」时出现，正文一来就消失。
    */}
    {!mainChat || !active ? plan : null}
    {!expanded && !showPlanHere && <RunTraceLivePreview entries={entries} active={active} hasAssistantText={hasAssistantText} />}
    <div id={id} hidden={!expanded} role="region" aria-label={t("chatTrace.region")} data-testid="run-trace-body" className="mb-2 ml-4 border-l border-border-subtle pl-4">
      {direct && <p className="pt-2 text-13 text-foreground" data-testid="run-trace-direct">{t("chatTrace.direct")}</p>}
      <p data-testid="run-trace-counts" className="pt-1 text-12">
        {t("chatTrace.toolCount", { count: tools })} · {t("chatTrace.available", { count: available })} · {t("chatTrace.skillCount", { count: skills })}
      </p>
      <ol className="space-y-3 py-3">
        {rows.map((row) => row.kind === "tool-group"
          ? <li key={row.id} data-testid="run-trace-entry" data-kind="tool-group" data-status="succeeded" data-tool-name={row.tool} data-member-count={row.members.length}>
              {/* 2026-09-16：相邻同名工具折成一行（`groupTraceRows` 的 `tool-group`）。
                  成员一条不少地留在展开层里，每条带自己的对象短语（page-06.png），
                  这样「它到底读了哪几个文件」仍然一眼可查——折的是重复，不是事实。 */}
              <details className="min-w-0">
                <summary className="cursor-pointer rounded-control py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="inline-flex items-center gap-2">
                    <Wrench aria-hidden className="h-3.5 w-3.5" />
                    <span data-testid="chat-task-workbench-event-row">{toolGroupLabel(row.tool, row.members.length, t, locale)}</span>
                    <Check data-testid="run-trace-entry-status-icon" aria-label={t("chatTrace.toolComplete")} className="h-3 w-3" />
                  </span>
                </summary>
                <ul className="space-y-1 pl-4 pt-1">
                  {row.members.map((member) => <li key={member.id} data-testid="run-trace-group-member" data-status={member.status}>{toolObject(member.text, member.args) ?? toolLabel(member.text, locale)}</li>)}
                </ul>
              </details>
            </li>
          : row.kind === "skill-group"
          ? <li key={row.id} data-testid="run-trace-entry" data-kind="skill-group" data-status="observed" data-member-count={row.members.length}>
              <details className="min-w-0">
                <summary className="cursor-pointer rounded-control py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="inline-flex items-center gap-2">
                    <Sparkles aria-hidden className="h-3.5 w-3.5" />
                    <span data-testid="chat-task-workbench-event-row">{groupLabel(row.stage, row.members.length, t)}</span>
                    <Circle aria-label={t(row.stage === "metadata_discovered" ? "chatTrace.catalogueRead" : "chatTrace.observed")} className="h-3 w-3" />
                  </span>
                </summary>
                <ul className="space-y-1 pl-4 pt-1">
                  {row.members.map((member) => <li key={member.id} data-testid="run-trace-group-member" data-status={member.status}>{member.text}</li>)}
                </ul>
              </details>
            </li>
          : ((entry) => <li key={entry.id} data-testid="run-trace-entry" data-kind={entry.kind} data-status={entry.status} data-tool-name={entry.kind === "tool" ? entry.text : undefined}>
          {/* issue #3387 ② —— 进展摘要是**模型写的 markdown**（人类实测里原样显示了
              `### 2026 年上半年（H1）整体表现` 与 `- 加粗的「产量」`）。此前这里
              把它当纯文本塞进一个 `whitespace-pre-wrap` 的 div：`###` / `**` 全部字面
              显示。改走与 assistant 正文同一份 markdown 渲染（`MarkdownProse`：同一份 remark-gfm
              + rehype-sanitize 清洗），只换一个自己的 `data-testid`。
              ⚠ 执行过程里其它文本块一律不动：工具的「输入」/「结果」是 JSON，本来就该
              留在 `<pre>` 里原样显示，把它们也当 markdown 渲染是另一个 bug。 */}
          {entry.kind === "progress" ? <div className="break-words leading-relaxed"><span className="mr-2 text-11">{entry.source === "legacy" ? t("chatTrace.legacyProgress") : t("chatTrace.progress")}</span><MarkdownProseBlock text={entry.text} testId="run-trace-progress-markdown" /></div> :
            <details className="min-w-0">
              <summary className="cursor-pointer rounded-control py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="inline-flex items-center gap-2">
                  {entry.kind === "skill" ? <Sparkles aria-hidden className="h-3.5 w-3.5" /> : <Wrench aria-hidden className="h-3.5 w-3.5" />}
                  <span data-testid="chat-task-workbench-event-row">{eventLabel(entry, active, t, locale)}</span>
                  {entry.status === "observed" ? <Circle data-testid="run-trace-entry-status-icon" aria-label={t(entry.activityStage === "metadata_discovered" ? "chatTrace.catalogueRead" : "chatTrace.observed")} className="h-3 w-3" /> : entry.status === "running" ? <Loader2 data-testid="run-trace-entry-status-icon" aria-label={runningStatusLabel(active, t)} className={active ? "h-3 w-3 animate-spin" : "h-3 w-3"} /> : entry.status === "failed" ? <AlertCircle data-testid="run-trace-entry-status-icon" aria-label={t("chatTrace.failure")} className="h-3 w-3 text-destructive" /> : <Check data-testid="run-trace-entry-status-icon" aria-label={entry.activityStage ? t("chatTrace.success") : t("chatTrace.toolComplete")} className="h-3 w-3" />}
                </span>
                {/* issue #3322 —— 最近一条工具内进展，画在**折叠行上**。
                    用户的原话是「等了很久没有任何的细节」；把细节藏在 <details> 里等人
                    去展开，等于没有——他看到的仍然是一串「已执行 · execute」。
                    只画最新一条：这一行只有一行的位置，而进展本身就是节流采样。 */}
                {entry.progressText ? <span data-testid="run-trace-entry-progress" className="ml-2 truncate text-11 text-muted-foreground">{entry.progressText}</span> : null}
              </summary>
              {/* issue #3205 —— `mt-1.5` 不是留白偏好，是净空约束：全局 :focus-visible
                  （app/globals.css）是 ring-2 + ring-offset-2，焦点环画在 summary 盒子
                  外面 4px。此前这里净空为 0，那一圈描边整个落进下面卡片的矩形里，被卡片
                  不透明的 bg-card 后画盖掉——人类在 devapp 上看到的「fetch_url 卡片盖住
                  上面那一行」。几何门控见 e2e/chat-trace-disclosure-geometry.spec.ts。 */}
              <div className="mt-1.5 space-y-2 pl-4">
                {/* 2026-09-23 人类交办点名了「浏览网页」。此前 fetch_url / browser_navigate
                    抓回来的只剩正文文本：折叠行上只有域名（`toolObject` 刻意截到 host），
                    完整地址埋在「技术细节」里那段 JSON 的第二层折叠下，而且不可点——
                    用户想核对「这段结论是从哪一页来的」，得展开两层再用眼睛在 JSON 里找。
                    ⚠ 地址来自「模型写的工具参数」，正文那层 rehype-sanitize 管不到这条路径，
                    由 `externalHttpUrl` 只放行 http/https；判不过就不画链接（见该文件头注）。 */}
                <SourceUrlLine args={entry.args} />
                {entry.text === "task" && entry.progressText ? <p data-testid="run-trace-task-facts" className="whitespace-pre-wrap break-words">{entry.progressText}</p> : null}
                {entry.activityStage ? null : renderTool?.(entry)}
                {(entry.attemptIds?.length ?? 0) > 1 ? <p>{t("chatTrace.attempts", { count: entry.attemptIds!.length })}</p> : null}
                {/* 2026-09-16 人类实测（非技术用户）—— 展开后迎面是两块 JSON，外加一个
                    大写的 `null`。三条分流，事实一件不少：
                      · 结果等于什么都没有（isEmptyToolResult：null / 空串 / 空对象）⇒
                        写一句「这一步没有返回内容」。屏幕上的 `null` 对非技术用户不是
                        「空」，是「出错了」——而这一步其实是成功的（图标就是 ✓）。
                      · 结果是一段文字 ⇒ 照旧直接显示。那是人能读的内容，不是机器语法，
                        把它也藏起来就是拿「减少噪音」做借口删信息。
                      · 其余（对象/数组的 JSON）与输入一律收进「技术细节」这层折叠，
                        默认收起。输入的要点已经在折叠行上说成人话了（`toolObject`），
                        JSON 原文留给排障，不摆在第一屏。渐进式披露，不是删减。 */}
                {entry.result !== undefined && isEmptyToolResult(entry.result)
                  ? <p data-testid="run-trace-entry-empty-result">{t("chatTrace.empty")}</p> : null}
                {typeof entry.result === "string" && !isEmptyToolResult(entry.result)
                  ? <div>
                      <span>{t("chatTrace.result")}</span>
                      {/* 2026-09-23（R11）—— 人类原话「在右边可以打开结果，浏览网页」。
                          抓回来的网页正文在这个 max-h-64 的格子里是没法读的，更别说
                          边读边追问。给一条出口：送进右栏，跟产物共用同一条页签。
                          只对「够长」的结果给：一行输出搬进右栏纯属多绕一步。 */}
                      {entry.result.length >= RESULT_PANEL_MIN_CHARS ? (
                        <button
                          type="button"
                          data-testid="run-trace-entry-open-in-panel"
                          className="ml-2 rounded px-1 text-11 text-primary underline underline-offset-2 transition-colors duration-fast hover:bg-muted"
                          onClick={() => {
                            requestOpenInRightPanel({
                              id: entry.id,
                              title: eventLabel(entry, active, t, locale),
                              text: entry.result as string,
                              url: toolUrl(entry.args),
                            });
                          }}
                        >{t("chatTrace.open")}</button>
                      ) : null}
                      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-control bg-muted p-2 text-11">{entry.result}</pre>
                    </div> : null}
                {entry.args !== undefined || (entry.result !== undefined && typeof entry.result !== "string" && !isEmptyToolResult(entry.result))
                  ? <details data-testid="run-trace-entry-raw">
                      <summary className="cursor-pointer text-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t("chatTrace.technical")}</summary>
                      <div className="mt-1 space-y-2">
                        {entry.args !== undefined ? <div><span>{t("chatTrace.input")}</span><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-control bg-muted p-2 text-11">{detail(entry.args)}</pre></div> : null}
                        {entry.result !== undefined && typeof entry.result !== "string" && !isEmptyToolResult(entry.result) ? <div><span>{t("chatTrace.result")}</span><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-control bg-muted p-2 text-11">{detail(entry.result)}</pre></div> : null}
                      </div>
                    </details>
                  : null}
              </div>
            </details>}
        </li>)(row.entry))}
      </ol>
    </div>
    {/*
      issue #3100 D6 —— 后台任务面板挂在折叠区「之外」。
      它此前挂在 `run-trace-body` 里，而那个区块 `hidden={!expanded}`、默认收起：
      「有 N 个任务在后台运行」这条状态于是被埋在一次展开之后，用户不点开执行过程就
      永远看不到子任务在跑——面板自己已经是"默认摘要、点开看详情"的折叠树（见
      `SubtaskRunPanel`），再套一层折叠是两层折叠，不是渐进式披露。
      挂载条件并没有放宽：仍然要求这一轮真的调用过 `spawn_async_task`（`hasSubtasks`），
      且 `SubtaskRunLivePanel` 自己在后端查不到子任务行时返回 null。
    */}
    {hasSubtasks && ((active && !showFailureControls) || expanded) ? <SubtaskRunLivePanel parentRunId={runId} /> : null}
  </section>;
}
