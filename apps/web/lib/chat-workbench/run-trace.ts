import type { ExecutionEvent } from "@repo/contracts/execution-journal";

export type TraceStore = Readonly<Record<string, readonly ExecutionEvent[]>>;
export type TraceEntry = {
  id: string; messageId?: string; kind: "progress" | "tool" | "skill" | "skill-gap"; text: string;
  status: "observed" | "running" | "succeeded" | "failed"; source?: "legacy"; args?: unknown; result?: unknown;
  activityStage?: string; attemptIds?: string[];
  /**
   * issue #3322 —— 这次工具调用**最近一条**中间进展。只留最新一条，不是一个日志列表：
   * 折叠行只有一行的位置，而进展本身是节流采样，攒着旧的没有意义。
   */
  progressText?: string;
};
/** The server sequence is the identity, including during replay after reconnect. */
export function reduceTrace(store: TraceStore, events: readonly ExecutionEvent[]): TraceStore {
  if (!events.length) return store;
  const grouped = new Map<string, ExecutionEvent[]>();
  for (const event of events) {
    const batch = grouped.get(event.runId) ?? [];
    batch.push(event); grouped.set(event.runId, batch);
  }
  let next: Record<string, readonly ExecutionEvent[]> | undefined;
  for (const [runId, incoming] of grouped) {
    const prior = store[runId] ?? [];
    const hasCurrent = prior.some((event) => event.source !== "legacy") || incoming.some((event) => event.source !== "legacy");
    const existing = hasCurrent ? prior.filter((event) => event.source !== "legacy") : prior;
    const batch = hasCurrent ? incoming.filter((event) => event.source !== "legacy") : incoming;
    const known = new Set(existing.map((event) => event.seq));
    const added = batch.filter((event) => {
      if (known.has(event.seq)) return false;
      known.add(event.seq); return true;
    });
    if (!added.length && existing.length === prior.length) continue;
    next ??= { ...store };
    const ordered = added.every((event, index) => index === 0 || event.seq > added[index - 1]!.seq);
    next[runId] = ordered && (!added.length || !existing.length || added[0]!.seq > existing.at(-1)!.seq)
      ? [...existing, ...added] : [...existing, ...added].sort((a, b) => a.seq - b.seq);
  }
  return next ?? store;
}
/** A tool boundary confirms that earlier public text was progress, not the answer. */
export function progressMessageIds(
  events: readonly ExecutionEvent[],
  resolvePersisted: (messageId: string) => string | null = () => null,
): Set<string> {
  const seen = new Set<string>();
  const progress = new Set<string>();
  const finalIds = new Set(events.filter((event) => event.kind === "final_message").map((event) => event.messageId));
  for (const event of events) {
    if (event.kind === "text_delta") seen.add(event.messageId);
    if (event.kind === "tool_start") for (const id of seen) progress.add(id);
    if (event.kind === "final_message") progress.delete(event.messageId);
  }
  for (const id of progress) {
    const persistedId = resolvePersisted(id);
    // A non-self alias only exists after chat_message_id proved that the complete streamed
    // body was persisted. The journal tail can arrive a frame later than that wire event,
    // so the alias itself is sufficient finality evidence for this live projection.
    if (persistedId !== null && (persistedId !== id || finalIds.has(persistedId))) progress.delete(id);
  }
  return progress;
}
export function traceEntries(events: readonly ExecutionEvent[]): TraceEntry[] {
  const progressIds = progressMessageIds(events);
  const entries: TraceEntry[] = [];
  const tools = new Map<string, TraceEntry>();
  const skillExecutions = new Map<string, TraceEntry>();
  for (const event of events) {
    if (event.kind === "final_message" || event.kind === "status" || event.kind === "interjection") continue;
    /*
     * 2026-09-22 —— 缺页标记必须在下面那个 `else` 之前被认掉，理由与 #3322 的 `tool_progress`
     * 完全相同：那个 `else` 是写给 `tool_end` 的、读 `event.ok`，缺页事件掉进去会被读成
     * `ok: undefined` ⇒ 在界面上变成一条失败的工具调用。它不是工具调用，也不是失败。
     */
    if (event.kind === "skill_activity_gap") {
      entries.push({
        id: `skill-gap:${String(event.seq)}`, kind: "skill-gap", text: event.note, status: "observed",
        attemptIds: event.attemptId ? [event.attemptId] : [],
      });
      continue;
    }
    if (event.kind === "skill_activity") {
      const fact = event.fact;
      const toolCallId = "toolCallId" in fact ? fact.toolCallId : undefined;
      const readPath = "readPath" in fact ? fact.readPath : undefined;
      const errorCode = "errorCode" in fact ? fact.errorCode : undefined;
      const handoff = fact.stage === "model_handoff_used" ? fact.predecessor : undefined;
      const execution = Boolean(toolCallId) && !handoff;
      const key = execution ? `skill:${fact.skillId}:${fact.skillVersion}:${toolCallId}` : `skill-fact:${fact.factId}`;
      const next: TraceEntry = {
        id: key, kind: "skill", text: handoff
          ? `${handoff.skillStableName} → ${fact.skillStableName}${handoff.inputField ? ` · ${handoff.inputField}` : ""}`
          : fact.skillStableName, activityStage: fact.stage,
        status: fact.stage === "execution_succeeded" ? "succeeded" : fact.stage === "execution_failed" ? "failed" : fact.stage === "execution_started" ? "running" : "observed",
        args: { skillId: fact.skillId, version: fact.skillVersion, packageDigest: fact.packageDigest, ...(readPath ? { readPath } : {}), ...(toolCallId ? { toolCallId } : {}), ...(handoff ? { predecessor: handoff } : {}) },
        ...(errorCode ? { result: { errorCode } } : {}),
        attemptIds: event.attemptId ? [event.attemptId] : [],
      };
      const previous = skillExecutions.get(key);
      if (previous) {
        const attempts = [...new Set([...(previous.attemptIds ?? []), ...(next.attemptIds ?? [])])];
        // A delayed started fact cannot undo an observed execution result.
        if (previous.status === "running" || next.status !== "running") Object.assign(previous, next);
        previous.attemptIds = attempts;
      } else { entries.push(next); skillExecutions.set(key, next); }
      continue;
    }
    if (event.kind === "text_delta") {
      if (event.source !== "legacy" && !progressIds.has(event.messageId)) continue;
      const previous = entries.at(-1);
      const id = `text:${event.messageId}`;
      if (previous?.messageId === event.messageId && previous.kind === "progress") previous.text += event.delta;
      else entries.push({ id: `${id}:${event.seq}`, messageId: event.messageId, kind: "progress", text: event.delta, status: "succeeded", source: event.source });
      continue;
    }
    const toolKey = event.sourceToolCallId ? `tool:${event.runId}:${event.sourceToolCallId}` : `${event.attemptId ?? ""}:${event.toolCallId}`;
    /*
     * issue #3322 —— 进展事件必须**先于**下面那个 `else` 被认掉。
     *
     * ⚠ 那个 `else` 是写给 `tool_end` 的：它读 `event.ok`。工具内进展没有 `ok`，掉进去
     * 会被读成 `undefined` ⇒ 整行当场变成"失败"——一条纯展示信号把一次正在正常推进的
     * 工具调用显示成红的。所以这一支不是可选的锦上添花，是新增事件种类之后的必需分支。
     */
    if (event.kind === "tool_progress") {
      const entry = tools.get(toolKey);
      if (entry) entry.progressText = event.message;
      continue;
    }
    if (event.kind === "tool_start") {
      const previous = tools.get(toolKey);
      if (previous) {
        previous.attemptIds = [...new Set([...(previous.attemptIds ?? []), ...(event.attemptId ? [event.attemptId] : [])])];
        continue;
      }
      const args = event.args as { skill_stable_name?: unknown } | null;
      const skill = event.toolName === "call_skill";
      const entry: TraceEntry = {
        id: toolKey, kind: skill ? "skill" : "tool",
        // issue #3063 -- 展示名优先（run 侧写下的 `skillDisplayName` 快照），缺席才回显
        // `stable_name`：#3058 之后身份字段是合规 slug，中文名 skill 显示成 `skill-xxxxxxxx`。
        text: skill
          ? event.skillDisplayName ?? (typeof args?.skill_stable_name === "string" ? args.skill_stable_name : event.toolName)
          : event.toolName,
        status: "running", args: event.args, attemptIds: event.attemptId ? [event.attemptId] : [],
      };
      tools.set(toolKey, entry);
      entries.push(entry);
    } else {
      const entry = tools.get(toolKey);
      if (entry) { entry.status = event.ok ? "succeeded" : "failed"; entry.result = event.result; entry.attemptIds = [...new Set([...(entry.attemptIds ?? []), ...(event.attemptId ? [event.attemptId] : [])])]; }
      else { const completed: TraceEntry = { id: toolKey, kind: "tool", text: event.toolName, status: event.ok ? "succeeded" : "failed", result: event.result }; entries.push(completed); tools.set(toolKey, completed); }
    }
  }
  return entries;
}

export type TraceRow =
  | { kind: "entry"; id: string; entry: TraceEntry }
  | { kind: "skill-group"; id: string; stage: string; members: readonly TraceEntry[] }
  /**
   * 2026-09-16 人类实测（非技术用户）—— 展开后是**七行一模一样**的
   * 「已执行 · read_file ✓」。同 `skill-group` 的既有纪律：呈现层折叠，**不是**事实层
   * 去重，成员一条不少地留在展开层里，顶部「工具 N 次」也照旧数事实条目。
   */
  | { kind: "tool-group"; id: string; tool: string; members: readonly TraceEntry[] };
/**
 * issue #3218 —— 呈现层折叠，**不是**事实层去重。
 *
 * 首轮一次问答真的会发生 20 次 `metadata_discovered`（组织内可见技能的全量发现），
 * 事实流如实记录每一条是对的；把 20 行平铺给用户看不是。这里把**相邻的**同阶段
 * 发现事实归成一行可展开的条目，成员一条不少地留在展开层里。
 *
 * 计数只有一处：面板顶部的「技能活动 N 项」仍然数 `traceEntries` 的事实条目，
 * 不数分组行——分组是从同一个 `entries` 派生出来的视图，不是第二份事实源。
 */
const GROUPED_STAGES = new Set(["metadata_discovered"]);
/**
 * 相邻的同名工具调用可不可以折成一行。
 *
 * ⚠ **只折已经安定且成功/已观察到的**：还在跑的（`running`）、失败的（`failed`）、
 *   带着工具内进展文字的（`progressText`，issue #3322 特意画在折叠行上），都必须保持
 *   独立一行。把一次失败折进「读取文件 · 7 次」这种行里，等于把用户唯一需要看见的
 *   那一条藏起来——那是本次折叠要避免的反面，不是它的副作用。
 */
function toolGroupable(entry: TraceEntry): boolean {
  return entry.kind === "tool"
    && (entry.status === "succeeded" || entry.status === "observed")
    && entry.progressText === undefined;
}
export function groupTraceRows(entries: readonly TraceEntry[]): TraceRow[] {
  const rows: TraceRow[] = [];
  for (const entry of entries) {
    const groupable = entry.kind === "skill" && entry.activityStage !== undefined && GROUPED_STAGES.has(entry.activityStage);
    const previous = rows.at(-1);
    if (groupable && previous?.kind === "skill-group" && previous.stage === entry.activityStage) {
      rows[rows.length - 1] = { ...previous, members: [...previous.members, entry] };
      continue;
    }
    if (groupable && previous?.kind === "entry" && previous.entry.kind === "skill" && previous.entry.activityStage === entry.activityStage) {
      rows[rows.length - 1] = { kind: "skill-group", id: `group:${previous.entry.id}`, stage: entry.activityStage!, members: [previous.entry, entry] };
      continue;
    }
    if (toolGroupable(entry)) {
      if (previous?.kind === "tool-group" && previous.tool === entry.text) {
        rows[rows.length - 1] = { ...previous, members: [...previous.members, entry] };
        continue;
      }
      if (previous?.kind === "entry" && previous.entry.text === entry.text && toolGroupable(previous.entry)) {
        rows[rows.length - 1] = { kind: "tool-group", id: `tool-group:${previous.entry.id}`, tool: entry.text, members: [previous.entry, entry] };
        continue;
      }
    }
    rows.push({ kind: "entry", id: entry.id, entry });
  }
  return rows;
}
