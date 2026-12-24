import { listMessages } from "@/lib/live-chat";
import { findPendingRunId } from "@/lib/agent-run";

/**
 * 2026-08-30（引用文件规模纪律拆分）—— 本文件从 `copilotkit-v2-panel.tsx` 拆出，
 * 只是搬家：`readAllPersistedMessages` 是一个纯模块函数（只依赖 `listMessages`/
 * `findPendingRunId`，不闭包依赖 `CopilotKitV2PanelBody` 的任何内部状态），天然
 * 可独立成文件。原文件当时已过 2000 行的业务源文件规模上限（AGENTS.md 硬约束）。
 * 行为逐字节未变，唯一改动是文件边界与 import 路径。
 *
 * 一条线程**已落库**消息的最小投影（`chat_messages` 行 → CopilotKit 消息形状）。
 *
 * ⚠ `id` 是 **`chat_messages.id`**，不是 `agent.messages` 里流式产生的 AG-UI 消息 id。
 *   两者是原文件头注早就记录过的两个独立命名空间；任何要把消息 id 交回后端的操作
 *   （issue #2053 CK-P6「生成用户画像」的锚点 `messageId` 就是一个）**只能**用这一份，
 *   拿流式 id 去调只会做出一个「点了才报错」的假按钮。
 */
export type PersistedMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  /**
   * `chat_messages.author_id`——issue #2694 修复新增投影：「生成用户画像」建议
   * chip 用它判断这条线程是否已经落库过一份画像产物（`authorId ===
   * chat.PERSONA_SUMMARY_AUTHOR_ID`，见 `copilotkit-v2-panel-body.tsx` 的
   * `personaAlreadyGenerated`），不是新开一条读路径——`listMessages` 本来就在
   * `DurableMessage` 里带这个字段，此前只是没有投影出来。
   */
  authorId: string;
  agentRunId?: string | null;
  /**
   * `chat_messages.client_message_id`——issue（重复用户气泡修复）新增投影：乐观插入
   * 时前端用它当 `agent.messages` 的临时 id（`copilotkit-v2-panel-body.tsx` 的
   * `send()`），服务端落库后真正的主键是另一个（`randomUUID()`，见
   * `message-roundtrip.ts`）。两者是**不同命名空间**——`id` 字段的头注早就说过——
   * 但按 `id` 做的去重（挂载 hydration 的 `live.length > 0` 分支、`handleRunRestored`）
   * 因此认不出"这条持久化消息就是刚才那条乐观消息"，把同一句用户话在
   * `agent.messages` 里插成两条。投影出 `clientMessageId` 之后，那两处去重才能把
   * 两个 id 都算进"已经在场"，不再重复插入。
   */
  clientMessageId: string | null;
  /**
   * CK-P3（issue #2054）—— 这条消息能不能调 `rateMessage`。
   *
   * 「id 是真实主键」只是服务端三道门里的第一道；第三道
   * （`ratings.resolveForMessage`）要从 `agent_runs` 取归因，人自己说的话没有 agent
   * 可归因、早于 `chat_messages.agent_run_id` 的历史消息同样归不了因，两种都 404。
   * 判据只在这里（`listMessages` 的投影里）看得到——上面那三个字段进了
   * `agent.setMessages` 之后就没有 `agentRunId` 了——所以就地投影出来，
   * 而不是让调用方为了这一个布尔值再读一遍库。
   */
  rateable: boolean;
};

/**
 * 把一条线程的持久化消息**读完**（不是读一页就算数）。
 *
 * `listMessages` 契约（R9）要求调用方分页，单页上限 100；这里跑到 `nextCursor === null`
 * 为止。抽成模块级函数是因为它现在有多个调用方（挂载时的历史灌回、CK-P6 画像的
 * 锚点/结果消息读取、run 恢复后的重读），而"怎么把一条线程读完"必须只有一份写法。
 *
 * session-switch task-state-loss fix —— 同时把 `pendingRunId` 投影出来：最新一条
 * 带 `agentRunId` 的人类消息若还没有回复，说明这个 run 挂载时可能仍未写回终态
 * （见 `findPendingRunId` 文件头）。与 `rateable` 同理，只在这里算一遍，不为它
 * 再单独读一次库——`listMessages` 分页返回的原始 `agentRunId`/`replyToMessageId`
 * 过了这一层投影成 `PersistedMessage` 之后就不再带出去了。
 */
export async function readAllPersistedMessages(
  threadId: string,
  bearer: string | undefined,
): Promise<{ messages: PersistedMessage[]; pendingRunId: string | null }> {
  const collected: PersistedMessage[] = [];
  const rawForPendingRunLookup: {
    id: string;
    authorKind: "human" | "agent";
    agentRunId: string | null;
    replyToMessageId: string | null;
  }[] = [];
  let cursor: string | undefined;
  const seenCursors = new Set<string>();
  let epoch: number | undefined;
  for (;;) {
    const result = await listMessages(threadId, { cursor, limit: 100 }, bearer);
    if (cursor && result.privacyEpoch !== epoch) {
      throw new Error("对话可见范围已更新，请重新读取。");
    }
    epoch = result.privacyEpoch;
    for (const m of result.messages) {
      collected.push({
        id: m.id,
        role: m.authorKind === "human" ? "user" : "assistant",
        content: m.text,
        authorId: m.authorId,
        agentRunId: m.agentRunId,
        clientMessageId: m.clientMessageId,
        rateable: m.authorKind !== "human" && m.agentRunId !== null,
      });
      rawForPendingRunLookup.push({
        id: m.id,
        authorKind: m.authorKind,
        agentRunId: m.agentRunId,
        replyToMessageId: m.replyToMessageId,
      });
    }
    if (result.nextCursor === null) break;
    if (seenCursors.has(result.nextCursor)) throw new Error("Message history returned a repeated cursor");
    seenCursors.add(result.nextCursor);
    cursor = result.nextCursor;
  }
  return { messages: collected, pendingRunId: findPendingRunId(rawForPendingRunLookup) };
}

/**
 * 线程最近一次回复的数字人（UIUX r4：刷新后 composer 芯片退回「能力：自动匹配」，而消息身份行仍是
 * 产品经理）。agent 写回的消息 `authorId === agent_id`（见 pg-agent-run-repository 写回 SQL），
 * 取最后一条 assistant 消息的作者作为该线程的已选数字人；排除系统作者（如画像摘要）。
 */
export function lastRespondingAgentId(
  messages: readonly Pick<PersistedMessage, "role" | "authorId">[],
  excludeAuthorIds: readonly string[] = [],
): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i]!;
    // copilot_stream.rs 用这个系统作者保存本地回复。它没有数字人档案，不能用来加载角色技能。
    if (m.authorId === "workspacex-assistant") continue;
    if (m.role === "assistant" && m.authorId && !excludeAuthorIds.includes(m.authorId)) return m.authorId;
  }
  return null;
}
