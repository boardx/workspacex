"use client";

import * as React from "react";
import type { AbstractAgent } from "@ag-ui/client";
import { chat as ChatContract } from "@repo/contracts";
import { ApiError, getStoredSessionToken } from "@/lib/api-client";
import type { ChatDisplayText } from "@/lib/chat-runtime-display";
import type { useAguiFileEvents } from "@/lib/agui-file-events";
import { chatPrivacyEpoch } from "@/lib/chat/history-privacy";
import { registerSessionCacheClearer } from "@/lib/session-cache-purge";
import type { useChatMessageIdentity } from "@/lib/copilotkit-v2-message-identity";
import { lastRespondingAgentId, readAllPersistedMessages } from "@/lib/copilotkit-v2-persisted-messages";
import { listThreadAttachments, type ChatAttachment, type ListThreadAttachmentsOut } from "@/lib/live-chat";
import type { useRunTrace } from "./use-run-trace";

type HistoryHydrationOptions = {
  agent: AbstractAgent;
  initialChatThreadId: string | null;
  isRegisteredAgentReady: boolean;
  projectId: string | null;
  draftSession: { sessionToken: string; userId: string; currentOrgId: string | null } | null | undefined;
  resolvedDuringThisSessionRef: React.RefObject<boolean>;
  restoreAgentRef: React.RefObject<((agentId: string | null) => void) | undefined>;
  registerHydrated: ReturnType<typeof useChatMessageIdentity>["registerHydrated"];
  resolvePersisted: ReturnType<typeof useChatMessageIdentity>["index"]["resolvePersisted"];
  hydrateActiveFiles: ReturnType<typeof useAguiFileEvents>["hydrate"];
  hydrateRunTrace: ReturnType<typeof useRunTrace>["hydrate"];
  resetRunTrace: () => void;
  setPendingRunId: React.Dispatch<React.SetStateAction<string | null>>;
  setError: React.Dispatch<React.SetStateAction<ChatDisplayText | null>>;
  setUserMessageAttachments: React.Dispatch<React.SetStateAction<ReadonlyMap<string, readonly ChatAttachment[]>>>;
};

type HistorySnapshot = {
  messages: Awaited<ReturnType<typeof readAllPersistedMessages>>["messages"];
  attachments: ListThreadAttachmentsOut;
  events: Awaited<ReturnType<ReturnType<typeof useRunTrace>["hydrate"]>>;
  expiresAt: number;
};
const historySnapshots = new Map<string, HistorySnapshot>();
let activeHistorySnapshotScope: string | null = null;
const HISTORY_SNAPSHOT_TTL = 30_000;
const MAX_HISTORY_SNAPSHOTS = 8;

export function clearChatHistorySnapshots(): void {
  historySnapshots.clear();
  activeHistorySnapshotScope = null;
}

registerSessionCacheClearer(clearChatHistorySnapshots);


/**
 * Restore settled personal history immediately, then reconcile with authorized server data.
 * Wait for registry readiness so the history is applied to the real proxy, not the provisional
 * agent returned on the first render.
 */
export function useChatHistoryHydration({
  agent, initialChatThreadId, isRegisteredAgentReady, projectId, draftSession,
  resolvedDuringThisSessionRef, restoreAgentRef, registerHydrated, resolvePersisted, hydrateActiveFiles, hydrateRunTrace,
  resetRunTrace, setError, setPendingRunId, setUserMessageAttachments,
}: HistoryHydrationOptions) {
  const [historyError, setHistoryError] = React.useState<{ cause: unknown } | null>(null);
  const hydratedRef = React.useRef(false);
  // New stream identities must not restart an in-flight history request.
  const resolvePersistedRef = React.useRef(resolvePersisted);
  resolvePersistedRef.current = resolvePersisted;
  const [attempt, retry] = React.useReducer((current: number) => current + 1, 0);
  const retryHistory = () => {
    if (historyLoading || !historyError || agent.isRunning || resolvedDuringThisSessionRef.current) return;
    setHistoryLoading(true);
    setHistoryError(null);
    hydratedRef.current = false;
    retry();
  };
  const [historyLoading, setHistoryLoading] = React.useState(initialChatThreadId !== null);
  // Shared project history goes through a fresh permission check before paint.
  const historySnapshotScope = draftSession
    ? JSON.stringify([draftSession.sessionToken, draftSession.userId, draftSession.currentOrgId])
    : null;
  const historySnapshotKey = historySnapshotScope && initialChatThreadId && projectId === null
    ? JSON.stringify([historySnapshotScope, initialChatThreadId])
    : null;
  React.useEffect(() => {
    if (activeHistorySnapshotScope !== historySnapshotScope) {
      historySnapshots.clear();
      activeHistorySnapshotScope = historySnapshotScope;
    }
  }, [historySnapshotScope]);

  /**
   * 2026-08-30 review 反证（PR #2420 的下一轮）—— hydration effect（情形①，见下方）
   * 对**这一个** `threadId` 跑完 `readAllPersistedMessages` 之后的确切结果，供
   * `showPersonaSuggestion` 判断"这条线程是否已经有落库消息"。与 `resolvedThreadIdsRef`
   * （上面，覆盖情形②）合起来才是完整的证据——见 `showPersonaSuggestion` 的完整论证。
   * `threadId` 字段是防"残留上一次 hydration 结果"的关键：只有它与当前
   * `initialChatThreadId` 一致时，`hasMessages` 才可信。
   */
  const [hydratedEvidence, setHydratedEvidence] = React.useState<{
    readonly threadId: string;
    readonly hasMessages: boolean;
    /**
     * issue #2694 修复——这条线程已落库的消息里有没有一条是
     * `summarizePersonaFromThread` 产出的画像（`authorId ===
     * ChatContract.PERSONA_SUMMARY_AUTHOR_ID`）。与 `hasMessages` 同一次
     * hydration 读出来，不为它单独再读一遍库；见下方 `personaAlreadyGenerated`。
     */
    readonly hasPersonaArtifact: boolean;
  } | null>(null);
  /**
   * session-switch task-state-loss fix —— 挂载 hydration 只回读了"已经落库的东西"，
   * 从不检查"上一轮有没有一个还没写回的 run"。这条 effect 只覆盖情形①（真实既有
   * 线程重新挂载，见下方判断），正是用户切走再切回时会命中的路径；情形②（本轮乐观
   * 插入后端才 resolve 线程 id）不跑这段，本来内存里就有在途 run，不存在"丢失"。
   * 非 `null` 时交给下面 `useCopilotKitV2RunRestore` 轮询核实，核实完清空。
   */
  React.useEffect(() => {
    if (agent.isRunning && historySnapshotKey) historySnapshots.delete(historySnapshotKey);
  }, [agent.isRunning, historySnapshotKey]);
  React.useEffect(() => {
    if (
      initialChatThreadId === null || !isRegisteredAgentReady || hydratedRef.current
      // issue #2101 —— `initialChatThreadId` 从 `null` 变成真实 id 有两种截然不同的
      // 原因：① 外壳传入一条**既有**线程（用户点开历史对话/刷新页面）——这时内存里
      // `agent.messages` 是空的，必须回读；② **本轮**（`send()` 里乐观插入用户消息之
      // 后）后端才把线程 id resolve 出来并经 `onCustomEvent` 回显——这时内存里已经有
      // 这条刚发的用户消息（乐观插入，客户端随机 id），若仍然回读，`readAllPersisted
      // Messages` 一旦跑得比 `acceptHumanMessage` 落库快，会读到同一句用户消息的
      // **另一个** id（真实主键），而下面的按 id 去重（`liveIds`）认不出这是同一条
      // ——两个 id 都进了 `agent.messages`，UI 上瞬间两条重复气泡（AI 回复到达后
      // "看起来正常"只是巧合：那次读取时机赶在落库之后，不是这条 race 被修好了）。
      // `resolvedDuringThisSessionRef` 精确标记情形②，只在情形②跳过——情形①从不
      // 触碰这个 ref，行为不变。
      || resolvedDuringThisSessionRef.current
    ) return;
    let cancelled = false;
    const bearer = draftSession?.sessionToken ?? getStoredSessionToken() ?? undefined;
    const key = historySnapshotKey;
    const snapshot = key && chatPrivacyEpoch(initialChatThreadId, bearer) === undefined
      ? historySnapshots.get(key)
      : undefined;
    const cached = snapshot && snapshot.expiresAt > Date.now() && agent.messages.length === 0 ? snapshot : undefined;
    if (snapshot && !cached && key) historySnapshots.delete(key);

    const applyHistory = (
      collected: HistorySnapshot["messages"],
      attachments: ListThreadAttachmentsOut | null,
      detectedPendingRunId: string | null,
      previous?: HistorySnapshot,
    ) => {
      // CK-P3（#2054）—— 「可评分」比「消息真实存在」多一道门：还要求它由 agent
      // 写回且带 `agentRunId`（服务端第三道归因门，见
      // `lib/copilotkit-v2-message-identity.ts`）。这两个判据由
      // `readAllPersistedMessages` 一并投影出来（`rateable`），不为它再读一遍库。
      const identities = collected.map((m) => ({ id: m.id, rateable: m.rateable }));
      if (cancelled) return;
      hydratedRef.current = true;
      registerHydrated(identities);
      // UIUX r4 —— 刷新后恢复该线程的已选数字人，芯片与消息身份行一致。
      const threadAgentId = lastRespondingAgentId(collected, [ChatContract.PERSONA_SUMMARY_AUTHOR_ID]);
      if (threadAgentId !== null) restoreAgentRef.current?.(threadAgentId);
      // 见上方 `hydratedEvidence` 的文件头注——「生成用户画像」建议 chip 的证据源。
      setHydratedEvidence({
        threadId: initialChatThreadId,
        hasMessages: collected.length > 0,
        hasPersonaArtifact: collected.some((m) => m.authorId === ChatContract.PERSONA_SUMMARY_AUTHOR_ID),
      });
      // ⚠ 只把框架认识的三个字段喂进去：`rateable` 是本仓自己的投影，
      //   不该混进 AG-UI 消息对象。
      const framed = collected.map((m) => ({ id: m.id, role: m.role, content: m.content }));
      const previousIds = new Set(previous?.messages.map(message => message.id));
      const live = agent.messages.filter(message => !previousIds.has(message.id));
      if (live.length === 0) {
        agent.setMessages(framed);
      } else {
        const liveIds = new Set(live.map((m) => m.id));
        // A reply completed after a failed history read keeps its streaming ID.
        // Prepending its stored alias would place the reply before its live question.
        for (const message of live) {
          if (message.role !== "assistant") continue;
          const storedId = resolvePersistedRef.current(message.id);
          if (storedId !== null) liveIds.add(storedId);
        }
        // 重复用户气泡修复——见 `PersistedMessage.clientMessageId` 头注：乐观插入
        // 的用户消息在 `live` 里的 id 是 `clientMessageId`，`collected` 读回来的
        // 同一条消息 id 是服务端真实主键，两者不相等。只按 `m.id` 去重认不出这是
        // 同一条消息，会把它当"新消息"插第二遍。
        const isAlreadyLive = (m: { id: string; clientMessageId: string | null }) =>
          liveIds.has(m.id) || (m.clientMessageId !== null && liveIds.has(m.clientMessageId));
        agent.setMessages([
          ...collected.filter((m) => !isAlreadyLive(m)).map((m) => ({ id: m.id, role: m.role, content: m.content })),
          ...live,
        ]);
      }
      setPendingRunId(detectedPendingRunId);
      /*
       * 2026-08-30 人类实测反馈——"生成的下载链接不能下载"：真实现象是刷新页面/
       * 重新打开这条线程之后，之前 run 产出的 docx/pdf/xlsx 那张下载卡片
       * （`ActiveFilePanel`）整个不见了，只剩消息正文里的纯文字描述。根因见
       * `agui-file-events.ts` 新增的 `hydrate` 头注：那个 hook 只认这次浏览器
       * 会话亲眼收到的 `file_created` SSE 事件，历史打开没有任何回填路径。
       *
       * 这里用刚回读到的 `collected`（带 `role`）圈出"哪些消息是助手写的"，
       * 再读一次这条线程的附件列表——`chat_message_attachments.message_id` 落在
       * 助手消息上的，就是 `run-skill-script.ts` 沙箱产出（`agui-file-events.ts`
       * 文件头："一个人从不会把附件挂在助手自己写的消息上"，同一条推理，只是从
       * "刚发生的这次 run" 挪到"历史里任意一次 run"）——为它们在本地重建等价的
       * `ActiveFile`，喂给 `hydrateActiveFiles`。`content` 留空、`bytes`/`mime`
       * 照抄：这类文件是二进制产出，从未也不该被当文本流式过，与真实 SSE 事件到达
       * 时 `content: ""` 的初始形状完全一致，不是编出来的近似值。
       *
       * 失败（读不到附件列表）不影响消息本身的回读——这不是"回读历史"这件事的
       * 必要前提，读不到就是没有可回填的下载卡片，退回此前的行为，不该让整个
       * 历史回读因为这一步失败而报错。
       */
      try {
        const assistantMessageIds = new Set(
          collected.filter((m) => m.role === "assistant").map((m) => m.id),
        );
        /*
         * 2026-09-15 —— 同一次 `listThreadAttachments` 顺带回填**用户消息**那一半：
         * 挂在人类消息上的附件（`message_id` 落在 user 消息行上）就是"这条消息带了
         * 哪些文件"，刷新/重开线程后消息气泡上要照常看得见，否则它只在发出后的那一
         * 次浏览器会话里存在（与上面助手侧下载卡片同一类"没有回填路径"的缺口）。
         *
         * 一条消息登记两个键：真实主键，以及它的 `clientMessageId`——乐观插入的那条
         * 用户气泡在 `agent.messages` 里用的是后者（见上方去重那段的头注），两者是
         * 同一条消息的两个视图 id。
         */
        const userMessageKeys = new Map<string, readonly string[]>(
          collected.filter((m) => m.role === "user").map((m) => [
            m.id, m.clientMessageId !== null ? [m.id, m.clientMessageId] : [m.id],
          ] as const),
        );
        if (attachments && (assistantMessageIds.size > 0 || userMessageKeys.size > 0 || previous)) {
          const byUserMessage = new Map<string, ChatAttachment[]>();
          for (const { messageId, ...row } of attachments.items) {
            for (const key of userMessageKeys.get(messageId) ?? []) {
              const rows = byUserMessage.get(key);
              if (rows === undefined) byUserMessage.set(key, [row]);
              else rows.push(row);
            }
          }
          if (byUserMessage.size > 0 || previous) {
            setUserMessageAttachments((cur) => {
              const next = new Map(cur);
              for (const message of previous?.messages ?? []) {
                next.delete(message.id);
                if (message.clientMessageId) next.delete(message.clientMessageId);
              }
              return new Map([...next, ...byUserMessage]);
            });
          }
          const rehydrated = attachments.items
            .filter((item) => assistantMessageIds.has(item.messageId))
            .map((item) => ({
              uri: `vfs://attachment/${item.id}`,
              name: item.filename,
              mime: item.mime,
              source: "agent_run_output" as const,
              bytes: item.bytes,
              // 2026-08-30 —— `AguiFileCreatedValue`/`ActiveFile` 新增的
              // `messageId` 字段在这里同样有真实数据可填：`item.messageId`
              // 本来就是上面 `assistantMessageIds.has(...)` 过滤用的同一个值，
              // 不是凭空编的。少了它，回读历史时重建的这些文件会被
              // `ProducedFilesCtx` 的按消息过滤判定成"不属于任何消息"，下载卡片
              // 又会在刷新后消失一次——那正是 #2384 刚修过的同一个症状，只是换了
              // 触发路径。
              messageId: item.messageId,
              content: "",
              nextSequence: 0,
            }));
          hydrateActiveFiles(rehydrated, previous?.attachments.items.map(item => `vfs://attachment/${item.id}`));
        }
      } catch {
        // 如实忽略——见上面这段的最后一条理由，不让附件回填的失败冒泡成历史消息
        // 读取失败。
      }
      setHistoryLoading(false);
    };

    if (cached) {
      void hydrateRunTrace(cached.messages, bearer, cached.events);
      applyHistory(cached.messages, cached.attachments, null);
    }

    (async () => {
      try {
        const attachmentsRequest = Promise.resolve()
          .then(() => listThreadAttachments(initialChatThreadId, projectId, bearer))
          .catch(() => null);
        const { messages, pendingRunId: pending } = await readAllPersistedMessages(initialChatThreadId, bearer);
        const attachments = await attachmentsRequest;
        if (cancelled) return;
        const unchanged = cached && pending === null && attachments !== null &&
          JSON.stringify(messages) === JSON.stringify(cached.messages) &&
          JSON.stringify(attachments) === JSON.stringify(cached.attachments);
        const events = unchanged ? cached.events : await hydrateRunTrace(messages, bearer).catch(() => {
          if (!cancelled) setError((current) => current ?? { key: "chatComposer.runtime.traceRestore" });
          return null;
        });
        if (cancelled) return;
        setHistoryError(null);
        if (!unchanged) applyHistory(messages, attachments, pending, cached);

        const settledRuns = new Set(events?.filter(event => event.kind === "status" &&
          (event.status === "succeeded" || event.status === "failed" || event.status === "cancelled"))
          .map(event => event.runId));
        if (key && activeHistorySnapshotScope === historySnapshotScope) {
          historySnapshots.delete(key);
          if (!agent.isRunning && pending === null && attachments && events && chatPrivacyEpoch(initialChatThreadId, bearer) === undefined &&
              messages.every(message => !message.agentRunId || settledRuns.has(message.agentRunId))) {
            historySnapshots.set(key, { messages, attachments, events, expiresAt: Date.now() + HISTORY_SNAPSHOT_TTL });
            if (historySnapshots.size > MAX_HISTORY_SNAPSHOTS) {
              const oldest = historySnapshots.keys().next().value;
              if (oldest) historySnapshots.delete(oldest);
            }
          }
        }
      } catch (e) {
        if (cancelled) return;
        setHistoryLoading(false);
        if (key) historySnapshots.delete(key);
        if (!cached || (e instanceof ApiError && [401, 403, 404].includes(e.status))) {
          if (cached) {
            agent.setMessages([]);
            resetRunTrace();
            setUserMessageAttachments(new Map());
            hydrateActiveFiles([], cached.attachments.items.map(item => `vfs://attachment/${item.id}`));
            setHydratedEvidence(null);
          }
          setHistoryError({ cause: e });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt, agent, isRegisteredAgentReady, initialChatThreadId, registerHydrated, hydrateActiveFiles, hydrateRunTrace, projectId, draftSession?.sessionToken, historySnapshotKey, historySnapshotScope, resetRunTrace, resolvedDuringThisSessionRef, restoreAgentRef, setError, setPendingRunId, setUserMessageAttachments]);

  return { historyError, historyLoading, hydratedEvidence, retryHistory };
}
