"use client";
import { ReplyCollaboration } from "./workbench/reply-collaboration";
import { MESSAGE_ANCHOR_ATTR } from "@/lib/chat-message-focus";
import { useChatEntryLayout } from "./chat-entry-layout";
import { cn } from "@/lib/utils";
import type { ChatOwnedMessage } from "@/lib/chat-runtime-display";

import { AgentIdentityRow, AssistantIdentityDrawnContext, shouldShowAssistantIdentity } from "./copilotkit-v2-agent-identity";
import * as React from "react";
import { requestsBriefReply, userFollowUps } from "@/lib/chat/reply-experience";
import { useI18n } from "@/lib/i18n/provider";
import { CitationList, PersistedMessageCitationScope } from "@/components/chat/message-citations";
import { MessageRunContext, RunTraceCoveredContext, isDecisionTool, isInlineNoticeTool } from "@/lib/chat-workbench/trace-context";
import { ESCALATE_TOOL_NAME } from "@/lib/agent-escalation";
import { toolPreambleCall, useLiveMessages } from "@/lib/chat-workbench/tool-preamble";
import { isHandoffCardNarration } from "@/lib/chat-workbench/handoff-narration";
import { RunEscalationRecords } from "@/components/chat/agent-escalation-card";
import { Wrench, ChevronDown, ChevronUp, X } from "lucide-react";
import {
  CopilotChatAssistantMessage,
  CopilotChatToolCallsView,
} from "@copilotkit/react-core/v2";
import { hasCompletedCanvas } from "@/lib/chat-workbench/streamed-canvas";
import { MarkdownMessage } from "@/components/chat/markdown-message";
import {
  CopilotKitV2CopyButton,
  useMessageToolbar,
  CopilotKitV2MessageExtraActions,
  useCopilotKitV2MessageActions,
  CopilotKitV2MessageLandingPanel,
} from "@/components/chat/copilotkit-v2-message-actions";
import { ProducedFileInlineCard } from "@/components/chat/produced-file-inline-card";
import { TurnMemoryLine } from "@/components/chat/knowledge/turn-memory-line";
import type { ActiveFile } from "@/lib/agui-file-events";

/**
 * 2026-08-30（引用文件规模纪律拆分）—— 本文件从 `copilotkit-v2-panel.tsx` 拆出：
 * `V2MarkdownRenderer`/`ArtifactLandingCtx`/`V2AssistantMessage`/`FollowUpSuggestions`
 * 只消费 props 与自己的 context，不闭包依赖 `CopilotKitV2PanelBody` 的任何内部
 * 状态，天然可独立成文件。原文件当时已过 2000 行的业务源文件规模上限（AGENTS.md
 * 硬约束）。行为逐字节未变，唯一改动是文件边界与 import 路径——`ArtifactLandingCtx.
 * Provider` 仍由 `copilotkit-v2-panel.tsx` 的 JSX 包裹（那部分状态在那一层），
 * 这里只搬 Context 对象本身与消费它的组件。
 *
 * `CopilotChatAssistantMessage` 的 `markdownRenderer` slot 替换实现——见
 * `copilotkit-v2-panel.tsx` 文件头 "DA-19b 消息渲染迁移"整段。类型直接取自框架自己
 * 导出的默认实现（`CopilotChatAssistantMessage.MarkdownRenderer`），不是手抄一份
 * 容易漂移的签名；只用其中的 `content`，其余 Streamdown 专属渲染选项（`shikiTheme`
 * 等）本组件不消费，因为渲染管线换成了 `MarkdownMessage`（react-markdown + mermaid
 * fabric），不是 Streamdown 的产物，这些选项对它没有意义。
 *
 * issue #2070 —— `threadId`/`messageId`/`bearer` 现在是可选透传参数：这条通道此前只转
 * `content`，`MarkdownMessage → ChatCanvasFabric`/`ChatDiagramFabric` 因此拿不到落地
 * 产物所需的三要素，画布/mermaid 图编辑保存后退回"本地演示"（只更新内存 state，从不
 * 调 `landAsArtifact`），刷新必丢。三者由下面 `V2AssistantMessageImpl` 在 slot 边界之外
 * 另开的通道注入；这个组件本身仍然只认 `content` 是必需的，缺失三者时原样透传
 * `undefined` 给 `MarkdownMessage`——退回"本地演示"是它自己已有的诚实降级，这里不
 * 重复判断一次。
 */
function V2MarkdownRenderer({
  content,
  threadId,
  messageId,
  bearer,
  projectId,
  streaming = false,
}: React.ComponentProps<typeof CopilotChatAssistantMessage.MarkdownRenderer> & {
  threadId?: string;
  messageId?: string;
  bearer?: string;
  projectId?: string | null;
  streaming?: boolean;
}): JSX.Element {
  return (
    <div className="relative">
      <MarkdownMessage projectId={projectId ?? undefined} text={content} threadId={threadId} messageId={messageId} bearer={bearer} />
      {streaming && content.trim().length > 0 ? (
        <span
          aria-hidden="true"
          data-testid="chat-streaming-cursor"
          className="ml-1 inline-block h-3.5 w-1.5 animate-pulse rounded-full bg-primary align-middle"
        />
      ) : null}
    </div>
  );
}

/** Legacy messages without a durable run trace still use registered renderers in a
 * collapsed disclosure. Plan writes are excluded because the plan ledger is their
 * authoritative projection; decision tools stay visible until resolved. */
function V2ToolCallsView(
  props: React.ComponentProps<typeof CopilotChatToolCallsView>,
): JSX.Element | null {
  const { t } = useI18n();
  const covered = React.useContext(RunTraceCoveredContext);
  const allToolCalls = props.message.toolCalls ?? [];
  const decisionCalls = allToolCalls.filter((call) => isDecisionTool(call.function.name) || isInlineNoticeTool(call.function.name));
  // write_todos is projected into the durable plan ledger. Rendering its legacy
  // message card as well creates contradictory copies after updates and replay.
  const toolCalls = allToolCalls.filter((call) => !isDecisionTool(call.function.name) && !isInlineNoticeTool(call.function.name) && call.function.name !== "write_todos");
  const decisions = decisionCalls.length ? <CopilotChatToolCallsView {...props} message={{ ...props.message, toolCalls: decisionCalls }} /> : null;
  const [expanded, setExpanded] = React.useState(false);
  // `React.useId()`：同一个组件实例在其生命周期内稳定不变（`aria-controls`
  // 引用的 id 不会在重渲染之间跳变），且天然跨组件实例互不相同（同一屏多条
  // 消息各自的折叠面板不会撞 id）。
  const groupId = React.useId();

  if (toolCalls.length === 0 || covered) return decisions;
  return (
    <>
    {decisions}
    <div
      className="flex flex-col rounded-card border border-border-subtle bg-card shadow-sm"
      data-testid="copilotkit-v2-tool-calls-group"
      data-tool-calls-count={toolCalls.length}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        aria-controls={groupId}
        data-testid="copilotkit-v2-tool-calls-group-toggle"
        className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-11 text-muted-foreground transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Wrench aria-hidden className="h-3 w-3 shrink-0" />
        <span className="min-w-0 flex-1 text-left">
          {expanded ? t("chatTools.disclosureCollapse") : t(toolCalls.length === 1 ? "chatTools.disclosureCount.one" : "chatTools.disclosureCount", { count: toolCalls.length })}
        </span>
        {expanded
          ? <ChevronUp aria-hidden className="h-3 w-3 shrink-0" />
          : <ChevronDown aria-hidden className="h-3 w-3 shrink-0" />}
      </button>
      {/* `id` 恒定存在（不随 `expanded` 卸载）：`aria-controls` 引用的元素必须真的在
          DOM 里，辅助技术才能建立"这个按钮控制那个区域"的关系；折叠态用 `hidden`
          属性隐藏内容，而不是整段不渲染——两者对视觉的效果一样，但前者保留了
          可引用、可查询的元素，后者会让 `aria-controls` 指向一个不存在的 id。 */}
      <div
        id={groupId}
        role="region"
        aria-label={t("chatTools.disclosureDetails")}
        hidden={!expanded}
        className="flex max-h-64 flex-col gap-1.5 overflow-y-auto border-t border-border-subtle p-2"
        data-testid="copilotkit-v2-tool-calls-group-body"
      >
        <CopilotChatToolCallsView {...props} message={{ ...props.message, toolCalls }} />
      </div>
    </div>
    </>
  );
}

/**
 * issue #2070 —— `threadId`/`bearer` 供 `V2AssistantMessageImpl` 里的落地产物接线用。
 * 单独开一个 context 而不是塞进旁边 `CopilotKitV2MessageActionsContextValue`
 * （`copilotkit-v2-message-actions.tsx`，CK-P3 owns 的文件）：那个 context 的职责是
 * "消息级操作"（复制/评分/反馈），落地产物是另一件事，混进去会让那个文件的读者以为
 * 评分/反馈也要关心 threadId——两件事只是恰好都要挂在 `assistantMessage` slot 上，
 * 不是同一份数据。
 *
 * ⚠ `Provider` 挂在 `copilotkit-v2-panel.tsx`（`value` 来自那一层的
 * `artifactLandingContextValue`），这里只导出 Context 对象本身供该处 `.Provider`
 * 与本文件内 `V2AssistantMessageImpl` 的 `React.useContext` 两侧共用。
 */
export const ArtifactLandingCtx = React.createContext<{ threadId: string | undefined; bearer: string | undefined; projectId?: string | null }>({
  threadId: undefined,
  bearer: undefined,
});

/**
 * 2026-08-30 人类裁决（"不要在中间加这个 column 来可视化，下载链接要在 message
 * 上"）—— agent 沙箱产出（`source: "agent_run_output"` 的 `file_created` 事件，
 * DA-16 真实生产者）此前跟其他来源的活动文件一起喂给 `ActiveFilePanel`
 * （`copilotkit-v2-panel-body.tsx`），渲染成聊天主区旁边的第二列。这类文件是生产
 * 环境里**目前唯一**真实会出现的 `activeFiles`（`chat_upload`/`artifact_pin` 两个
 * source 至今没有真实生产者，见 `agui-file-events.ts` 头注），所以那一列在人类实测
 * 里几乎每次生成 PDF/DOCX/XLSX/PPTX 都会弹出来——正是被反馈的那个"中间 column"。
 *
 * 裁决改成：这类文件的下载卡片挂到**产出它的那条助手消息**下面（本文件下方
 * `V2AssistantMessageImpl` 消费这个 context，按 `messageId` 精确过滤——
 * `AguiFileCreatedValue` 契约同批新增了 `messageId` 字段），不再单独占一列。
 * `ActiveFilePanel` 组件本身不删：它是 `chat_upload`/`artifact_pin` 未来真实
 * 生产者的既有消费端实现，只是 `agent_run_output` 不再路由给它（见
 * `copilotkit-v2-panel-body.tsx` 对应渲染处的 `panelFiles` 过滤）。
 *
 * `Provider` 挂在 `copilotkit-v2-panel-body.tsx`（那一层持有 `activeFiles` state），
 * 这里只导出 Context 对象本身，与上面 `ArtifactLandingCtx` 同一条分工理由：单独
 * 开一个 context 而不是塞进别处，因为这是另一件事，只是恰好都要挂在
 * `assistantMessage` slot 上。
 */
export const ProducedFilesCtx = React.createContext<{
  readonly files: readonly ActiveFile[];
  readonly threadId: string | null;
}>({ files: [], threadId: null });

/**
 * CK-P3（issue #2054）—— `assistantMessage` **整组件** slot 的替换实现。
 *
 * ## 为什么必须接在这一层（而不是继续用 `markdownRenderer`）
 *
 * `markdownRenderer` 子 slot 的 props 只有 `content`，**没有 `messageId`**——逐条操作
 * 在那一层接不上，#2046 已把这条路排除，别再从那里进。`CopilotChatAssistantMessageProps`
 * 在整组件这一层携带 `message`（读框架 `.d.mts` 类型确认，不是猜的）。
 *
 * ## 内部仍然渲染框架自己的 `CopilotChatAssistantMessage`
 *
 * 不另写一个气泡：那会让两条轨道的消息渲染各自漂移。这里只做四件加法——
 *   ① `markdownRenderer` 仍换成本仓 `MarkdownMessage`（DA-19b 的 markdown + mermaid
 *      fabric 能力不能因为多包了一层就回退）；
 *   ② `copyButton` 换成带本仓锚点的外观（**复用框架绑好的 `onClick`**，复制这件事
 *      本身没有第二份实现）；
 *   ③ `additionalToolbarItems` 挂上「对 agent 提反馈」+ 👍/👎 评分；
 *   ④（issue #2070）`markdownRenderer` 额外注入 `threadId`/`messageId`/`bearer`，
 *      画布/mermaid 图编辑保存才能真正落库而不是退回"本地演示"；
 *   ⑤（issue #2052，CK-P7）气泡下方再挂一个兄弟节点 `CopilotKitV2MessageLanding`，
 *      「落地为产物」的三态交互——块级 UI，进不了①③已占的行内 slot。
 *
 * ## （issue #2070）`messageId` 为什么要经 `identity.resolve`，不能直接用 `props.message.id`
 *
 * `props.message.id` 是 `agent.messages` 里的**视图** id——本轮流式到达的 assistant
 * 消息，这个 id 是 wire 上的临时聚合 id，`chat_messages` 里没有这一行（见
 * `lib/copilotkit-v2-message-identity.ts` 文件头的完整取证，CK-P3 评分入口踩过同一个
 * 坑）。直接拿它去调 `landAsArtifact`，在"AI 刚回复完、立刻点保存"这条最常见路径上
 * 会 404——那正是本仓反复禁止的「点了才报错的假按钮」。这里复用同一份已经接好的
 * `useCopilotKitV2MessageActions().identity`（CK-P3 已建的索引，不是重新做一份平行的
 * 解析逻辑），拿不到真实主键时 `resolve` 回答 `null`，`messageId` 就诚实地是
 * `undefined`——`MarkdownMessage` 自己的 `canPersist` 判定会据此退回"本地演示"，不是
 * 在这一层再判一次。
 *
 * ## ⚠ 框架自带的 👍/👎 刻意不启用
 *
 * `CopilotChatAssistantMessage` 有 `onThumbsUp`/`onThumbsDown` 回调，看起来正好。但它们
 * 是"点一下就完事"的形状，而本仓的 👎 允许（可选地）填一句理由——`MessageRating`
 * 的整个交互（待改进 → 理由输入 → 提交 → 「已记录」/「未计入 skill 满意度」）塞不进
 * 一个 onClick。接了框架回调就等于把 F176 采集侧砍成半个，所以走
 * `additionalToolbarItems` 用完整的 `MessageRating`；框架那两个按钮不传回调也不传
 * slot，于是（读框架实现：`(onThumbsUp || thumbsUpButton) && ...`）根本不渲染，
 * 不会出现两套 👍/👎 并排。
 */
function V2AssistantMessageImpl({
  identityInTrace = false, ...props
}: React.ComponentProps<typeof CopilotChatAssistantMessage> & { identityInTrace?: boolean }): JSX.Element {
  const messageId = props.message.id;
  // issue #2070 —— 见上方"messageId 为什么要经 identity.resolve"一段。`actionsCtx` 在
  // 生产路径下恒非 null（渲染点始终包在 `CopilotKitV2MessageActionsProvider` 里）；
  // 组件测试直接渲染这个 slot、不包那层 provider 时 `useCopilotKitV2MessageActions()`
  // 按其自身既有约定返回 null，这里同样如实退回"落不了地"，不是另造一条兜底路径。
  const toolbar = useMessageToolbar("assistant");
  const actionsCtx = useCopilotKitV2MessageActions();
  // 2026-09-02 —— 改用 `resolvePersisted`，不再是 `resolve`：这个 id 的下游是
  // `landAsArtifact`（图表/画布 modal 的「保存」+ G1 读回），服务端只要求消息真实
  // 存在，**不**要求 `agentRunId` 归因（见 `lib/copilotkit-v2-message-identity.ts`
  // 对两个出口的取证）。此前走评分专用的 `resolve`，一条没有 `agentRunId` 的历史
  // agent 消息里的图表会被静默判成"落不了地"——「保存」退回本地演示、刷新后编辑
  // 全丢，而它本来完全可以持久化。
  const realMessageId = actionsCtx?.identity.resolvePersisted(messageId) ?? undefined;
  const { threadId: artifactThreadId, bearer: artifactBearer, projectId: artifactProjectId } = React.useContext(ArtifactLandingCtx);
  // issue #2052（CK-P7）—— 正文取自框架给的这条消息本身，与气泡里渲染的是同一份，
  // 不另找一处读。
  const text = typeof props.message.content === "string" ? props.message.content : "";
  /**
   * issue #2307（3/3 稳定复现，#2300 引入的回归）—— 框架 `CopilotChatAssistantMessage`
   * 内部有一条我们够不着的门：`shouldShowToolbar = toolbarVisible && hasContent &&
   * !(isRunning && isLatestAssistantMessage)`（读框架编译产物
   * `copilotkit-nRjRp2_5.mjs` 确认，不是猜测）。这条门是**整个 toolbar 容器**的
   * mount/unmount 开关，为 false 时 `additionalToolbarItems`（含下面
   * `CopilotKitV2MessageLandingTrigger`）连 DOM 都不进去，不是 CSS 隐藏。
   *
   * #2300 之前，「落地为产物」的入口是气泡下方一个独立的兄弟节点，不经过这条门，
   * 所以从不受它影响。#2300 把入口挪进了 `additionalToolbarItems`（人类反馈：应该
   * 和复制/反馈/评分同一排），这条耦合就第一次生效——而它与后端协议的时序对不上：
   * `chat_message_id` 映射事件（`lib/copilotkit-v2-message-identity.ts` 文件头）是
   * 在 run **succeeded 之后、`RUN_FINISHED` 之前**发的，也就是说"这条消息已经真实
   * 落库、可以被落地为产物"这件事，可能发生在客户端 `agent.isRunning` 还没翻回
   * `false` 的那个窗口内——恰好是 `isRunning && isLatestAssistantMessage` 为真、
   * 框架判定"整条 toolbar 都不该出现"的那一刻。真实实测里这不是"稍等一下就出现"的
   * 抖动：只要期间没有别的状态变化触发这条消息重渲染，它会一直卡在"已经可以落地、
   * 但入口没画"这个状态，用户看到的就是 issue 描述的"入口整个消失"。
   *
   * 修法：`isRunning` 只应该表达"这条消息的正文还在流式变化，此刻操作它不安全"，
   * 而 `resolvePersisted` 已经是本文件既有的、更权威的"这条消息是否已经是一行真实
   * `chat_messages` 记录"的判据（CK-P7 落地入口自己就用它，见
   * `copilotkit-v2-message-actions.tsx` 的 `resolveLandableMessage`）。一旦这条消息
   * 已经解析出真实落库 id，就不该再被"协议层的 RUN_FINISHED 还没到"卡住——内容和
   * 落库 id 都已经是终态，继续隐藏整条 toolbar（连复制都点不了）不是保护用户，是
   * 一个纯粹的时序假象。这里只对**这一条消息**改写 `isRunning`，不影响 `agent`
   * 本身的运行状态（composer 的禁用、"…"文案等别处读的仍是原始 `agent.isRunning`）。
   */
  const persistedMessageId = actionsCtx?.identity.resolvePersisted(messageId) ?? null;
  const effectiveIsRunning = props.isRunning && persistedMessageId === null;
  /**
   * 2026-08-30 —— 见 `ProducedFilesCtx` 自己的文档。按 `persistedMessageId`（真实
   * `chat_messages.id`）过滤，不是上面的 `realMessageId`（`resolve`，不保证已落库）
   * ——`file_created` 事件的 `messageId` 字段本来就是产生端从 `resultMessageId`
   * （一条已落库的 assistant 消息）填的，`resolvePersisted` 与它是同一个判据。
   * 消息还没解析出持久化 id 时 `persistedMessageId` 是 `null`，过滤结果恒为空数组——
   * 不会把这批文件错配给还没落库的那条消息。
   */
  const { files: producedFilesAll, threadId: producedFilesThreadId } = React.useContext(ProducedFilesCtx);
  const producedFiles = React.useMemo(
    () => (persistedMessageId === null ? [] : producedFilesAll.filter((f) => f.messageId === persistedMessageId)),
    [producedFilesAll, persistedMessageId],
  );
  /**
   * issue #2132（真实 devapp 实测：打字/滚动时消息区画布内容闪烁，续 #2096）—— 这是
   * #2096 那次 memo 化之外**另一处、更严重**的同类根因，不是同一个 bug 的残留。
   *
   * `markdownRenderer`/`copyButton` 这两个 slot 的静态类型是 `SlotValue<C> = C |
   * string | Partial<ComponentProps<C>>`——直接传一个箭头函数（不是一个"部分 props"
   * 对象）落在 `C` 这个分支：框架把它当作**整个 slot 的替换组件本身**，内部执行的是
   * `const MarkdownRenderer = markdownRenderer ?? Default; <MarkdownRenderer {...} />`
   * 这类"把 slot 值当组件类型用"的写法（读框架 `CopilotChatAssistantMessage` 源码
   * 确认，不是猜测）。此前这里每次 `V2AssistantMessageImpl` 重渲染（打字/滚动/任何
   * 会让这条消息重渲染的状态变化）都创建一个**新的箭头函数**——对 React 来说这是
   * "组件类型变了"，不是"props 变了"：reconciler 判定为整棵子树需要卸载重建，不是
   * 更新。子树里正是 `ChatDiagramFabric`/`ChatCanvasFabric` 渲染出的 fabric canvas
   * ——每次都被真的销毁、重新建一个新 canvas、重新解析一遍 mermaid，这才是用户看到
   * 的"画布内容闪烁"里最直接、最剧烈的那一层（#2096 修的 context value 引用稳定性
   * 只解决了"这条消息组件要不要重渲染"，没有解决"重渲染之后这两个 slot 组件的身份
   * 还是不是同一个"——两处是同一类问题的两层，缺一不成立）。
   *
   * 修法：`useCallback` 稳定这两个函数的引用身份，只在真正相关的值
   * （`artifactThreadId`/`realMessageId`/`artifactBearer`/`messageId`）变化时才
   * 重建——多数情况下这条消息重渲染时这些值都没变，两个 slot 组件因此维持"同一个
   * 组件类型"，React 走更新路径而不是卸载重建，canvas 不再被销毁重造。
   */
  const isLatestAssistantMessage = React.useMemo(() => {
    const list = props.messages ?? [];
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const m = list[i];
      if (m && m.role === "assistant") return m.id === messageId;
    }
    return false;
  }, [props.messages, messageId]);
  const isActivelyStreaming = Boolean(effectiveIsRunning && isLatestAssistantMessage);
  const markdownMetaRef = React.useRef({
    threadId: artifactThreadId,
    messageId: realMessageId,
    bearer: artifactBearer,
    projectId: artifactProjectId,
    streaming: isActivelyStreaming,
  });
  markdownMetaRef.current = {
    threadId: artifactThreadId,
    messageId: realMessageId,
    bearer: artifactBearer,
    projectId: artifactProjectId,
    streaming: isActivelyStreaming,
  };
  const markdownRenderer = React.useCallback(
    (rendererProps: React.ComponentProps<typeof CopilotChatAssistantMessage.MarkdownRenderer>) => (
      <V2MarkdownRenderer
        {...rendererProps}
        threadId={markdownMetaRef.current.threadId}
        messageId={markdownMetaRef.current.messageId}
        bearer={markdownMetaRef.current.bearer}
        projectId={markdownMetaRef.current.projectId}
        streaming={markdownMetaRef.current.streaming}
      />
    ),
    [],
  );
  const copyButton = React.useCallback(
    (copyProps: React.ComponentProps<typeof CopilotChatAssistantMessage.CopyButton>) => (
      <CopilotKitV2CopyButton onClick={copyProps.onClick} messageId={messageId} />
    ),
    [messageId],
  );
  const traceCovered = React.useContext(RunTraceCoveredContext);
  const runId = React.useContext(MessageRunContext);
  // UIUX r5：转交请求的前导语「正在提交转交请求。」只要其后（或同条）存在 request_handoff 调用——
  // 待确认（interrupt，尚无结果）或已有结果都算——就不画：确认卡 / 「没有转交」提示条已表达状态。
  // uiux-r3 #4.2 / r4：升级调用的待决旁白同理（实时流里前导语与调用是两条消息，读实时消息列表判定）。
  const liveMessages = useLiveMessages(props.messages);
  const handoffPreamble = toolPreambleCall(props.message, liveMessages, isInlineNoticeTool);
  const handoffPreambleSettled = handoffPreamble !== null && text.trim() !== "";
  const handoffNarration = isHandoffCardNarration(props.message as never, liveMessages);
  const escalatePreamble = toolPreambleCall(props.message, liveMessages, (name) => name === ESCALATE_TOOL_NAME) !== null;
  // 规则：所有 hook 都在此之前调用；下面的提前返回只许放在这一行之后（合并分支新增 hook 时加在本行之前）。
  if (((handoffPreambleSettled && (props.message.toolCalls ?? []).length === 0) || (handoffNarration && producedFiles.length === 0)) ) return <></>;
  if ((isPendingToolStatement(props.message) || escalatePreamble) && producedFiles.length === 0) return <></>;
  // 2026-09-27 devapp 实测：用户提问后到执行轨迹之间一大片空白。每一步"只调工具、不说话"
  // 的 assistant 消息，正文为空、工具调用又已由执行轨迹承载（`V2ToolCallsView` 返回
  // null），可框架的消息外壳 + 空 markdown 容器照样占一格——20 次工具调用就叠出一屏空白。
  // 这类消息没有任何可见内容，整条不渲染；待决策的工具卡与产出文件仍照常显示。
  if ((isInvisibleToolOnlyMessage(props.message, text, traceCovered) || isProcessNarration(props.message, text, traceCovered))
    && producedFiles.length === 0) return <></>;
  // UIUX r6 屏 5：复述确认卡的转交旁白不渲染，也不该算「已画过身份头」——按同一判据把它们排除在外。
  const identityShown = shouldShowAssistantIdentity(props.message, props.messages, (m) => isHandoffCardNarration(m as never, liveMessages));
  return (
    // issue #2132（真实 devapp 实测：消息操作条位置不对）—— `gap-1` 收紧自
    // 此前的 `gap-1.5`：框架自己的 toolbar（复制/反馈/评分）与下面「落地为产物」
    // 是两个物理上分开的节点（CK-P3/CK-P7 各自的加法，见下方注释），够不着把两者
    // 塞进同一个 flex 容器统一对齐——但把间距收紧到跟框架 toolbar 内部同一量级，
    // 至少让它们读作"同一条消息下的连续操作区"，不是两个不相关的独立区块。
    // issue #4244：已落库回答的引用（`ThreadCitationsProvider`，来自 `getThread`）——正文 `[n]`
    // 可点 + 气泡下方紧凑列表；流式中/无引用时不建作用域，渲染不变。
    <PersistedMessageCitationScope messageId={persistedMessageId}>
    <AssistantIdentityDrawnContext.Provider value={identityInTrace || identityShown}>
    <div className="flex min-w-0 flex-col gap-1" {...{ [MESSAGE_ANCHOR_ATTR]: persistedMessageId ?? undefined }}
      data-chat-latest={liveMessages.at(-1)?.id === messageId || undefined}>
      {identityShown && !identityInTrace ? <AgentIdentityRow agentId={actionsCtx?.agentId} runId={runId} /> : null}
      {runId && identityShown ? <RunEscalationRecords runId={runId} /> : null}
      <CopilotChatAssistantMessage
        {...props}
        // issue #2307 —— 见上方 `effectiveIsRunning` 的完整推理：只对这一条消息
        // 覆盖框架自己的"是否还在跑"判断，落库 id 一旦解析出来就不再让协议层
        // `RUN_FINISHED` 的到达时序卡住整条 toolbar（含下面的落地入口）。
        {...(handoffPreambleSettled ? { message: { ...props.message, content: "" } } : {})}
        isRunning={effectiveIsRunning}
        markdownRenderer={markdownRenderer}
        copyButton={copyButton}
        toolbar={toolbar}
        toolCallsView={V2ToolCallsView}
        additionalToolbarItems={
          <CopilotKitV2MessageExtraActions messageId={messageId} projectId={artifactProjectId} text={text} />
        }
      />
      <CitationList />
      {persistedMessageId && artifactThreadId && artifactBearer && liveMessages.at(-1)?.id === messageId &&
        !handoffPreambleSettled && !handoffNarration && !isActivelyStreaming && (
          <ReplyCollaboration
            messageId={persistedMessageId} threadId={artifactThreadId} bearer={artifactBearer}
            projectId={artifactProjectId ?? null} text={text}
          />
        )}
      {/* issue #2052（CK-P7）—— 打开后的表单/提交中/出错/完成四态，需要的宽度进不了
          行内工具栏，所以仍作为气泡的兄弟节点挂在下面（未打开时它自己不渲染任何东西，
          见 `MessageLandingPanel`）。⚠ 这不是第二层 slot 包装：`assistantMessage` slot
          全仓只在本组件换这一次。它的 `messageId` 传的是视图 id（不是上面 #2070 已解析
          出的 `realMessageId`）——`CopilotKitV2MessageLandingPanel`/`Trigger` 内部自己经
          `identity.resolvePersisted` 二次解析（见 `copilotkit-v2-message-actions.tsx`），
          两处解析口径不同（`resolve` vs `resolvePersisted`），不能共用同一个已解析结果。 */}
      <CopilotKitV2MessageLandingPanel messageId={messageId} text={text} />
      {/* 2026-08-30 人类裁决——agent 沙箱产出的可下载文件（PDF/DOCX/XLSX/PPTX…）挂在
          这条消息下面，不再单独占一个中间列。见 `ProducedFilesCtx` 头注。 */}
      {producedFiles.length > 0 ? (
        <div className="flex flex-wrap gap-2" data-testid="chat-produced-files-inline">
          {producedFiles.map((file) => (
            <ProducedFileInlineCard key={file.uri} file={file} threadId={producedFilesThreadId} />
          ))}
        </div>
      ) : null}
      {/* phase-18 F09 / U-1 —— 回答下「已记下 N 条 · 查看 · 撤销」。只在这条回答已落库
          （`persistedMessageId` 解析出来 = 正文已说完）且有线程时挂载；取数在组件内异步做，
          不阻塞本条消息渲染，没记下东西时它自己什么都不画。 */}
      {persistedMessageId !== null && artifactThreadId ? (
        <TurnMemoryLine threadId={artifactThreadId} messageId={persistedMessageId} />
      ) : null}
    </div>
    </AssistantIdentityDrawnContext.Provider>
    </PersistedMessageCitationScope>
  );
}

/** 正文为空、且每个工具调用都不会在消息里画出任何东西（已被执行轨迹承载，或是由计划
 * 账本承载的 `write_todos`）。待决策的工具调用会画确认卡，不算。 */
export function isInvisibleToolOnlyMessage(
  message: { toolCalls?: readonly { function: { name: string } }[] },
  text: string,
  traceCovered: boolean,
): boolean {
  const calls = message.toolCalls ?? [];
  if (text.trim() !== "" || calls.length === 0) return false;
  return calls.every((call) => !isDecisionTool(call.function.name) && !isInlineNoticeTool(call.function.name) && (traceCovered || call.function.name === "write_todos"));
}

/** 2026-09-27 人类反馈（截图：计划执行时正文里一段段「现在开始用 pptxgenjs…」「PPT 文件已生成，
 * 现在进行渲染验证。」「渲染成功，13 页…」，「感觉很乱」「不要把细节给用户看」）。
 *
 * 一边说话、一边调工具的 assistant 消息是**过程旁白**：它说的就是那次工具调用在干什么，而
 * 那次调用已在执行轨迹里（`traceCovered`）。正文只留给回答本身——没有工具调用的消息。
 * 不算旁白的：会画确认卡的决策工具、只写计划的 `write_todos`（常与收尾回答同条出现）。 */
/** uiux-r3 #4.2：结果会以另一条回答 + 卡片/记录出现的工具——它们调用时附带的正文只是待决旁白。 */
export function isPendingToolStatement(message: { toolCalls?: readonly { function: { name: string } }[] }): boolean {
  return (message.toolCalls ?? []).some((call) => call.function.name === ESCALATE_TOOL_NAME);
}

export function isProcessNarration(
  message: { toolCalls?: readonly { function: { name: string } }[] },
  text: string,
  traceCovered: boolean,
): boolean {
  const calls = message.toolCalls ?? [];
  if (!traceCovered || text.trim() === "") return false;
  if (calls.some((call) => isDecisionTool(call.function.name))) return false;
  return calls.some((call) => call.function.name !== "write_todos") && !hasCompletedCanvas(text);
}

/**
 * slot 的静态类型是 `SlotValue<typeof CopilotChatAssistantMessage>`——即它要的不只是
 * 一个组件函数，还包括挂在同名命名空间上的那些子组件（`MarkdownRenderer`/`Toolbar`/
 * `CopyButton`/…）。`Object.assign` 把框架那份**原样**搬到包装组件上，而不是用一个
 * `as` 断言糊过去：断言只是让编译器闭嘴，任何真的去读 `.CopyButton` 的调用点（框架
 * 内部就有）会在运行期拿到 `undefined`。
 */
export const V2AssistantMessage = Object.assign(
  V2AssistantMessageImpl,
  CopilotChatAssistantMessage,
);

/** A contextual chip with a caller-owned action, such as generating a persona summary. */
export interface LocalSuggestionChip {
  /** 同时也是渲染出来的 `data-testid`，逐字不加前缀。 */
  readonly id: string;
  readonly label: string;
  readonly labelMessage?: ChatOwnedMessage;
  readonly onSelect: () => void;
  readonly disabled?: boolean;
  /**
   * issue #2694 修复——「关闭/忽略」这条 chip 的入口。`undefined` = 不渲染关闭
   * 按钮（此前的行为，仍是默认值，调用方不传就不会多一个按钮出来）；调用方按自己
   * 的规则决定"关闭后要不要再出现"（`copilotkit-v2-panel-body.tsx` 的
   * `dismissPersonaSuggestion` 会持久化到 `localStorage`），本组件只负责渲染
   * 按钮、把点击转发出去，不判断"关闭意味着什么"——与 `onSelect` 同一条纪律
   * （调用方按自己的规则算好，本组件只管渲染）。
   */
  readonly onDismiss?: () => void;
}

export function FollowUpSuggestions({
  prompt,
  suggestions: rawSuggestions,
  isLoading,
  disabled,
  onSelect,
  localSuggestions = [],
}: {
  prompt?: { id: string; content?: unknown } | undefined;
  suggestions: readonly string[];
  isLoading: boolean;
  disabled: boolean;
  onSelect: (text: string) => void;
  localSuggestions?: readonly LocalSuggestionChip[];
}): JSX.Element | null {
  const { t } = useI18n();
  const mainChat = useChatEntryLayout() !== null;
  const suggestionStyle = mainChat
    ? "rounded-control bg-muted text-13 text-secondary-foreground hover:bg-accent hover:text-accent-foreground"
    : "rounded-full border border-border-subtle bg-card text-12 text-background-foreground shadow-sm";

  const suggestions = userFollowUps(rawSuggestions);
  const brief = typeof prompt?.content === "string" && requestsBriefReply(prompt.content);
  if (suggestions.length === 0 && (brief || !isLoading) && localSuggestions.length === 0) return null;

  const choices = (
    <div
      data-testid="copilotkit-v2-suggestions"
      className="flex flex-wrap gap-2"
      aria-busy={isLoading}
    >
      {/* issue #2703——两组建议 chip 原来写的是 Tailwind 内建 `text-xs`（12px/16px 行高），
          不是本仓 `lib/font-scale.ts` 唯一事实源里的 `text-12`（12px/18px 行高）——同样
          是 12px 字号，行高/字距却跟全仓其余 12px 档位的文字不是同一份视觉，
          `lint-design.sh` 只扫 `text-<数字>`，扫不到这种内建类名，所以此前没被拦下。
          改成 `text-12`，与页面其余 12px 文字对齐。 */}
      {localSuggestions.map((chip) => (
        // issue #2694 修复——`onDismiss` 存在时多渲染一个关闭按钮。两个按钮
        // 并列包在一个 `inline-flex` 容器里，**不**把关闭按钮嵌进 `chip.onSelect`
        // 那个 `<button>` 内部——`<button>` 套 `<button>` 是无效 HTML（浏览器会把
        // 内层拆出去，点击区域行为不可预期），关闭按钮必须是外层同级的兄弟节点。
        <span key={chip.id} className={cn("inline-flex items-stretch overflow-hidden", suggestionStyle)}>
          <button
            type="button"
            data-testid={chip.id}
            disabled={disabled || chip.disabled}
            className={cn("px-3 text-left transition-colors duration-fast active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:bg-disabled disabled:text-disabled-foreground", mainChat ? "py-1.5" : "py-1 hover:bg-muted")}
            onClick={chip.onSelect}
          >
            {chip.labelMessage ? t(chip.labelMessage.key, chip.labelMessage.params) : chip.label}
          </button>
          {chip.onDismiss ? (
            <button
              type="button"
              data-testid={`${chip.id}-dismiss`}
              aria-label={t("chatInteractions.dismissSuggestion")}
              disabled={disabled}
              className="flex items-center border-l border-border-subtle px-1.5 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-background-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:bg-disabled disabled:text-disabled-foreground"
              onClick={chip.onDismiss}
            >
              <X aria-hidden className="h-3 w-3" />
            </button>
          ) : null}
        </span>
      ))}
      {suggestions.map((s, i) => (
        <button
          key={`${s}-${i}`}
          type="button"
          data-testid={`copilotkit-v2-suggestion-${i}`}
          disabled={disabled}
          className={cn("max-w-full px-3 text-left transition-colors duration-fast active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:bg-disabled disabled:text-disabled-foreground", suggestionStyle, mainChat ? "py-1.5" : "py-1 hover:bg-muted")}
          onClick={() => onSelect(s)}
        >
          {s}
        </button>
      ))}
    </div>
  );
  if (!brief) return choices;
  return (
    <details key={prompt?.id} data-testid="chat-brief-follow-ups">
      <summary className="cursor-pointer py-1 text-13 text-muted-foreground">{t("chatInteractions.suggestedQuestions")}</summary>
      {choices}
    </details>
  );
}
