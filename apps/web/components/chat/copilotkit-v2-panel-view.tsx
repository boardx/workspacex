"use client";
import * as React from "react";
import Link from "next/link";
import { NativeChatComposer } from "./native-chat-composer";
import { ChatCreditRecovery } from "./chat-credit-recovery";
import { ChatNetworkNotice } from "./chat-network-notice";
import { OrganizationSwitchContext } from "@/components/shell/organization-switch-context";
import { isCloudWebRuntime, readCachedModelRoutingPolicy, subscribeModelPolicyChange, type ModelRoutingPolicy } from "@/lib/model-routing-policy";
import { renderChatDisplayText, renderChatPhase } from "@/lib/chat-runtime-display";
import { canOpenLocalModelManager, openLocalModelManager } from "@/lib/open-local-model-manager";
import { useEdition } from "@/lib/edition";
import { useI18n } from "@/lib/i18n/provider";
import { ApiError } from "@/lib/api-client";
import { describeMessageFailure } from "@/lib/live-chat";

import { RestoredRunApproval } from "@/components/chat/workbench/restored-run-approval";


import { TaskTimeline } from "@/components/chat/workbench/task-timeline";
import { InterruptRenderContext } from "./workbench/interrupt-render-context";

import { LivePlanContext } from "@/lib/chat-workbench/live-plan-context";
import { CopilotChatConfigurationProvider } from "@copilotkit/react-core/v2";
import { AlertTriangle, Info, ArrowDown } from "lucide-react";
import { shouldOfferBannerRetry } from "@/lib/copilotkit-v2-banner-retry";
import { cn } from "@/lib/utils";
import { PendingReplies } from "./workbench/pending-replies";
import { ArtifactLandingCtx, V2AssistantMessage, FollowUpSuggestions } from "@/components/chat/copilotkit-v2-assistant-message";
import { V2UserMessage, UserMessageAttachmentsCtx } from "@/components/chat/copilotkit-v2-user-message";
import { CopilotKitV2MessageActionsProvider } from "@/components/chat/copilotkit-v2-message-actions";
import { CopilotKitV2ToolRenderers } from "@/components/chat/copilotkit-v2-tool-renderers";
import { CopilotKitV2AgentInterrupts } from "@/components/chat/copilotkit-v2-agent-interrupts";
import { CopilotKitV2PlanControl } from "@/components/chat/copilotkit-v2-plan-control";
import { ChatLiveAnnouncer } from "@/components/chat/chat-live-announcer";
import { ActiveFilePanel } from "@/components/chat/active-file-panel";
import { ProducedFilesCtx } from "@/components/chat/copilotkit-v2-assistant-message";




// Realtime conversation entry is temporarily hidden.
// import { ChatRealtimeVoiceEntry } from "@/components/chat/chat-realtime-voice-entry";

import { expandedChatDraft, useChatEntryLayout } from "./chat-entry-layout";
import { ConversationContext, TaskShortcuts, TaskWorkbenchEmptyState } from "@/components/chat/chat-task-workbench-empty-state";
import { SessionBriefing } from "@/components/chat/knowledge/session-briefing";
import { ChatAttachmentDock, ChatAttachmentBanner, ChatFullSurfaceDropOverlay } from "@/components/chat/chat-composer-attachments";

// issue #2767 -- 接入 F08 的 ToolPermissionCard，退役 `copilotkit-v2-approval-dialog.tsx`
// 的 `SendEmailApprovalDialog`（该组件的非交互分支曾经对"根本没停下来等人"的调用也弹
// 一个只读对话框，正是 devapp 实测报告的形态之一，见 `chat-host-tool-permission.tsx`
// 文件头的完整取证）。同 `CopilotKitV2AgentInterrupts` 的既有先例——独立文件、`return
// null`、直接挂进 JSX，不在这个已经很大的文件里再叠一段 `useHumanInTheLoop` 内联注册。
import { ChatHostToolPermission } from "@/components/chat/chat-host-tool-permission";
// Document generation approval defaults on server-side; toggle temporarily hidden.
// import { DocumentGenerationAutoApproveToggle } from "@/components/chat/document-generation-auto-approve-toggle";
import type { CopilotKitV2PanelViewProps } from "./copilotkit-v2-panel-body";

/** Presentation only. The stable controller owns every session, hook and callback. */
export function CopilotKitV2PanelView(props: CopilotKitV2PanelViewProps & { workshopGuide?: React.ReactNode; conversationControls?: React.ReactNode; onLeaveUnavailableThread?: (() => void) | undefined }): JSX.Element {
  const {
    EMPTY_INPUT_REASON,
    RECORDING_SEND_REASON,
    agent,
    archived,
    artifactLandingContextValue,
    attach,
    attachDisabled,
    attachOpen,
    attachmentMention,
    attachmentOptions,
    bannerRunRef,
    canDecide,
    canWrite,
    chatThreadIdRef,
    composerFooterVisible,
    emptySendHint,
    error,
    handleMessagesScroll,
    handleUserScrollIntent,
    historyError,
    historyLoading,
    initialChatThreadId,
    insertAttachmentMention,
    interjectionRun,
    isAtBottom,
    isEmptyThread,
    isRegisteredAgentReady,
    isSettledMessageId,
    lastSentRef,
    livePlan,
    messageActionsContextValue,
    messageIdentity,
    messagesContainerRef,
    messagesContentRef,
    mountedSkillsCount,
    notice,
    orgId,
    panelActiveFiles,
    pendingMaterialsCount,
    pendingPermission,
    personaFailure,
    planLedgerRefetchTick,
    planStepRecoveryOffered,
    prefersReducedMotion,
    producedFilesContextValue,
    projectId,
    projectedMessages,
    queuedFailed,
    queuedReplies,
    cancelQueuedReply,
    moveQueuedReply,
    resendInterjection,
    resolvedChatThreadId,
    retryQueuedReply,
    runIsRunning,
    runPhaseLabel,
    runPhaseLabelOwned,
    runTrace,
    runningReplyAck,
    scrollMessagesToBottom,
    send,
    sendDisabledReason,
    sendIsBlocked,
    sessionToken,
    setAttachOpen,
    setInputDraft,
    setLivePlan,
    beginRunDispatch,
    setPlanStepRecoveryOffered,
    streamSlots,
    followUpSuggestions,
    templateSuggestions,
    threadId,
    userMessageAttachmentsContextValue,
    visibleAttachmentOptions,
  } = props;
  const { t, locale } = useI18n();
  const edition = useEdition();
  const hasDesktopModelManager = canOpenLocalModelManager(edition);
  const entryLayout = useChatEntryLayout();
  const centered = Boolean(entryLayout && isEmptyThread && !historyError && !historyLoading && isRegisteredAgentReady && !props.workshopGuide && !archived);
  const prefill = (goal: string) => {
    entryLayout?.showConversation();
    setInputDraft(props.inputDraft.trim() ? [props.inputDraft, goal].join("\n") : goal);
    requestAnimationFrame(() => props.composerInputRef.current?.focus());
  };
  const isCloudWeb = isCloudWebRuntime();
  const [activePolicy, setActivePolicy] = React.useState<ModelRoutingPolicy | null>(null);
  React.useEffect(() => {
    setActivePolicy(readCachedModelRoutingPolicy());
    return subscribeModelPolicyChange(setActivePolicy);
  }, []);
  const activeModelHint = React.useMemo(() => {
    const policy = activePolicy ?? readCachedModelRoutingPolicy();
    if (policy.preset === "local-only") {
      if (isCloudWeb) return t("bilingualR13R14.chat.route.planBCloud");
      return t("bilingualR13R14.chat.route.planALocal", { model: policy.slots["chat.fast"].modelId || "qwen3.5:4b" });
    }
    if (policy.preset === "hybrid-cn") return t("bilingualR13R14.chat.route.planBCloud");
    if (policy.preset === "hybrid-flagship") return t("bilingualR13R14.chat.route.planCCloud");
    return t("bilingualR13R14.chat.route.planDCustom");
  }, [activePolicy, isCloudWeb, t]);
  const showThinkingBubble = React.useMemo(() => {
    if (historyLoading || !runIsRunning) return false;
    const lastMessage = projectedMessages[projectedMessages.length - 1];
    if (!lastMessage) return true;
    if (lastMessage.role !== "assistant") return true;
    const content = typeof lastMessage.content === "string" ? lastMessage.content.trim() : "";
    return content.length === 0;
  }, [historyLoading, projectedMessages, runIsRunning]);
  const organizationSwitch = React.useContext(OrganizationSwitchContext);
  const historyCause = historyError?.cause;
  if (historyCause instanceof ApiError && (historyCause.status === 403 || historyCause.status === 404)) {
    return (
      <section role="status" data-testid="copilotkit-v2-history-error"
        className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-6 pb-6 pt-14 text-center">
        <div className="m-auto flex max-w-sm flex-col items-center gap-3">
          <AlertTriangle aria-hidden className="h-5 w-5 text-muted-foreground" />
          <h2 className="text-16 font-semibold">{t("chatComposer.unavailableTitle")}</h2>
          {historyCause.status === 403 ? (
            <>
              <p className="text-13">{t("chatEntry.forbidden")}</p>
              {organizationSwitch && (
                <>
                  <p data-testid="chat-restricted-organization" className="text-13 text-muted-foreground [overflow-wrap:anywhere]">
                    {t("chatEntry.currentOrganization", { name: organizationSwitch.name })}
                  </p>
                  {organizationSwitch.menu}
                </>
              )}
            </>
          ) : <p className="text-13 text-muted-foreground">{t("chatComposer.unavailableDescription")}</p>}
          <Link href={projectId ? `/chat?projectId=${encodeURIComponent(projectId)}` : "/chat"}
            onClick={(event) => {
              if (!props.onLeaveUnavailableThread || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              props.onLeaveUnavailableThread();
            }}
            className="rounded-control border border-border-subtle px-3 py-2 text-13 transition-colors duration-fast hover:bg-muted">
            {t("chatComposer.backToChat")}
          </Link>
        </div>
      </section>
    );
  }
  const restoredWorkshop = Boolean(props.workshopGuide) && !lastSentRef.current && !agent.isRunning;
  const credit = error && typeof error === "object" && "kind" in error && error.kind === "owned-run-error"
    ? props.creditAttempt : undefined;
  // Only the text submitted on this attempt can be restored. History and plan retries may belong to someone else.
  const sent = lastSentRef.current;
  const task = credit && sent?.creditAttempt === credit.id ? { text: sent.text, hasAttachments: sent.attachments.length > 0 } : null;
  const showComposerError = !(restoredWorkshop && typeof error === "object" && error && "kind" in error && error.kind === "owned-run-error") && error !== null && !(planStepRecoveryOffered &&
    typeof error === "object" && "kind" in error && error.kind === "owned-run-error");
  return (
    <div className="flex h-full min-h-0 w-full gap-3">
      {/* DA-13 -- 左栏：流式对话与决策过程，不变；右栏（下方，条件渲染）是新增的活动
          文件工作台，两栏各占一半宽度，右栏没有任何文件时不占位（见 ActiveFilePanel
          自己的"缺席"纪律），左栏独占全宽。
          chat-parity-attachments (issue #2022) -- `relative` + `dragHandlers`：全 surface
          拖拽落区覆盖整个左栏（消息列表 + composer），与旧轨道 `ChatFullSurfaceDropOverlay`
          同一套挂法（`chat-read-screen.tsx`）。 */}
      {/* issue #2053（CK-P8）—— 归档线程不接受拖拽上传：落区与提示都不挂，
          与旧轨道 `chat-live-message-panel.tsx` 的 `{...(!canWrite || archived ? {} : attach.dragHandlers)}`
          逐字同套。留着落区而在提交时报错，才是骗人的那一种。 */}
      {/* Only the content column is constrained. Keep the scroll bar at the edge of the pane. */}
      <div
        className={cn("relative flex min-h-0 w-full min-w-0 flex-1 flex-col", entryLayout ? "chat-reading-surface gap-2" : "gap-3", centered && "overflow-y-auto overscroll-contain pt-14")}
        data-testid={initialChatThreadId === null ? "chat-task-workbench-preattach-dropzone" : undefined}
        {...(!canWrite || archived ? {} : attach.dragHandlers)}
      >
        {!canWrite || archived ? null : <ChatFullSurfaceDropOverlay active={attach.dragActive} />}
        {/* issue #2075（TW-A11Y-4）—— 工作台唯一一块 live region，常驻挂载。
            常驻是必须的：`aria-live` 只播报「已存在」节点的内容变化，等到有话要说
            才把节点插进 DOM，读屏软件多半一句都不会念（这是 live region 最经典的坑）。 */}
        <ChatLiveAnnouncer />
        <CopilotKitV2ToolRenderers />
        {/* issue #2179 —— F212/F213 三张 HITL 中断卡接入真实聊天渲染树。挂载位置/
            理由见该文件头注：与 `CopilotKitV2ToolRenderers` 同一条"渲染 null、
            仅用于登记 hook"纪律，不需要跟 `call_skill` 的审批卡挤进同一个组件。 */}
        <CopilotKitV2AgentInterrupts />
        {/* issue #2767 —— F08 ToolPermissionCard 接入，退役旧 `SendEmailApprovalDialog`
            （`copilotkit-v2-approval-dialog.tsx`）。同上一行同一条纪律：独立文件、
            渲染 null、仅用于登记 `useHumanInTheLoop(call_skill)` hook，见
            `chat-host-tool-permission.tsx` 文件头的完整取证。 */}
        <ChatHostToolPermission />
        {/* 2026-08-25 人类 devapp 实测指令：不给用户看调试字样——原来这里有一行
            「CopilotKit v2（DA-19 —— CopilotRuntime 适配器，…）」开发者标题，
            与 #1830「用户可见文案去掉开发者词汇」同一条裁决，整行移除。 */}
        {/* issue #2132（2026-08-27 续，人类反馈 bug #6 “对话框有 border 看起来奇怪”）——
            此前这层套了一圈 `rounded-lg border border-border-subtle bg-card`，把整条
            消息流框成一张独立卡片，对照 Claude Design 原型：消息区是直接铺在页面底色
            上的纯滚动区，不该有第二层"卡片边框"把它和composer/工具栏再框一次
            （气泡本身已经是各自的卡片/气泡，这一层外框纯属多余的视觉噪音）。去掉
            border/圆角/卡片底色，改用页面本底色，只留 `p-3` 内边距不动。 */}
        <div className={cn("relative flex flex-col", centered ? "mt-auto shrink-0" : "min-h-0 flex-1")}>
        {/*
          2026-09-03 人类反馈（真栈截图）「今天完成什么这部分的内容太上了」—— 空态 JSX
          （`chat-task-workbench-empty-state.tsx`）本来就带 `h-full` + `justify-center`
          想垂直居中，但 `h-full` 解析的是父容器 `messagesContentRef` 那个普通 `<div>`
          的高度：那层是块级元素，高度=内容自身高度（auto），`h-full` 等于"我自己的
          100%"，居中无从谈起——空态因此贴着滚动区顶部出现，下面一路空到 composer。
          `agent.messages.length === 0 && !agent.isRunning` 这条判断本来就要在下面的
          三态分支里算一次，这里单独存一份供 className 用同一个事实，不重复判断逻辑。

          ⚠ 2026-09-03 exact-SHA 复核抓到的真 bug（第一版这段注释的推理是错的，
          一并订正）：只给 `messagesContainerRef` 开 `flex flex-col` 不够——
          `flex-direction: column` 下主轴是纵向，`align-items: stretch`（默认值）
          拉伸的是「交叉轴」（横向宽度），不是主轴（高度）。`messagesContentRef`
          没有 `flex-1`，主轴尺寸仍然是 `flex-basis: auto` ⇒ 内容自身高度，跟
          没开 flex 列之前一模一样，`h-full`/`justify-center` 依旧无容器高度可
          居中。必须再让 `messagesContentRef` 参与主轴分配（`flex-1`）才真的
          拿到父容器让出来的高度——下面补上。
        */}
        <div
          ref={messagesContainerRef}
          role="region"
          aria-label={t("chatEntry.messages")}
          aria-busy={historyLoading || !isRegisteredAgentReady}
          onScroll={handleMessagesScroll}
          tabIndex={0}
          onWheel={handleUserScrollIntent}
          onTouchMove={handleUserScrollIntent}
          onKeyDown={event => {
            handleUserScrollIntent(event);
            const pane = event.currentTarget;
            if (event.target !== pane || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            if (event.key !== "Home" && event.key !== "End") return;
            event.preventDefault();
            pane.scrollTo({ top: event.key === "Home" ? 0 : pane.scrollHeight, behavior: "instant" });
          }}
          onPointerDown={handleUserScrollIntent}
          className={cn(
            // issue #2857（2026-09-06 devapp 人类实测「消息区能滚过底部进入整屏空白」）——
            // `relative` 是修法本身，不是装饰。真栈复现（`chat-task-workbench-scroll-
            // overshoot.spec.ts`）：落定态量不出空白；运行中，内容里出现的绝对定位后代
            // （抓到的是插话表单的 `sr-only` <Label>，`position:absolute`）以本容器
            // **外面**那层 `relative` 包装（FAB 的定位层，#2096）为包含块，被摆到内容
            // 底部的静态位置——在本容器可视区之下、又不算本容器的 scrollable overflow，
            // 于是撑大的是外层 `main`（AppShell 的 `overflow-y-auto`）：滚轮在消息区
            // 滚到头后接着推整列，composer 被推上去，露出整屏底色；线程越长空白越多屏。
            // 本容器自己成为定位上下文后，绝对定位后代被收进它自己的滚动内容里，外层
            // 再也量不到。FAB 是本容器的兄弟，不受影响（它仍以外层包装为定位层）。
            centered && expandedChatDraft(props.inputDraft) && "[&_[data-testid=copilotkit-v2-empty]]:hidden",
            centered ? "relative px-3 py-4 [@media(max-height:520px)]:invisible [@media(max-height:520px)]:h-14 [@media(max-height:520px)]:overflow-hidden" : "relative flex-1 overflow-y-auto",
            !centered && (entryLayout ? "scroll-pt-14 overscroll-contain pb-1 pt-14" : "p-3"),
            isEmptyThread ? "flex flex-col" : entryLayout ? "bg-card" : "bg-background",
          )}
          data-testid="copilotkit-v2-messages"
        >
        <div
          ref={messagesContentRef}
          className={cn(
            "mx-auto w-full",
            entryLayout && !centered ? "chat-reading-column chat-workspace-messages" : "max-w-3xl",
            isEmptyThread && "flex flex-1 flex-col",
          )}
        >
          {/* issue #2039（第 1 轮 gap #3，uiux-standards U1/U2）——三态：
              历史回读中 = 骨架屏；无消息 = 引导空态（此前是一整片空白）；
              有消息 = 框架消息列表。空态只在真的没有任何消息时出现，不伪装历史。 */}
          {historyLoading && !props.workshopGuide ? (
            <p role="status" data-testid="chat-history-loading" className="mb-2 text-13 text-muted-foreground">
              {t("chatEntry.historyLoading")}
            </p>
          ) : historyError ? (
            <section role="alert" aria-label={t("chatEntry.historySection")} data-testid="copilotkit-v2-history-error"
              className="flex flex-wrap items-start gap-2 rounded-control border border-border-subtle bg-muted px-3 py-2 text-13">
              <div className="min-w-0 flex-1 basis-48">
                <h2 className="font-semibold">{t("chatEntry.historySection")}</h2>
                <p>{t("chatEntry.historyFailed")}</p>
                <details className="mt-1 text-12 text-muted-foreground [overflow-wrap:anywhere]">
                  <summary className="cursor-pointer py-1">{t("chatEntry.historyDetails")}</summary>
                  {historyCause instanceof ApiError
                    ? describeMessageFailure(historyCause, t("chatComposer.readHistory"), locale)
                    : historyCause instanceof Error ? historyCause.message : t("chatComposer.historyGeneric")}
                </details>
              </div>
              {props.retryHistory && !runIsRunning && !(historyCause instanceof ApiError && historyCause.status === 401) && (
                <button type="button" data-testid="chat-history-retry"
                  className="shrink-0 rounded-control min-h-11 px-2 py-1 font-medium underline underline-offset-2 transition-colors duration-fast hover:bg-card focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => {
                    props.retryHistory();
                    props.composerInputRef.current?.focus({ preventScroll: true });
                  }}>
                  {t("chatEntry.retryHistory")}
                </button>
              )}
            </section>
          ) : null}
          {historyLoading || !isRegisteredAgentReady ? (
            props.workshopGuide || <div data-testid="loading" className="flex animate-pulse flex-col gap-3 motion-reduce:animate-none" aria-hidden>
              <div className="h-10 w-2/3 rounded-lg bg-muted" />
              <div className="ml-auto h-8 w-1/2 rounded-lg bg-muted" />
              <div className="h-14 w-3/4 rounded-lg bg-muted" />
            </div>
          ) : isEmptyThread && historyError ? null : isEmptyThread ? (
            /* issue #2130（TW-P0-1，回指 #2068）—— 任务型空状态取代此前的会话隐喻
               两行静态文字，见 `chat-task-workbench-empty-state.tsx` 文件头注。 */
            <TaskWorkbenchEmptyState
              centered={centered}
              isDraft={!props.initialChatThreadId}
              onUseTemplate={prefill}
              materialsCount={pendingMaterialsCount}
              skillsCount={mountedSkillsCount}
              briefing={!entryLayout && projectId === null ? <SessionBriefing onResume={setInputDraft} /> : undefined}
              inProject={projectId !== null}
            />
          ) : (
            // issue #2039（第 2 轮 gap #5）的阅读宽度约束已由本文件中央列那一处
            // `max-w-3xl` 统一承担（issue #2075 / TW-P2-1）——在这里再写一次就是同一个
            // 事实声明在两处：以后调宽度会漏改一个，两处不一致且没人会发现。
            <div className={cn("w-full", projectedMessages.length === 0 && !agent.isRunning && "flex flex-col gap-3")}>
              {streamSlots.lead}
              {/* issue #3619 —— `useAgent` 把服务端 `default` 注册为本面板独占的本地
                  proxy（本地 id 是上面的 `threadId`）。消息视图必须读取这个已注册
                  id；若仍读 `default`，runtime registry 在刷新同步窗口内没有该本地
                  key，会持续报 `Agent default not found`，历史虽已从 API 回读却无法
                  稳定渲染。服务端路由仍由 `useAgent.runtimeAgentId="default"` 决定。 */}
              {(projectedMessages.length > 0 || agent.isRunning) && <CopilotChatConfigurationProvider agentId={threadId} threadId={threadId}>
                {/* CK-P3（issue #2054）—— 逐条消息操作（复制/评分/反馈）需要的两样东西
                    （真实落库 id 的解析索引、当前 agent 归因）经 context 下发：
                    `assistantMessage` slot 由框架实例化，本组件够不着它的 props。
                    ⚠ 这里换的是 slot 本身（`V2AssistantMessage` 内部仍然渲染框架的
                      `CopilotChatAssistantMessage`，`markdownRenderer` 照旧是
                      `V2MarkdownRenderer`）——DA-19b 的 markdown/mermaid 能力没有回退。

                    issue #2052（CK-P7）—— 「落地为产物」是同一个操作条上的第四件，
                    经同一份 context 下发（`landing`），不另包一层 provider / 不另换一次
                    slot：两层包装会渲染出两个气泡外壳。

                    issue #2787 —— `userMessage` 同理换成 `V2UserMessage`（内部仍渲染
                    框架的 `CopilotChatUserMessage`，只换 `messageRenderer` 子 slot）：
                    此前一直是框架默认实现，正文字号依赖已被清空的框架自带 CSS，回落
                    到浏览器默认字号，见 `copilotkit-v2-user-message.tsx` 文件头注。 */}
                <CopilotKitV2MessageActionsProvider value={messageActionsContextValue}>
                  {/* issue #2070 —— threadId 读的是 `chatThreadIdRef.current`（真实
                      `chat_threads.id`，见 DA-19a 一节；ref 而非 state，读的是渲染那
                      一刻的值，与该 ref 自己"不需要触发重渲染"的既有纪律一致，
                      `agent.messages` 变化时本来就会重渲染这里）。
                      issue #2096 —— `value` 现在是上面 memo 过的对象，不是内联字面量：
                      两个 provider 的 value identity 只在真实值变化时才变，避免每次
                      打字/滚动都强制重渲染全部消息（含画布）。 */}
                  <ArtifactLandingCtx.Provider value={artifactLandingContextValue}>
                    <ProducedFilesCtx.Provider value={producedFilesContextValue}>
                      <InterruptRenderContext.Provider value={{ bearer: sessionToken ?? undefined, canWrite: canDecide,
                        pendingRunId: pendingPermission?.runId ?? null }}>
                      <UserMessageAttachmentsCtx.Provider value={userMessageAttachmentsContextValue}>
                      <LivePlanContext.Provider value={livePlan}>
                      <TaskTimeline
                        failureScope={orgId && resolvedChatThreadId ? JSON.stringify([orgId, resolvedChatThreadId]) : undefined}
                        retryFailureRunId={error && !credit && !sendIsBlocked && !planStepRecoveryOffered ? bannerRunRef.current : null}
                        onRetryFailure={lastSentRef.current ? () => {
                          const last = lastSentRef.current;
                          if (last && !sendIsBlocked) void send(last.text, { clientMessageId: last.clientMessageId, attachments: last.attachments, hostContext: last.hostContext, retry: true });
                        } : undefined}
                        onResendInterjection={sendDisabledReason === "chatEntry.offline" ? undefined : resendInterjection}
                        events={runTrace.events}
                        messageRuns={runTrace.messageRuns}
                        toolCallMessageIds={runTrace.toolCallMessageIds}
                        resolvePersistedMessageId={messageIdentity.resolvePersisted}
                        isSettledMessageId={isSettledMessageId}
                        messages={projectedMessages}
                        isRunning={agent.isRunning}
                        assistantMessage={V2AssistantMessage}
                        userMessage={V2UserMessage}
                      />
                      {/* uiux-r3 #4.1：待决卡片属于这条 run 的助手回合——画在消息流**之后**（触发它的
                          那条用户消息下面），不是钉在线程顶上、读起来先有决定请求后有提问。 */}
                      {pendingPermission ? <RestoredRunApproval canWrite={canDecide} key={pendingPermission.key} runId={pendingPermission.runId} bearer={sessionToken ?? undefined} /> : null}
                      </LivePlanContext.Provider>
                      </UserMessageAttachmentsCtx.Provider>
                      </InterruptRenderContext.Provider>
                    </ProducedFilesCtx.Provider>
                  </ArtifactLandingCtx.Provider>
                </CopilotKitV2MessageActionsProvider>
              </CopilotChatConfigurationProvider>}
              {streamSlots.tail}
              {projectedMessages.length === 0 && !agent.isRunning && streamSlots.emptyState?.(setInputDraft)}
            </div>
          )}
          {/* Keep the lifecycle anchor and announcement without a second visual progress panel.
              The subscriptions above still supply run controls, restore and inspector state. */}
          {showThinkingBubble ? (
            <div
              role="status"
              aria-live="polite"
              data-testid="chat-thinking-indicator"
              className="mt-3 inline-flex items-center gap-3 rounded-card border border-border bg-muted/60 px-4 py-2.5 text-13 text-muted-foreground"
            >
              <span className="inline-flex items-center gap-1" aria-hidden="true">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary/70" />
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary/40" />
              </span>
              <span className="font-medium text-foreground">{t("bilingualR13R14.chat.ux.thinking")}</span>
              <span className="rounded-full border border-border bg-card px-2 py-0.5 text-11 text-muted-foreground">
                {activeModelHint}
              </span>
            </div>
          ) : null}
          {!historyLoading && runIsRunning ? (
            <span className="sr-only" role="status" data-testid="copilotkit-v2-running-indicator" data-run-id={interjectionRun.runId ?? undefined}>
              <span data-testid="copilotkit-v2-thinking-phase">{renderChatPhase(runPhaseLabel, runPhaseLabelOwned, locale) ?? t("chatComposer.running")}</span>
            </span>
          ) : null}
        </div>
        </div>
          {/* issue #2096 —— 此前按钮曾挂在从消息区一路延伸到 composer 的最外层包装里，
              与发送区重叠；后来搬进滚动容器当 `absolute` 子节点，又变成"跟着内容一起
              滚走"（2026-09-02 人类实测：箭头压在气泡正中，见上方 `programmaticScrollRef`
              头注 ①）。现在它与滚动容器并列在同一个 `relative` 包装层里：`bottom-3`
              相对消息可视区自身，既不随 composer 高度漂移，也不随内容滚动。水平方向
              贴底居中（`left-1/2 -translate-x-1/2`，Slack/ChatGPT 同款"回到最新"位置）。
              只在离开底部且确实有消息可看时出现，不在历史回读骨架屏/空态上叠加一个
              没有意义的按钮。 */}
          {!isAtBottom && !historyLoading && projectedMessages.length > 0 ? (
            <button
              type="button"
              data-testid="copilotkit-v2-scroll-to-bottom"
              title={t("chatComposer.latestTitle")}
              aria-label={t("chatComposer.latest")}
              onClick={() => {
                messagesContainerRef.current?.focus({ preventScroll: true });
                scrollMessagesToBottom(prefersReducedMotion() ? "auto" : "smooth");
              }}
              className="absolute bottom-3 left-1/2 z-10 flex h-11 w-11 -translate-x-1/2 md:h-9 md:w-9 items-center justify-center rounded-full border border-border-subtle bg-card text-background-foreground shadow-md transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowDown className="h-4 w-4" aria-hidden />
            </button>
          ) : null}
        </div>
        {/* issue #2350（人类 2026-08-29 直接反馈）—— plan-control 面板从消息列表
            顶部搬到这里（消息容器外、composer 上方）：仍然不随消息滚走（同一条
            `ui.md` S1"计划态跨整条对话"的不变量没有变），但离用户当前正在看/打字
            的地方更近，不再固定占用可视区顶部。搬到独立折叠开关（默认展开、
            `gate.required`/`failed` 转入时自动展开）之后，"简化界面"这条反馈也在
            同一次改动里落地——细节见 `copilotkit-v2-plan-control.tsx` 文件头注。
            `threadId={null}` 时（新对话尚未发出第一条消息）组件自己返回 `null`，
            不占位——与 `resolvedChatThreadId` state 的既有语义一致（issue #2052）。
            `refetchSignal={planLedgerRefetchTick}`：issue #2451，见上面该 state 头注。 */}
        <div data-composer-dock className={cn(
          "mx-auto flex w-full min-w-0 shrink-0 flex-col",
          entryLayout ? "chat-reading-column gap-2 pb-4" : "max-w-3xl gap-3 pb-3",
          centered && "mb-auto md:pb-16",
        )}>
        {entryLayout && (centered || !isEmptyThread) && (
          <ConversationContext inHeader inProject={projectId !== null} materialsCount={pendingMaterialsCount} skillsCount={mountedSkillsCount} />
        )}
        {entryLayout && !projectId && canWrite && !archived && !props.isGuestLocal && (
          <SessionBriefing onResume={prefill} sidebar={entryLayout.sidebar} draft={props.inputDraft} />
        )}
        {/* issue #3416 —— 「确认并执行」/「恢复」/「重试」起的 run 走 queued/tick 通路，
            对 AG-UI 事件流完全不可见（见该组件 `onRunDispatched` 的头注）。把契约回的
            真实 runId 接到 `pendingRunId` 上，交给既有的权威读去判断它现在是什么状态
            ——这条 run 撞上工具权限门时，审批卡才有机会挂出来。 */}
        <CopilotKitV2PlanControl collapseRestoredFailure={restoredWorkshop} preferInlinePlan projectId={projectId} canWrite={canWrite} threadId={resolvedChatThreadId} refetchSignal={planLedgerRefetchTick} requestScope={JSON.stringify([orgId, resolvedChatThreadId])} onRunDispatchStart={beginRunDispatch} onStepRecoveryOfferedChange={setPlanStepRecoveryOffered} onLivePlanChange={setLivePlan} />
        {/* issue #2039（第 2 轮 gap #3，uiux-standards U3/6c）——错误此前是一行裸红字
            浮在 composer 上方，无背景/图标/层级。改成结构化 alert 卡；文案与状态机
            一行未动，只动展示层。 */}
        {/* issue #3387 ① —— 「已完成，但中途有步骤出错」这一态自己的表达。
            刻意与失败横幅不同：`role="status"`（不是 alert）、中性配色（不是
            destructive）、并且没有重试按钮。它与失败横幅互斥——`setNotice` 的每一处
            都同时 `setError(null)`，`send()` 开新一轮时两个一起清。 */}
        {notice !== null ? (
          <div
            role="status"
            data-testid="copilotkit-v2-notice"
            className="flex items-start gap-2 rounded-md border border-border-subtle bg-muted px-3 py-2 text-12 text-muted-foreground"
          >
            <Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1">{renderChatDisplayText(notice, locale)}</span>
          </div>
        ) : null}
        {credit ? (
          <ChatCreditRecovery
            key={credit.id}
            notice={credit.notice}
            planRecovery={planStepRecoveryOffered}
            task={task}
            draft={props.inputDraft && props.inputDraft === task?.text ? "restored" :
              props.inputDraft || attach.attachments.length ? "occupied" : "empty"}
            onRestore={task && !sendIsBlocked && !agent.isRunning && !historyLoading && historyError === null ? () => {
              setInputDraft(current => current || task.text);
              requestAnimationFrame(() => props.composerInputRef.current?.focus());
            } : undefined}
          />
        ) : showComposerError && error !== null ? (
          <div
            role="alert"
            data-testid="copilotkit-v2-error"
            className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-12 text-destructive"
          >
            <AlertTriangle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1">{renderChatDisplayText(error, locale, edition)}</span>
            {hasDesktopModelManager ? (
              <button
                type="button"
                data-testid="copilotkit-v2-open-local-models"
                onClick={() => {
                  openLocalModelManager();
                }}
                className="shrink-0 rounded border border-destructive/30 px-2 py-0.5 text-11 transition-colors duration-fast hover:bg-destructive/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t("chatPlanControl.openLocalModels")}
              </button>
            ) : null}
            {/* CK-P4（issue #2054）—— 失败重试入口。旧轨道有（`retryFailedRun`），v2
                此前只有一条横幅，用户唯一的出路是自己把刚才那句话重新打一遍。
                ⚠ 重发的是「已发出的那一句」（`lastSentRef`），不是 composer 里的当前
                  草稿：看到失败横幅时用户很可能已经在输入别的了。走的就是 `send()`
                  本身，会发起一次新的 `runAgent` 调用（新 client-side run id）——但
                  issue #2321 round 2 起，复用同一个 `clientMessageId`：一次真正
                  「失败」的 run（`RUN_ERROR`）在后端 `acceptHumanMessage` 里本来就
                  会走到"同一 key、直接返回已存在的那条"分支且行为等价于新建，
                  而一次「超时」（中继放弃轮询，run 其实还活着，见 `poll-budget.ts`）
                  会命中同一条幂等分支返回同一个 run，重试因此只是对它重新开一轮
                  轮询，不会在后端并行再跑一次同样的 skill 调用（例如再生成一次
                  PDF）。样式跟随 issue #2039 这张 alert 卡（本轮只加入口，不动展示层）。 */}
            {/* 人类 2026-09-16 截图复盘 —— 计划面板已经给出「重试该步」时，这里不再
                给第二个语义不同的重试（见 `planStepRecoveryOffered` 头注）。 */}
            {shouldOfferBannerRetry({
              hasResendableMessage: lastSentRef.current !== null,
              sendIsBlocked,
              planStepRecoveryOffered,
            }) ? (
              <button
                type="button"
                data-testid="copilotkit-v2-retry"
                onClick={() => {
                  const last = lastSentRef.current;
                  if (last === null) return;
                  void send(last.text, {
                    clientMessageId: last.clientMessageId, attachments: last.attachments, hostContext: last.hostContext, retry: true,
                  });
                }}
                className="shrink-0 rounded border border-destructive/30 px-2 py-0.5 text-11 transition-colors duration-fast hover:bg-destructive/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t("ui.retry")}
              </button>
            ) : null}
          </div>
        ) : null}
        {/* issue #2053（CK-P8）—— 归档线程不给追问建议：每一条 chip 点下去都是一次
            发送（或本地建议里的 persona 生成动作），摆在只读线程上就是一排假按钮。
            这条门也覆盖下面 `templateSuggestions`——取推荐的那个 effect 已经
            单独判过 `!archived`（归档线程直接清空推荐列表），这里不是重复的第二道
            门，只是两处共用同一次渲染判断。 */}
        {archived || historyLoading || historyError !== null || planStepRecoveryOffered || credit ? null : (
          <FollowUpSuggestions
            prompt={[...projectedMessages].reverse().find(message => message.role === "user")}
            suggestions={followUpSuggestions.texts}
            isLoading={followUpSuggestions.loading}
            disabled={sendIsBlocked || agent.isRunning}
            onSelect={(text) => void send(text)}
            localSuggestions={templateSuggestions}
          />
        )}
        {personaFailure !== null ? (
          <span className="text-11 text-destructive" data-testid="chat-persona-summary-error">
            {renderChatDisplayText(personaFailure, locale)}
          </span>
        ) : null}
        {props.conversationControls && <ProducedFilesCtx.Provider value={producedFilesContextValue}>
          {props.conversationControls}
        </ProducedFilesCtx.Provider>}
        {/* chat-parity-attachments (issue #2022) -- composer 附件区：就地报错横幅 + 预览条，
            复用旧轨道 `chat-composer-attachments.tsx` 展示件，不重写一份视觉。 */}
        {archived ? null : <ChatAttachmentBanner banner={attach.banner} />}
        {/* issue #2039（第 1 轮 gap #5）——composer 收口：placeholder 从「随便输入点什么」
            换成明确的动作指引；发送按钮升为 primary（旧屏 composer 的发送就是主行动点）；
            `min-w-0` 防手机宽度下输入框把整行撑溢出。 */}
        {/* issue #2046（CK-P2）—— `@` 引用本线程已上传附件的候选下拉。纯前端插入，
            testid 与旧轨道同名（`chat-attachment-mention-*`），语义相同不另造锚点；
            没有匹配项时如实显示空态，不隐藏整个下拉——用户需要分得清「@ 打对了但
            没匹配到」与「@ 还没打完」。 */}
        {attachmentMention !== null ? (
          <div
            className="flex flex-wrap items-center gap-1.5 rounded-card border border-border-subtle bg-card p-2 shadow-md"
            data-testid="chat-attachment-mention-picker"
          >
            <span className="text-9 text-muted-foreground" data-testid="chat-attachment-mention-query">
              @ {attachmentMention.query}
            </span>
            {attachmentOptions.length === 0 ? (
              <span className="text-11 text-muted-foreground" data-testid="chat-attachment-mention-pool-empty">
                {t("chatComposer.noAttachments")}
              </span>
            ) : visibleAttachmentOptions.length === 0 ? (
              <span className="text-11 text-muted-foreground" data-testid="chat-attachment-mention-no-match">
                {t("chatComposer.noMatchingAttachments", { query: attachmentMention.query })}
              </span>
            ) : (
              visibleAttachmentOptions.map((att) => (
                <button
                  key={att.id}
                  type="button"
                  data-testid={`chat-attachment-mention-option-${att.id}`}
                  onClick={() => insertAttachmentMention(att.filename)}
                  className="rounded-full border border-border px-2 py-0.5 text-11 text-card-foreground transition-colors duration-fast hover:bg-muted active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {att.filename}
                </button>
              ))
            )}
          </div>
        ) : null}
        {/* issue #2053（CK-P8，差距表 #11）—— 归档线程只读说明。锚点与文案与旧轨道
            `chat-live-message-panel.tsx` 逐字同套（`chat-composer-archived`），不另造
            第二份措辞：同一件事在两个轨道上必须是同一句话。 */}
        {archived ? (
          <p className="text-12 text-muted-foreground" data-testid="chat-composer-archived">
            {t("chatComposer.archivedReadOnly")}
          </p>
        ) : null}
        {/* issue #2053（CK-P6）——「生成用户画像」不再在这里单独画一个恒定的按钮：
            2026-08-30 重设计后它是上面 `FollowUpSuggestions` 建议行里 `personaSuggestions`
            算出来的一条本地 chip，出现/消失的判据见 `showPersonaSuggestion` 那段注释。 */}
        {/* 并集解（issue #2039 × #2053）：布局/字级/placeholder 用 UIUX 迭代线的版本
            （min-w-0 防移动端溢出、rounded-md、明确动作指引），归档禁用语义用
            CK-P8 的版本——两者正交。 */}
        {/*
          issue #2075（TW-P2-1）—— composer 拆成两行。
          单行结构下输入框要和附件/麦克风/设备选择/发送四件挤同一行：中央列即使
          按验收线收到 768px，输入框自己实测只剩「506px」（真栈实测，issue #2075
          第四轮），远低于 720px 下限；而把中央列撑到 1040px 去凑输入框宽度，等于
          为了让数字好看把「中央内容不超过 880px」这条判据本身架空——那是本仓
          最不该做的一类修法。
          两行结构下输入框独占第一行 ⇒ 它的宽度就是中央列宽度（768px），
          「中央内容 ≤880」与「输入框 ≥720」同时成立，不需要互相牺牲。

          ⚠ 只改布局，「没有」把 `<input>` 换成 `<textarea>`：那是 TW-P0-5 的范围，
            且会改变 Enter 的语义（换行 vs 发送），需要单独确认，不在本次顺手做。
        */}
        {/*
          issue #2130（TW-P0-5①②，回指 #2068）—— composer 收敛成一个带单一锚点的
          容器：第一行多行任务输入（`textarea`，不再是单行 `input`），第二行左
          （附件/`@Agent`/`/技能`/任务模式）右（麦克风+发送）。
        */}
        <PendingReplies
          items={queuedReplies}
          failed={queuedFailed}
          retry={retryQueuedReply}
          move={moveQueuedReply}
          cancel={(entry) => {
            cancelQueuedReply(entry.id);
            if (!props.inputDraft) setInputDraft(entry.text);
          }}
        />
        <NativeChatComposer {...props} starterTemplates={centered ? <TaskShortcuts disabled={!canWrite} onUseTemplate={prefill} /> : undefined} />
        <ChatNetworkNotice offline={sendDisabledReason === "chatEntry.offline"} draft={props.inputDraft}
          storedForTab={props.draftStoredForTab} editor={props.composerInputRef} />
        <div className={cn("flex min-w-0 items-center justify-between gap-3 text-12 text-muted-foreground", composerFooterVisible ? "mt-2" : "hidden")}>
          {runningReplyAck !== null ? (
            <span data-testid="chat-task-workbench-composer-running-reply-ack">{runningReplyAck}</span>
          ) : sendDisabledReason !== null
            && sendDisabledReason !== RECORDING_SEND_REASON
            && sendDisabledReason !== "chatEntry.offline"
            && (sendDisabledReason !== EMPTY_INPUT_REASON || emptySendHint)
            && !attach.hasUploading ? (
            <span data-testid="chat-task-workbench-composer-send-disabled-reason">
              {sendDisabledReason === EMPTY_INPUT_REASON && props.inputDraft.length > 0
                ? <span role="status">{t("chatEntry.blank")}</span> : t(sendDisabledReason)}
            </span>
          ) : null}
        </div>
        <ChatAttachmentDock ctl={attach} open={attachOpen} disabled={attachDisabled} onClose={() => setAttachOpen(false)} />
        </div>
      </div>
      {panelActiveFiles.length > 0 ? (
        <div className="min-w-0 flex-1">
          {/* 2026-08-30 -- 只剩 `source !== "agent_run_output"` 的文件走这一列
              （`chat_upload`/`artifact_pin`，目前生产环境没有真实生产者，见
              `ProducedFilesCtx` 头注）。`agent_run_output` 已经改挂到产出它的消息下面
              （`ProducedFileInlineCard`，`V2AssistantMessageImpl` 消费 `ProducedFilesCtx`）。
              `chatThreadIdRef.current` 是渲染时刻的值（ref 不触发重渲染，见该 ref
              自己的头注），与上面 `artifactLandingContextValue` 同一条读法。 */}
          <ActiveFilePanel files={panelActiveFiles} threadId={chatThreadIdRef.current} />
        </div>
      ) : null}
    </div>
  );
}
