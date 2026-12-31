"use client";

import { useBrowserTitle } from "@/components/system/browser-title";
import * as React from "react";
import { createPortal } from "react-dom";
import { useChatPrivacyEpoch } from "@/lib/chat/use-history-privacy";
import { ChatUploadProgress } from "./chat-upload-progress";
import { ChatEntryContext } from "./chat-entry-layout";
import { ChatConversationHeader } from "./chat-conversation-header";
import { useChatSessionPane } from "./use-chat-session-pane";
import { ChatShareButton } from "./chat-share-button";
import { ChatHandoffStream } from "@/components/chat/chat-handoff-panel";
import { handoffDraftText, type HandoffView } from "@/lib/agent-handoff";
import { seedComposerDraft } from "@/lib/chat-workbench/use-composer-draft";
import { displayConversationTitle } from "@/lib/thread-title-display";
import { useOptionalCopilotKitV2AgentSelection } from "@/lib/copilotkit-v2-agent-selection";
import { threadAudienceKey, useFiledThreads } from "./thread-preferences";
import { ThreadCitationsProvider } from "@/components/chat/message-citations";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Lock, PanelLeft, Search } from "lucide-react";
import { useThreadDiscovery, type SearchFilter } from "./thread-discovery";
import { ThreadDiscoveryRow } from "./thread-discovery-row";
import { CopilotKitV2Panel } from "@/components/chat/copilotkit-v2-panel";
import type { ChatMaterialsUploadPort } from "@/components/chat/chat-composer-attachments";
import {
  NewThreadButton, SidebarBrandHeader, ThreadCardButton,
} from "@/components/chat/thread-list-shell";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useSession } from "@/components/session/session-provider";
import { ProjectChatContextBar } from "@/components/chat/project-chat-context-bar";
import { ChatArtifactPreviewDialog } from "@/components/chat/chat-artifact-preview-dialog";
import { PanelResizeHandle } from "@/components/shell/panel-resize-handle";
import { CHAT_SESSION_WIDTH, readChatSessionWidth, writePanelWidth } from "@/lib/chat-workbench/panel-width";
import { ChatTaskInspector } from "@/components/chat/chat-task-inspector";
import type { PlanTodo } from "@/components/chat/agent-plan-panel";
import { Input } from "@/components/ui/input";
import {
  deleteThread, getAgentPanel, getThread,
  listThreadArtifacts, listThreadAttachments, renameThread, setThreadPinned, updateAgentRoster,
  type GetAgentPanelOut, type GetThreadOut, type ListThreadArtifactsOut,
  type ListThreadAttachmentsOut, type ListPersonalThreadsOut, type ThreadCard,
} from "@/lib/live-chat";
import { listWorkbenchThreads, workbenchThreadPath } from "@/lib/chat-workbench/project-scope";
import { THREAD_PAGE_SIZE, appendThreadPage, hasMorePages, refreshLimit } from "@/lib/chat-workbench/thread-pages";
import { useIntervalFocusRefresh } from "@/lib/chat-workbench/use-interval-focus-refresh";
import { useI18n } from "@/lib/i18n/provider";
import { OPEN_CHAT_DRAFT } from "@/lib/chat-draft-navigation";
import type { MessageKey } from "@/lib/i18n/messages";
import { describeMutateFailure } from "@/lib/chat-failure-copy";
import { listCapabilities, type CapabilityListing } from "@/lib/live-capabilities";
import { useReportShellBusy } from "@/lib/shell-busy";
import {
  deleteGuestThread,
  getGuestThread,
  hydrateGuestThreadDetailFromCore,
  hydrateGuestThreadsFromCore,
  isGuestLocalSession,
  listGuestThreads,
  renameGuestThread,
  setGuestThreadPinned,
} from "@/lib/guest-chat-store";
import {
  createDefaultPolicyForPreset,
  readCachedModelRoutingPolicy,
  isCloudWebRuntime,
  loadModelRoutingPolicy,
  saveModelRoutingPolicy,
  subscribeModelPolicyChange,
  type ModelRoutingPolicy,
} from "@/lib/model-routing-policy";
import { registerSessionCacheClearer } from "@/lib/session-cache-purge";

/**
 * issue #2021 —— CopilotKit v2（#2044 起原生住在 `/chat`）消息持久化 + 多线程管理外壳。
 *
 * ## 为什么是一个新组件，不是往 `copilotkit-v2-panel.tsx` 里堆
 *
 * `copilotkit-v2-panel.tsx` 已经 850+ 行，且它的职责是"驱动一条 CopilotKit 对话"
 * （`useAgent`/HITL/工具卡/语音输入……）。线程列表/新建/切换是**外壳**职责——与旧轨道
 * `personal-chat-screen.tsx` 把"消息面板"（`ChatLiveMessagePanel`）和"外壳"
 * （线程列表 + 路由）分成两个文件是同一个理由，同一个纪律（这里刻意复用旧轨道的外壳
 * 组件本身 `thread-list-shell.tsx`，不重新画一遍视觉）。
 *
 * ## 持久化 `chatThreadId` 复用旧轨道**同一张表**，不新建第二套存储
 *
 * `copilotkit-agui.controller.ts` 的 `runAguiBridgeTurn` 内部调用的正是
 * `mutateThread`（op:create, projectId:null）+ `acceptHumanMessage`——与旧轨道
 * `PersonalChatScreen`/`ChatLiveMessagePanel` 发消息走的**同一个** application 函数、
 * 同一张 `chat_threads`/`chat_messages` 表。这意味着：
 *   1. 「新建对话」只打开无 id 的草稿。实际请求由面板发起，取得真实 id 后才选中会话。
 *   2. 这里的线程列表直接调用旧轨道已有的 `listPersonalThreads`（`GET
 *      /chat/threads`）即可，返回的是该用户名下**全部**个人线程（不区分"从旧 UI
 *      创建的"还是"从这条新轨道创建的"——它们在后端语义上是同一种实体：一条个人
 *      对话线程，见 issue 描述与 `.harness/state/chat-feature-parity-gap-2026-08-25.md`
 *      第 1 项裁决记录）。这不是偷懒省事：如果为"CopilotKit 轨道的线程"另起一张表，
 *      才是真正的"同一事实两处声明"——同一个用户的同一条个人对话，不能因为这次是从
 *      哪个前端入口发的消息就分裂成两份历史。
 *
 * ## URL 同步用 `history.replaceState`，不用 `router.replace`
 *
 * 首次发消息时后端才创建线程（`resolveThreadId` 的 `null` 分支），resolvedThreadId
 * 通过 AG-UI `CUSTOM {name:"chat_thread_id"}` 事件异步到达，此时 assistant 回复可能
 * 仍在流式输出（SSE 连接还开着）。`router.replace` 会触发 Next App Router 的路由
 * 切换，把 `page.tsx` → `[threadId]/page.tsx` 之间的组件树重新挂载，直接打断正在飞
 * 的 SSE 连接、丢失尚未流完的回复。`window.history.replaceState` 只改地址栏，不触发
 * 任何 React 重挂载——地址栏因此始终反映"这条对话真实的持久化 id"，但当前这次
 * 流式回复不受影响；下次真正刷新页面时，浏览器按这个新地址重新加载，`[threadId]/
 * page.tsx` 才会用这个真实 id 挂载并从服务端回读历史。
 *
 * ## 项目线程录音归档
 *
 * 项目线程已统一进入此壳；顶部挂 ProjectChatContextBar（返回项目 + 项目名）；不再挂独立「会话录音」面板（#4744），录音只走 composer 的「语音」。
 * 个人线程缺少项目授权矩阵/保留期上下文，因此不提供该入口。
 *
 * ## issue #2053 CK-P8 的读侧接通了，写侧的缺口一并登记
 *
 * `chat_threads.archived` 真实存在、`getThread` 真实下发 ⇒ 只读态接的是真数据。
 * 但 `mutateThread.in.op` 只有 `create | rename | delete`——**契约里没有 archive
 * 操作**，用户从任何界面都归不了档；且 `ThreadCard`（列表项）没有 `archived` 字段，
 * 左栏无法给归档线程加标记。两处缺口都需要契约新增 + 签核，本 issue 不擅自加。
 *
 * 切换到**另一条**已有线程（`selectThread`）或点"新建对话"则用真正的 `router.push`——
 * 这两种操作本来就该是"离开当前对话、开始/进入另一条"，重新挂载面板（清空
 * `agent.messages`、给一个新的 CopilotKit 本地 `threadId`）正是期望行为，与
 * `copilotkit-v2-panel.tsx` 文件头「每次挂载是一次新对话语义」的既有纪律一致。
 */
/**
 * issue #2402 —— 模块级缓存，跨 `CopilotKitV2Shell` 的每一次挂载存活。
 *
 * ## 为什么需要它：#2403 只堵住了一半的洞
 *
 * #2403 修的是 `pushThreadRoute` 4 秒兜底退化成 `window.location.assign` 整页
 * 硬导航那条路径——但人类实测确认合入后症状原样复现，且是**每次点击都发生**，
 * 排查发现根因根本不在那条兜底路径：即使软导航全程正常（不到 4 秒、从未触发
 * `window.location.assign`），Next App Router 在 `/chat/[threadId]` 的两个不同
 * `threadId` 之间导航时，本组件（`app/chat/(v2)/[threadId]/page.tsx` 直接渲染的
 * page 级组件）本身就会被整体卸载重装——真栈浏览器验证过（`asideSameNode` 断言：
 * 切换前后 `<aside id={sessionPaneId}
        data-testid="copilotkit-v2-thread-sidebar">` 是两个不同的 DOM
 * 节点），不是"判据误判"，是 Next 路由树对这两个 page 模块渲染就没有做成同一个
 * 组件实例。`threads` state 因此每次都从 `null` 重新开始，侧栏骨架屏
 * （`data-testid="loading"`）随之重新出现——这才是"每点一次就整栏刷新"的真正来源。
 *
 * ## 为什么修法是"模块级缓存"，不是"把侧栏搬进 `(v2)/layout.tsx`"
 *
 * 后者（侧栏渲染从 layout 里出，脱离会被路由重挂载的 page 子树）是更"正统"的
 * 解法，但要求把本文件的侧栏 JSX、搜索/置顶/改名/删除/创建等全部交互状态拆到一个
 * 新组件、再重新打通与右栏面板共享 `selectedThreadId`/`reloadThreads` 的通道——
 * 对这个已经被多个在途 issue（#2072/#2094/#2075/#2068/#2052）并发触碰的热点文件
 * 是一次影响面大得多的结构改动，不是这条 bug 本身要求的最小修复。
 *
 * 模块级变量在浏览器里跨"组件卸载又重新挂载"存活（只要整个 JS 模块没有被重新
 * 加载——SPA 内路由切换不会重新加载模块，只有真整页刷新才会，那种情况下本来就该
 * 显示一次骨架，缓存也确实会被清空，行为正确）。重新挂载时用它作为 `useState`
 * 的**初始值**，新实例第一次渲染就直接画出已经有的列表，不经过 `null` 骨架屏这一
 * 帧；`reloadThreads` 仍然照常在每次挂载后台重新拉一次最新数据（保鲜），拿到结果
 * 后原地更新缓存——不是"读一次缓存就不再校验"，只是不再让用户在明知答案的情况下
 * 白等一轮网络请求。
 *
 * ⚠ 按 `bearer` 分 key：换一个人登录（同一个浏览器标签页内 `logout` 再登录）不得
 * 看见上一位用户缓存的线程列表——同 `rightKey`（`bearer+threadId`）那一套纪律。
 *
 * ⚠ **独立 review 抓到的两处、合入前修正**：
 *
 * 1. **写路径必须唯一**——`handleDelete`（改名同理）此前绕开 `reloadThreads`，
 *    自己调一次 `listPersonalThreads` 只 `setThreads`，没有回写这份模块级缓存。
 *    删除选中线程后紧跟着的 `router.replace` 正是会触发本组件重挂载的那条路径
 *    （见上面「为什么需要它」）——新实例用**没更新过的旧缓存**初始化，被删的卡片
 *    会重新出现，直到下一次后台刷新才消失。修法：所有会改变线程列表的写操作
 *    （reload / create / rename / delete）一律经过下面 `fetchThreadList` 这一个
 *    出口，缓存与 `setThreads` 不可能再有第二条各自为政的路径。
 * 2. **跨实例的响应顺序**——`listGeneration` 是每个组件实例自己的 `useRef`，
 *    重新挂载会清零重数。旧实例发出请求 A、新实例（挂载时用缓存初始化后又自己
 *    发起一次刷新）发出请求 B，两者的实例内 generation 都可能是 1——A 更晚才
 *    resolve 时，实例内判据挡不住它覆盖新实例已经写好的共享缓存。这里另开一个
 *    模块级单调序号 `threadListRequestSeq`/`threadListAppliedSeq`，只按「谁发出得
 *    更晚」决定谁能真的写进缓存，与哪个组件实例、哪个 `listGeneration` 无关。
 */
let threadListCache: { readonly bearer: string; readonly value: ListPersonalThreadsOut } | null = null;
/** 下一次发起线程列表请求要领取的序号；发起时自增，与响应到达的先后无关。 */
let threadListRequestSeq = 0;
/** 目前已经真正写进 `threadListCache` 的那次请求的序号——`applyThreadListResult`
 *  用它拒绝任何序号更小（=更早发出）的迟到响应，保证缓存单调地跟着"最新一次
 *  发出的请求"走，不被跨组件实例的竞态覆盖回旧值。 */
let threadListAppliedSeq = 0;

export function clearThreadListCache(): void {
  threadListCache = null;
}

registerSessionCacheClearer(clearThreadListCache);

/** 唯一允许写 `threadListCache` 的地方——见上面头注「写路径必须唯一」。 */
function applyThreadListResult(bearer: string, seq: number, value: ListPersonalThreadsOut): void {
  if (seq < threadListAppliedSeq) return; // 比已经写进去的那次还早发出，丢弃
  threadListAppliedSeq = seq;
  threadListCache = { bearer, value };
}

/**
 * 独立 review（exact-SHA，PR #2419）阻断项——`handleDelete`/`handleRename` 提交
 * 成功后，此前唯一的收尾动作是再发一次 `listPersonalThreads` 拿服务端最新列表。
 * 那次刷新失败（网络抖动/服务端一次性 5xx）不该让"已经在服务端生效的删除/改名"
 * 在本地看起来像没发生过——尤其是刷新失败后紧跟着一次重新挂载：新实例会读到
 * `threadListCache` 里那份**改动前**的旧数据，删掉的卡片重新出现、改过的标题
 * 变回旧的。
 *
 * 修法：提交成功的那一刻**本地立刻**在已有缓存上做乐观修补（不等网络），
 * 落进跟真实网络响应同一条 `applyThreadListResult` 写入路径、领同一个模块级
 * 单调序号——仍在飞的旧刷新（在这次修补之前发出）不能把它覆盖回去。之后仍然
 * 会在后台再拉一次服务端权威数据（计数/徽标这类乐观修补顾不上的字段），但那次
 * 失败不再影响已经生效的修补。
 *
 * @returns 修补后的列表；缓存里原本就没有这个 bearer 的数据（从未成功拉取过
 *   一次）时返回 `null`——这种情况没有"旧数据"可修补，调用方退回等一次真实网络
 *   刷新。
 */
function patchThreadListCache(
  bearer: string,
  mutate: (list: ListPersonalThreadsOut) => ListPersonalThreadsOut,
): ListPersonalThreadsOut | null {
  if (!threadListCache || threadListCache.bearer !== bearer) return null;
  const seq = ++threadListRequestSeq;
  const patched = mutate(threadListCache.value);
  applyThreadListResult(bearer, seq, patched);
  return patched;
}

function removeCardFromThreadList(list: ListPersonalThreadsOut, threadId: string): ListPersonalThreadsOut {
  return {
    ...list,
    groups: list.groups
      .map((group) => ({ ...group, cards: group.cards.filter((card) => card.id !== threadId) }))
      .filter((group) => group.cards.length > 0),
  };
}

function renameCardInThreadList(list: ListPersonalThreadsOut, threadId: string, title: string): ListPersonalThreadsOut {
  return {
    ...list,
    groups: list.groups.map((group) => ({
      ...group,
      cards: group.cards.map((card) => (card.id === threadId ? { ...card, title } : card)),
    })),
  };
}

const THREAD_GROUP_MESSAGES: Record<string, MessageKey | undefined> = {
  "置顶": "chatEntry.pinned", "今天": "chatEntry.today", "本周": "chatEntry.thisWeek", "更早": "chatEntry.earlier",
};

import type { ChatHostPanel } from "./chat-host-panel";

export function CopilotKitV2Shell({
  initialThreadId,
  projectId = null,
  threadPath,
  threadFromLocation,
  projectReturnHref,
  singleConversation = false,
  showTaskInspector = true,
  emptyState,
  hostPanel,
  threadShareTarget,
  onConversationSettled,
}: {
  initialThreadId: string | null;
  projectId?: string | null;
  /** Native hosts keep thread navigation inside their workspace. */
  threadPath?: (threadId: string | null) => string;
  threadFromLocation?: () => string | null;
  projectReturnHref?: string;
  /** Hosts with their own conversation navigation (e.g. AIDT steps). */
  singleConversation?: boolean;
  showTaskInspector?: boolean;
  emptyState?: (setDraft: (text: string) => void) => React.ReactNode;
  hostPanel?: ChatHostPanel;
  /** Omitted keeps the native header; null waits for the host header to mount. */
  threadShareTarget?: HTMLElement | null;
  onConversationSettled?: (threadId: string) => void;
}): JSX.Element {
  const { locale, t } = useI18n();
  const router = useRouter();
  const { session } = useSession();
  const bearer = session?.sessionToken ?? null;
  const isGuestLocal = isGuestLocalSession(bearer);
  const threadHref = React.useCallback(
    (id: string | null) => {
      const base = threadPath ? threadPath(id) : workbenchThreadPath(id, projectId);
      if (!isGuestLocal || base.includes("guest=1")) return base;
      return `${base}${base.includes("?") ? "&" : "?"}guest=1`;
    },
    [threadPath, projectId, isGuestLocal],
  );
  /**
   * issue #2075（TW-P2-6）搜索 —— **#3356 起改成服务端查询**。
   *
   * 此前是纯前端过滤：服务端一次返回该用户的全部个人对话，在客户端过滤手上这份
   * 数据是当时唯一能做的事。分页之后那个做法**当场变成骗人的**：手上只有 30 条，
   * 在 30 条里过滤，用户搜一条三个月前的对话搜不到，会以为"对话没了"。
   * issue 原文点名这是陷阱。所以 `q` 现在下发给服务端（契约
   * `listPersonalThreads.in.q`），搜的是**全部**历史，搜索结果本身也分页。
   *
   * `query` 是输入框里的字（每敲一下就变），`appliedQuery` 是**真的发出去的**那个
   * （300ms 防抖）。两个都保留是因为它们是两件不同的事实：前者是"用户正在打什么"，
   * 后者是"这份列表是按什么筛出来的"——把它们合成一个会让每敲一个字母就发一次
   * 请求，且列表在打字过程中不停闪。
   */
  const [query, setQuery] = React.useState("");
  const [composingSearch, setComposingSearch] = React.useState(false);
  const [macShortcut, setMacShortcut] = React.useState(false);
  React.useEffect(() => setMacShortcut(/Mac|iPhone|iPad/.test(navigator.platform)), []);
  const [settledQuery, setAppliedQuery] = React.useState("");
  const [findMessages, setFindMessages] = React.useState(false);
  const [searchFilter, setSearchFilter] = React.useState<SearchFilter>("all");
  const [searchEngaged, setSearchEngaged] = React.useState(false);
  // A title filter on the server would exclude conversations containing only a body match.
  const appliedQuery = findMessages ? "" : settledQuery;
  const filtering = Boolean(query.trim() || findMessages || searchFilter !== "all");
  function clearConditions() {
    setQuery("");
    setAppliedQuery("");
    setFindMessages(false);
    setSearchFilter("all");
  }
  React.useEffect(() => {
    const trimmed = query.trim();
    if (composingSearch || trimmed === settledQuery) return;
    const timer = window.setTimeout(() => setAppliedQuery(trimmed), 300);
    return () => window.clearTimeout(timer);
  }, [query, settledQuery, composingSearch]);

  /**
   * 缓存身份。#3356 起把**当前搜索词**也算进去：一份列表是"这个人、这个作用域、
   * 这个搜索词"筛出来的结果，换了搜索词就是**另一份**列表，不该共用同一格缓存
   * （否则清空搜索框会先闪一帧搜索结果）。它同时是下面那条 `useEffect` 的依赖，
   * 所以换搜索词天然重置回第一页——不需要另写一句"搜索时清空分页状态"。
   */
  const sourceKey = bearer
    ? `${bearer}::${session?.currentOrgId ?? "default-org"}::${projectId ?? "personal"}::${appliedQuery}`
    : null;
  const [observedRunId, setObservedRunId] = React.useState<string | null>(null);
  const handleExternalRunStarted = React.useCallback((runId: string) => setObservedRunId(runId), []);
  const [activeModelPolicy, setActiveModelPolicy] = React.useState<ModelRoutingPolicy>(() =>
    readCachedModelRoutingPolicy(),
  );
  React.useEffect(() => {
    setActiveModelPolicy(readCachedModelRoutingPolicy());
    const unsubscribe = subscribeModelPolicyChange(setActiveModelPolicy);
    if (!isCloudWebRuntime()) void loadModelRoutingPolicy();
    return unsubscribe;
  }, []);
  const cloudPresetNeedsSignIn =
    isGuestLocal &&
    (activeModelPolicy.preset === "hybrid-cn" || activeModelPolicy.preset === "hybrid-flagship");
  const handleSwitchBackToLocalPlan = React.useCallback(async () => {
    const localPolicy = createDefaultPolicyForPreset("local-only");
    setActiveModelPolicy(localPolicy);
    await saveModelRoutingPolicy(localPolicy);
  }, []);

  /**
   * 2026-09-03 人类实测反馈第三轮、第四轮——round 1（PR #2480）修的是"点击瞬间
   * 列表被重排、点到相邻行"；round 2（150ms 防抖）、round 3（`latestIntentRef` +
   * `popstate` 时间窗）想在"`selectedThreadId` 镜像 `initialThreadId`"这个前提下
   * 打补丁，两轮都没能根治：只要显示状态还要等 Next Router 的软导航**结算**才更新，
   * 就永远要面对"结算顺序不保证等于发出顺序"这件事（`router.push` 不返回
   * Promise、不暴露任何完成/失败信号，见下面 `pushThreadRoute` 头注 #2259/#2402
   * 那几段——这是同一个事实第四次咬人）。round 3 用"时间窗 + 值匹配"去猜"这次
   * 结算是不是过期回声"，独立 review（PR #2501 exact-SHA BLOCK）精确指出了这个
   * 猜法本身的漏洞：两个窗口可能重叠、`popstate` 后仍可能有更早点击的结算混进
   * 宽限窗口。人类原话给了最终判据——"去掉任何的 timeout 等操作，点击 session
   * 进入 session 的 route，不可以再有跳动"：不是把猜法猜得更准，是根本不猜。
   *
   * 真正的修法：`selectedThreadId`（侧栏高亮 + 传给面板的 `chatThreadId`）与
   * `panelMountKey`（消息面板的 remount key，决定"什么时候要重新开始一段对话"）
   * 不再从 `initialThreadId` 这个异步、乱序的信号镜像——只在组件**首次挂载**时
   * 拿它当初始值（这一刻还没有任何竞态可言）。此后任何"切到哪条线程"的决定都
   * 只能来自这个组件自己发起、同步完成的动作：点击列表项（`selectThread`）、
   * 打开草稿（`handleCreate`）、删除后被迫离开当前线程（`handleDelete`）、
   * 或浏览器前进/后退（下面 `popstate` 监听，直接读 `window.location.pathname`
   * ——这是浏览器自己保证同步、权威、不会乱序的信号，不是我们猜出来的）。
   * `router.push`/`router.replace` 仍然要调用（保持地址栏与浏览器历史正确、
   * 可分享、刷新后可续），但调用之后**不再读它的结算结果**反过来决定显示什么
   * ——这正是消掉竞态的关键：没有"我们要不要采信这次结算"这个问题了，因为
   * 显示状态压根不等它结算，同一时刻只有"这次点击就是最新真相"这一个事实源，
   * 不存在"更晚点击的结算被更早点击的结算覆盖"这个前提。
   *
   * `handleThreadResolved`（新建对话发第一条消息时，服务端异步写回真实 id）是
   * 唯一的例外：那次只更新 `selectedThreadId`（配合 `history.replaceState` 静默
   * 改地址栏），刻意不碰 `panelMountKey`——一次 remount 会打断仍在飞的 SSE 流，
   * 见该函数自己的文档。
   */
  const [selectedThreadId, setSelectedThreadId] = React.useState<string | null>(initialThreadId);
  // 首发拿到真实 id 时保留当前面板，之后再打开草稿则必须换掉它的消息与发送目标。
  const panelGeneration = React.useRef(0);
  const submittedDraft = React.useRef<number | null>(null);
  const [panelMountKey, setPanelMountKey] = React.useState(0);

  /**
   * 唯一允许同时改变"高亮哪一条"和"面板要不要重新开始"的地方——真正的线程切换
   * （点击列表项、新建/复用、删除后被迫换线程、浏览器前进/后退）必须调用这个
   * 函数，不能只改其中一个 state（否则高亮和实际渲染的线程会对不上）。
   */
  /**
   * `selectThread` 的"点的就是当前这条 ⇒ 不重复导航"判据读这份 ref，不读
   * `selectedThreadId` state：同一帧里连续两次点击（真实场景是连点极快、React 还没
   * 来得及重渲染）时，第二次点击拿到的仍是上一次渲染的闭包，state 值是旧的——
   * 本地真浏览器复现过 C→B→A 三连点落在 B：第三次点击 A 被"等于旧值 A"误判为
   * 重复点击而吞掉。ref 在 `applyThreadSelection` 里同步写，永远是"最后一次已经
   * 生效的选择"。
   */
  const selectedThreadIdRef = React.useRef<string | null>(initialThreadId);
  const resetPanel = React.useCallback(() => {
    panelGeneration.current += 1;
    setPanelMountKey(panelGeneration.current);
  }, []);
  const panelOwner = JSON.stringify([session?.userId, session?.currentOrgId, isGuestLocal, projectId]);
  const previousOwner = React.useRef(panelOwner);
  React.useLayoutEffect(() => {
    if (previousOwner.current === panelOwner) return;
    previousOwner.current = panelOwner;
    resetPanel();
  }, [panelOwner, resetPanel]);

  const applyThreadSelection = React.useCallback((threadId: string | null) => {
    if (selectedThreadIdRef.current === threadId) return;
    selectedThreadIdRef.current = threadId;
    setSelectedThreadId(threadId);
    setObservedRunId(null);
    resetPanel();
  }, [resetPanel]);

  /**
   * 浏览器前进/后退：`popstate` 是浏览器自己在历史条目真正切换之后同步派发的
   * 事件，触发时 `window.location` 已经是新值——不是我们猜出来的信号，直接读
   * `pathname` 解析出目标 threadId 即可，不需要任何时间窗、不需要跟点击的
   * `router.push` 做值匹配。
   */
  /**
   * `pushThreadRoute` 的 4 秒兜底（见该函数头注）挂起期间的状态。
   *
   * 2026-09-02 第五轮（本地真浏览器复现）——这个兜底计时器此前**不随卸载取消、
   * 也不随浏览器后退作废**：
   * · 壳被 page 级挂载时每次线程切换都会卸载重建（见 `copilotkit-v2-shell-route.tsx`
   *   头注），旧实例的计时器到点后读的是旧实例自己的 `navigationGeneration` /
   *   `confirmedThreadIdRef`（永远不再更新），必然判"没成功"再推一次旧目标——实测
   *   最后点 B 之后地址栏还会被推回 A/C。
   * · 点 C 之后 4 秒内按浏览器后退两次回到 A：`popstate` 已把高亮同步成 A，但 C 的
   *   兜底到点看到 `pathname !== /chat/C` 就再 `router.push(C)`——地址栏被推回 C，
   *   高亮却留在 A，前进键也失效（历史栈顶被这次 push 顶掉了）。
   * 所以：卸载、再次点击、浏览器前进/后退这三种情形都要作废挂起的兜底
   * （`cancelPendingFallback`：清计时器 + 推进代号，双保险）。
   */
  const navigationGeneration = React.useRef(0);
  const fallbackTimerRef = React.useRef<number | null>(null);
  const cancelPendingFallback = React.useCallback(() => {
    navigationGeneration.current += 1;
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);
  React.useEffect(() => cancelPendingFallback, [cancelPendingFallback]);

  React.useEffect(() => {
    const onPopState = () => {
      cancelPendingFallback(); // 浏览器自己的导航是最新意图，点击留下的兜底作废
      const match = /^\/chat\/([^/?#]+)/.exec(window.location.pathname);
      const segment = match?.[1];
      applyThreadSelection(threadFromLocation ? threadFromLocation() : segment !== undefined ? decodeURIComponent(segment) : null);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [applyThreadSelection, cancelPendingFallback, threadFromLocation]);
  /**
   * 2026-08-30 人类实测反馈——「每点一次会话就整栏刷新一次」，且是**每次都发生**、
   * 不是偶发。见下面 `pushThreadRoute` 的更正：旧判据用 `window.location.pathname`
   * 判断软导航有没有生效，这里补一份指向"内容真的切换了没有"的独立事实源，供那处
   * 判据改用（ref 而非直接读 state：`pushThreadRoute` 的 `setTimeout` 回调是一次性
   * 闭包，读 state 会拿到创建那一刻的旧值，读 ref 才是"检查那一刻的最新值"）。
   *
   * ⚠ 2026-09-02（防抖修复自己捅出的洞，babysit PR #2494 期间由回归测试抓到）——
   * 这份事实源本来直接镜像 `selectedThreadId` 这个 state。后来 `selectThread`
   * 加了一条乐观赋值路径（点击瞬间就 `setSelectedThreadId(threadId)`，给即时
   * 高亮反馈，见下面该函数头注），如果这里继续镜像同一个 state，`pushThreadRoute`
   * 兜底要问的"软导航是不是真的卡住了，迟迟没有从服务端/路由拿到确认"就会被
   * 乐观赋值污染成"用户刚点了哪一条"——乐观赋值发生在点击那一刻、远早于 4 秒
   * 兜底窗口，兜底检查到点时永远已经"match"，判"已经成功"提前退出，#2259/#2402
   * 那次真栈实测过的重试兜底对单次点击直接变成死代码（见
   * `apps/web/tests/ui/copilotkit-v2-shell-thread-switch.test.tsx` 那两条曾经
   * 因此翻红的用例）。改镜像 `initialThreadId` 这个 prop 本身——只有 Next Router
   * 真的完成软导航、父级用新路由重渲染这层壳时它才会变，不会被乐观赋值提前置真。
   */
  const confirmedThreadIdRef = React.useRef(initialThreadId);
  React.useEffect(() => {
    confirmedThreadIdRef.current = initialThreadId;
  }, [initialThreadId]);

  /**
   * 独立 review（exact-SHA，PR #2419）阻断项——`threadListCache` 是模块级的，
   * 但没有任何东西阻止一个**已经卸载**的实例发出的请求在 resolve 之后仍然写
   * 那份共享缓存（模块级单调序号只保证"更晚发出的请求赢"，不保证"发出请求的
   * 那个实例还活着"）。`fetchThreadList` 用这个 ref 在写缓存前多问一句"我还
   * 在不在"——不在就只把数据吐给调用方（调用方自己的 `listGeneration` 早已
   * 挡住了它去 `setThreads`），不再落进全局共享的那一份。
   */
  const mountedRef = React.useRef(true);
  /**
   * 独立 review 第二轮阻断项——`mountedRef` 只挡了"卸载后的响应能不能写缓存"，
   * 没有真的取消掉那次网络请求本身：组件卸载/bearer 换人之后，旧的
   * `listPersonalThreads` 仍然会跑到底，白占一次网络往返、且用的是已经不该
   * 再用的旧 bearer。`listAbortRef` 存着"当前这个实例最近一次发出、还没有
   * 结果的那次列表请求"的 `AbortController`；`fetchThreadList` 每次发起新请求
   * 前先中止上一次还没完事的（同一实例内的旧请求已经没有意义——覆盖它的新请求
   * 已经在路上），卸载时中止最后一次未完成的。
   */
  const listAbortRef = React.useRef<AbortController | null>(null);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      listAbortRef.current?.abort();
    };
  }, []);

  /** issue #2099 —— 右栏「产物」点击查看：非 null 时打开预览弹窗。 */
  const [openArtifact, setOpenArtifact] = React.useState<{ artifactId: string; title: string } | null>(null);

  const [threads, setThreads] = React.useState<ListPersonalThreadsOut | null>(
    () => (bearer && threadListCache?.bearer === sourceKey ? threadListCache.value : null),
  );
  const [listErrorNotice, setListError] = React.useState<{ cause: unknown } | null>(null);
  const listError = listErrorNotice ? (listErrorNotice.cause instanceof Error ? listErrorNotice.cause.message : t("chatErrors.list")) : null;
  const listGeneration = React.useRef(0);
  /**
   * issue #3356 —— `threads` 的镜像。`fetchThreadList` 需要在**发起请求那一刻**
   * 知道"用户已经翻出来多少条"（`refreshLimit`），而把 `threads` 放进它的依赖数组
   * 会让这个 callback 每次列表更新都重建 ⇒ 依赖它的 `reloadThreads` 跟着重建 ⇒
   * 那条 `useEffect(..., [sourceKey, reloadThreads])` 每次刷新都重跑 ⇒ 无限轮询。
   * ref 读的是同一份事实，只是不参与渲染依赖。
   */
  const threadsRef = React.useRef<ListPersonalThreadsOut | null>(null);
  React.useEffect(() => { threadsRef.current = threads; }, [threads]);

  /**
   * 2026-09-02 人类实测反馈——「点击了『请给出计划…』这一条，选中的却变成相邻的
   * 『生成一个FDE的流程图』」。点击本身接线是对的（`key`/`onSelect` 都绑定当前行
   * 自己的 `card.id`，见下面 `renderGroups.map`）；根因是 `onMessageSent` 每次
   * AI 回合结束都会 `reloadThreads()`，按 `lastActivityAt` 重新分组/排序后，
   * 「今天」分组里的行会整体错位一格——用户瞄准某一行按下的瞬间，如果恰好撞上
   * 这次重排落地，实际点到的就是挪过来的相邻会话（连带后端 `list-personal-
   * threads.ts`/`list-threads.ts` 那处不满足全序契约的排序，会放大这种错位，
   * 已在那两个文件单独修）。
   *
   * 这里堵的是前端这一半：用户手指/鼠标压在列表上的这段时间内（`pointerdown` 到
   * `pointerup`/`pointercancel`/`pointerleave`），任何后台刷新拿到的新列表先存进
   * `pendingThreadsRef`，不立刻 `setThreads` 改变可见顺序；松开（这次点击已经
   * 完整派发给对应的 `<button onClick>`）之后再把攒下的最新结果落地，不丢失
   * 刷新本身。`window.setTimeout(…, 0)` 是特意的：`pointerup`→`click` 是同一个
   * 用户手势里的连续事件，在这两者之间的这一帧把 `interacting` 提前置回 false
   * 会让这次 `click` 仍然可能读到重排后的错误行；推到下一个宏任务，确保这次
   * `click` 已经先落到了按下瞬间那个 DOM 节点上。
   */
  const listInteractingRef = React.useRef(false);
  const pendingThreadsRef = React.useRef<ListPersonalThreadsOut | null>(null);
  const releaseListInteraction = React.useCallback(() => {
    window.setTimeout(() => {
      listInteractingRef.current = false;
      if (pendingThreadsRef.current !== null) {
        setThreads(pendingThreadsRef.current);
        pendingThreadsRef.current = null;
      }
    }, 0);
  }, []);

  /**
   * 唯一的网络出口：拿到最新线程列表 + 把它写进模块级缓存（经
   * `applyThreadListResult` 做跨实例的到达顺序校验，见上面模块头注）。
   * 不touch 本实例的 `threads`/`listError` state——那部分留给调用方，因为
   * `reloadThreads` 与 `handleDelete` 对"要不要在失败时保留旧列表"、
   * "成功后要不要顺带导航"这些收尾动作并不相同，不该被这一个函数替它们决定。
   */
  const fetchThreadList = React.useCallback(async (): Promise<ListPersonalThreadsOut> => {
    if (!bearer) throw new Error("no session");
    if (isGuestLocal) {
      await hydrateGuestThreadsFromCore();
      const localList = listGuestThreads(appliedQuery === "" ? null : appliedQuery);
      const seq = ++threadListRequestSeq;
      if (mountedRef.current) applyThreadListResult(sourceKey!, seq, localList);
      return localList;
    }
    // 同一实例内还有一次没完事的旧请求 ⇒ 真的中止它（不只是忽略结果）：它已经
    // 没有意义，这次新请求就是要覆盖它。bearer 换人时同一条路径也生效——
    // `sourceKey` 变化触发的新 `reloadThreads` 调这个函数时，会先中止上一个
    // bearer 那次还没完事的请求，它不会再白跑到底。
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    const seq = ++threadListRequestSeq;
    /**
     * issue #3356 —— 这条出口只做**从头刷新**（不带 cursor），「加载更多」走
     * 下面单独的 `loadMore`。两者不合并成一个带可选 cursor 的函数是刻意的：
     * 刷新会**替换**整份列表、翻页会**追加**，混在一个函数里就得靠参数分岔出
     * 两套收尾语义，而这个函数的现有调用方（reload / create / rename / delete）
     * 全都要的是"替换"。
     *
     * `limit` 用 `refreshLimit`：用户已经点开了几页，刷新就要回几页，否则每 10 秒
     * 一次的保鲜会把他翻出来的列表缩回 30 条。上限见 `thread-pages.ts`。
     * `q` 是**服务端**搜索——不是在已加载的这一页里过滤（见 `appliedQuery` 头注）。
     */
    const result = await listWorkbenchThreads(projectId, bearer, controller.signal, {
      limit: refreshLimit(threadsRef.current),
      q: appliedQuery === "" ? null : appliedQuery,
    });
    // 已经卸载的实例发出的请求：数据照常吐给调用方（万一它是 handleDelete/
    // handleRename 那种"提交本身还没走完，只是恰好在这个 await 期间被卸载"的
    // 边角情形），但不再写共享缓存——不该由一个不再存在的实例决定全局缓存是什么。
    if (mountedRef.current) applyThreadListResult(sourceKey!, seq, result);
    return result;
  }, [appliedQuery, bearer, isGuestLocal, projectId, sourceKey]);

  const reloadThreads = React.useCallback(async () => {
    if (!bearer) return;
    const generation = ++listGeneration.current;
    try {
      const result = await fetchThreadList();
      if (generation !== listGeneration.current) return;
      // 见上面 `listInteractingRef` 头注：用户正压着列表时，先攒住这次刷新，
      // 不改变可见行的顺序——避免这次点击落到重排后挪过来的相邻会话上。
      if (listInteractingRef.current) {
        pendingThreadsRef.current = result;
      } else {
        setThreads(result);
      }
      setListError(null);
    } catch (failure) {
      if (generation !== listGeneration.current) return;
      // 卸载触发的中止：`listGeneration` 在卸载时不会变（没有"下一次调用"去
      // 推进它），单看 generation 挡不住这种情形——`AbortError` 不是一次真实的
      // 读取失败，是这次请求本身被主动放弃，不该冒充"线程列表读取失败"亮给
      // 一个已经不存在的界面。
      if (!mountedRef.current || (failure instanceof DOMException && failure.name === "AbortError")) return;
      setListError({ cause: failure });
    }
  }, [bearer, fetchThreadList]);

  React.useEffect(() => {
    if (sourceKey) void reloadThreads();
  }, [sourceKey, reloadThreads]);

  /**
   * issue #3356 —— 「加载更多」。与 `fetchThreadList`（从头刷新）分开，因为它做的是
   * **追加**：拿服务端给的游标要下一页，然后并进已加载的这份列表。
   *
   * ## 单一事实源
   *
   * 「还有没有下一页」「下一页从哪开始」只有 `threads.nextCursor` 一个来源
   * （服务端给的）。这里**没有** `page` 计数器，也没有"这一页回来了几条 === 30
   * 所以还有更多"这种推断——可见性过滤会让一页少于 30 条而后面仍有数据，那种
   * 推断当场就是错的。按钮的显隐、点不点得动，读的都是同一个 `nextCursor`。
   *
   * ## 为什么走 `patchThreadListCache`
   *
   * 合并结果必须落进那一个模块级缓存（见文件头「写路径必须唯一」）：否则用户翻了
   * 三页之后一次路由重挂载，新实例会用只有第一页的旧缓存初始化，翻出来的都没了。
   * `patchThreadListCache` 在**合并那一刻**领新的单调序号，所以一次还在飞的旧刷新
   * 不会把合并结果覆盖回去。
   */
  const [loadMorePending, setLoadMorePending] = React.useState(false);
  const [loadMoreErrorNotice, setLoadMoreError] = React.useState<{ cause: unknown } | null>(null);
  const loadMoreError = loadMoreErrorNotice ? (loadMoreErrorNotice.cause instanceof Error ? loadMoreErrorNotice.cause.message : t("chatErrors.more")) : null;
  const pageRequest = React.useRef<AbortController | null>(null);
  React.useLayoutEffect(() => {
    setLoadMorePending(false);
    setLoadMoreError(null);
    pendingThreadsRef.current = null;
    return () => { pageRequest.current?.abort(); pageRequest.current = null; };
  }, [sourceKey]);
  const loadMore = React.useCallback(async () => {
    const cursor = threads?.nextCursor ?? null;
    if (!bearer || isGuestLocal || cursor === null || loadMorePending) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setLoadMorePending(true);
    setLoadMoreError(null);
    try {
      // ⚠ 不共用 `fetchThreadList` 的 `listAbortRef`：那个 controller 属于"从头刷新"
      //   这条流，翻页与它同时在飞是正常的，互相 abort 会让用户点了「加载更多」
      //   之后恰好撞上一次 10 秒保鲜就静默没反应——正是本仓刚修过的那类「点了没反应」。
      const page = await listWorkbenchThreads(projectId, bearer, controller.signal, {
        limit: THREAD_PAGE_SIZE,
        cursor,
        q: appliedQuery === "" ? null : appliedQuery,
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      const merged = patchThreadListCache(sourceKey!, (list) => appendThreadPage(list, page))
        ?? appendThreadPage(threads!, page);
      setThreads(merged);
    } catch (failure) {
      if (!mountedRef.current || (failure instanceof DOMException && failure.name === "AbortError")) return;
      if (!controller.signal.aborted) setLoadMoreError({ cause: failure });
    } finally {
      if (mountedRef.current && !controller.signal.aborted) setLoadMorePending(false);
    }
  }, [appliedQuery, bearer, isGuestLocal, loadMorePending, projectId, sourceKey, threads]);

  /**
   * issue #2046（CK-P1）—— 右栏「产物」/「材料」，key/loading/failure 纪律与
   * `personal-chat-screen.tsx` #1824 那份逐字同套（key = bearer+threadId，防陈旧
   * 响应写进已切换的线程视图）。`projectId` 显式传 `null`：这些是个人线程。
   * 「材料」这份数据同时下传给消息面板作 `@` 引用候选（CK-P2）——同一份事实，
   * 不让面板发第二次请求。
   */
  const privacyEpoch = useChatPrivacyEpoch(isGuestLocal ? null : selectedThreadId, isGuestLocal ? null : bearer);
  const rightKey = bearer && selectedThreadId ? JSON.stringify([bearer, projectId, selectedThreadId, privacyEpoch ?? 0]) : null;
  const [artifactsResult, setArtifactsResult] = React.useState<{ key: string; value: ListThreadArtifactsOut } | null>(null);
  const [materialsResult, setMaterialsResult] = React.useState<{ key: string; value: ListThreadAttachmentsOut } | null>(null);
  /**
   * issue #2053（CK-P6 / CK-P8）—— 线程详情。这是本外壳里**唯一**一处"当前这条线程
   * 是什么"的事实来源：`getThread` 一次调用同时给出
   *   · `thread.archived`  ⇒ CK-P8 只读态的判据（`chat_threads.archived` 的真实投影，
   *     不是前端编一个状态；`getThread` 对归档线程正常返回，不抛错——读 `get-thread.ts` 确认）
   *   · `capabilities`     ⇒ CK-P6「生成用户画像」的渲染门（含 `artifact.land` 才渲染，
   *     与旧轨道 `canLandArtifacts` 同一个服务端事实）
   *   · `thread.projectId` ⇒ CK-P5 会话录音能不能开的判据（见下方 `personalOnlyNote`）
   * 与「产物」/「材料」同一次 `loadRightPanel` 里取，共用同一把 key（bearer+threadId）
   * 与同一套陈旧响应防护——不为同一条线程另起第二条读取时序。
   *
   * ⚠ `projectId` 传 `null` 是正确的、不是偷懒：`resolveVisibility` 见 `projectId === null`
   *   就走个人线程分支，而本外壳的线程**全部**是个人线程（`createPersonalThread` 建、
   *   `listPersonalThreads` 列）。带 `?projectId=` 的项目内对话在 `/chat` 上仍路由到
   *   旧屏 `ChatReadScreen`（见 `app/chat/page.tsx` 头注），v2 轨道至今没有项目线程。
   */
  const [threadDetailResult, setThreadDetailResult] = React.useState<{ key: string; value: GetThreadOut } | null>(null);
  const [artifactsFailure, setArtifactsFailure] = React.useState<{ key: string; cause: unknown } | null>(null);
  const [materialsFailure, setMaterialsFailure] = React.useState<{ key: string; cause: unknown } | null>(null);
  /** issue #3347 —— 面板上报的 composer 附件控制器最小能力面（见下方传给面板的注释）。 */
  const [attachUploadPort, setAttachUploadPort] = React.useState<ChatMaterialsUploadPort | null>(null);
  const [rightLoadingKey, setRightLoadingKey] = React.useState<string | null>(null);
  const rightGeneration = React.useRef(0);

  const artifacts = artifactsResult?.key === rightKey ? artifactsResult.value : null;
  const materials = materialsResult?.key === rightKey ? materialsResult.value : null;
  const artifactsError = artifactsFailure?.key === rightKey ? (artifactsFailure.cause instanceof Error ? artifactsFailure.cause.message : t("chatErrors.artifacts")) : null;
  const materialsError = materialsFailure?.key === rightKey ? (materialsFailure.cause instanceof Error ? materialsFailure.cause.message : t("chatErrors.materials")) : null;
  const rightLoading = rightKey !== null && rightLoadingKey === rightKey;

  const threadDetail = threadDetailResult?.key === rightKey ? threadDetailResult.value : null;
  /**
   * 详情读不到（尚未读回 / 读失败）时**保守取 `false`**：
   * · `archived: false` ⇒ 不会因为一次读取失败就把一条正常线程锁成只读（那是把
   *   基础设施抖动伪装成一个业务状态）；服务端仍是权威，真归档了写操作会被拒。
   * · `canGeneratePersona: false` ⇒ 不渲染入口。宁可少一个按钮，也不摆一个
   *   没有能力事实支撑、点下去可能 403 的按钮（同本仓「不渲染而不是渲染后禁用」纪律）。
   */
  const archived = threadDetail?.thread.archived ?? false;
  const canWriteThread = isGuestLocal
    ? true
    : !archived && (selectedThreadId ? threadDetail?.capabilities.includes("composer.send") === true : threads?.capabilities.includes("thread.mutate") === true);
  // Personal threads have no project role or `approval.decide` capability. Their creator is the
  // authority for HITL decisions; project threads continue to use the explicit project capability.
  const personalOwnerCanDecide = threadDetail?.thread.projectId === null
    && threadDetail.thread.createdBy === session?.userId;
  const canGeneratePersona = threadDetail?.capabilities.includes("artifact.land") ?? false;

  const loadRightPanel = React.useCallback(async () => {
    if (!bearer || !selectedThreadId || !rightKey) return;
    if (isGuestLocal) {
      let guestDetail = getGuestThread(selectedThreadId);
      if (!guestDetail || guestDetail.messages.length === 0) {
        const hydrated = await hydrateGuestThreadDetailFromCore(selectedThreadId);
        if (hydrated) guestDetail = hydrated;
      }
      setThreadDetailResult(guestDetail ? { key: rightKey, value: guestDetail } : null);
      setArtifactsResult({ key: rightKey, value: { items: [] } as unknown as ListThreadArtifactsOut });
      setMaterialsResult({ key: rightKey, value: { items: [] } as unknown as ListThreadAttachmentsOut });
      setArtifactsFailure(null);
      setMaterialsFailure(null);
      setRightLoadingKey(null);
      return;
    }
    const key = rightKey;
    const threadId = selectedThreadId;
    const generation = ++rightGeneration.current;
    setRightLoadingKey(key);
    setArtifactsFailure(null);
    setMaterialsFailure(null);
    // Composer permissions must not wait for unrelated artifact/attachment reads.
    void getThread(threadId, projectId, bearer).then(
      value => { if (generation === rightGeneration.current) setThreadDetailResult({ key, value }); },
      () => { if (generation === rightGeneration.current) setThreadDetailResult(null); },
    );
    const [nextArtifacts, nextMaterials] = await Promise.allSettled([
      listThreadArtifacts(threadId, projectId, bearer),
      listThreadAttachments(threadId, projectId, bearer),
    ]);
    if (generation !== rightGeneration.current) return;
    if (nextArtifacts.status === "fulfilled") {
      setArtifactsResult({ key, value: nextArtifacts.value });
    } else {
      setArtifactsResult(null);
      setArtifactsFailure({ key, cause: nextArtifacts.reason });
    }
    if (nextMaterials.status === "fulfilled") {
      setMaterialsResult({ key, value: nextMaterials.value });
    } else {
      setMaterialsResult(null);
      setMaterialsFailure({ key, cause: nextMaterials.reason });
    }
    setRightLoadingKey(null);
  }, [bearer, isGuestLocal, selectedThreadId, projectId, rightKey]);

  React.useEffect(() => {
    if (rightKey) void loadRightPanel();
    return () => {
      rightGeneration.current += 1;
    };
  }, [rightKey, loadRightPanel]);

  /* ── issue #2052（CK-P7）本会话的 agent 编制 ────────────────────────────────
   * #2025 把这半边明确延后，理由是"v2 的 threadId 是每次挂载的临时随机值，没有一条
   * 真实的 `chat_thread_agents` 可以增删"。#2028 落地持久化线程之后这个前提不成立了：
   * 这里的 `selectedThreadId` 就是 `chat_threads.id` 本身。
   *
   * ⚠ 与 `AgentPicker`（#2025，选"这条消息用哪个 agent 发"）语义不同，见面板栏头文案。
   *
   * ⚠ `projectId` 恒传 `null`：v2 外壳管的全是个人线程（`createPersonalThread`）。
   *   服务端这条路本轮才打通（controller 归一化 + `update-agent-roster.ts` 的
   *   `isPersonalThread` 豁免），不是一直就能用。
   *
   * 纪律照抄旧轨道 `chat-read-screen.tsx`：**先等服务端返回，再重读服务端**，不做乐观
   * 更新；`expectedRosterVersion` 只来自读端口 `getAgentPanel.out.rosterVersion`
   * （#513：本地存一份版本号就是第二个事实源，刷新后必 409），读不回来就**不提交**。
   */
  const [rosterResult, setRosterResult] = React.useState<{ key: string; value: GetAgentPanelOut } | null>(null);
  const [rosterFailure, setRosterFailure] = React.useState<{ key: string; cause: unknown } | null>(null);
  const [rosterPending, setRosterPending] = React.useState(false);
  const [rosterMutateFailureNotice, setRosterMutateFailure] = React.useState<{ cause: unknown } | null>(null);
  const rosterMutateFailure = rosterMutateFailureNotice ? describeMutateFailure(rosterMutateFailureNotice.cause, locale) : null;
  const rosterGeneration = React.useRef(0);

  const roster = rosterResult?.key === rightKey ? rosterResult.value : null;
  const rosterError = rosterFailure?.key === rightKey ? (rosterFailure.cause instanceof Error ? rosterFailure.cause.message : t("chatErrors.roster")) : null;
  const rosterLoading = rightKey !== null && roster === null && rosterError === null;

  const loadRoster = React.useCallback(async () => {
    if (!bearer || !selectedThreadId || !rightKey) return;
    if (isGuestLocal) {
      setRosterResult({ key: rightKey, value: { agents: [], rosterVersion: 0 } as unknown as GetAgentPanelOut });
      setRosterFailure(null);
      return;
    }
    const key = rightKey;
    const generation = ++rosterGeneration.current;
    try {
      const result = await getAgentPanel(selectedThreadId, projectId, bearer);
      if (generation !== rosterGeneration.current) return;
      setRosterResult({ key, value: result });
      setRosterFailure(null);
    } catch (failure) {
      if (generation !== rosterGeneration.current) return;
      setRosterResult(null);
      setRosterFailure({ key, cause: failure });
    }
  }, [bearer, isGuestLocal, selectedThreadId, projectId, rightKey]);

  React.useEffect(() => {
    if (rightKey) void loadRoster();
    setRosterMutateFailure(null); // 换线程 ⇒ 上一条线程的错误提示作废
  }, [rightKey, loadRoster]);

  const agentSelection = useOptionalCopilotKitV2AgentSelection();
  const selectHandoffAgent = agentSelection?.setSelectedAgentId;

  const [agentCatalogLoad, setAgentCatalogLoad] = React.useState<
    { key: string; listings: CapabilityListing[] } | { key: string; cause: unknown } | null
  >(null);
  const currentOrgId = session?.currentOrgId ?? null;
  const agentCatalogKey = currentOrgId && bearer ? JSON.stringify([currentOrgId, bearer]) : null;
  const currentCatalog = agentCatalogLoad?.key === agentCatalogKey ? agentCatalogLoad : null;
  const agentCatalog = currentCatalog && "listings" in currentCatalog ? currentCatalog.listings : null;
  const agentCatalogError = currentCatalog && "cause" in currentCatalog
    ? (currentCatalog.cause instanceof Error ? currentCatalog.cause.message : t("chatErrors.catalog"))
    : null;

  React.useEffect(() => {
    if (!currentOrgId || !agentCatalogKey) return;
    let cancelled = false;
    void listCapabilities(currentOrgId, "agent").then(
      (listings) => { if (!cancelled) setAgentCatalogLoad({ key: agentCatalogKey, listings }); },
      (cause: unknown) => {
        if (!cancelled) {
          setAgentCatalogLoad(
            isGuestLocal
              ? { key: agentCatalogKey, listings: [] }
              : { key: agentCatalogKey, cause },
          );
        }
      },
    );
    return () => { cancelled = true; };
  }, [currentOrgId, agentCatalogKey, isGuestLocal]);

  const agentCandidates = React.useMemo(() => {
    const mounted = new Set((roster?.agents ?? []).map((agent) => agent.id));
    return (agentCatalog ?? []).filter((listing) => listing.enabled && !mounted.has(listing.id));
  }, [agentCatalog, roster]);

  const runRosterMutation = React.useCallback(async (
    change: { readonly add: readonly string[]; readonly remove: readonly string[] },
  ) => {
    if (isGuestLocal) {
      if (!rightKey) return;
      const addedIds = new Set(change.add);
      const removedIds = new Set(change.remove);
      const currentAgents = roster?.agents ?? [];
      const kept = currentAgents.filter((agent) => !removedIds.has(agent.id));
      const added = (agentCatalog ?? [])
        .filter((listing) => addedIds.has(listing.id) && !kept.some((agent) => agent.id === listing.id))
        .map((listing) => {
          const trimmedName = listing.name.trim();
          const duty = (listing.duty ?? "").trim() || trimmedName || listing.id;
          const abbrSource = (listing.abbr ?? "").trim() || trimmedName || listing.id;
          return {
            id: listing.id,
            abbr: abbrSource.slice(0, 2).toUpperCase(),
            name: trimmedName || listing.id,
            duty,
            roleLabel: duty,
            presence: "present" as const,
          };
        });
      const nextAgents = [...kept, ...added];
      setRosterResult({
        key: rightKey,
        value: {
          agents: nextAgents,
          rosterVersion: (roster?.rosterVersion ?? 0) + 1,
        } as unknown as GetAgentPanelOut,
      });
      if (change.add[0]) {
        selectHandoffAgent?.(change.add[0]);
      } else if (nextAgents.length === 0) {
        selectHandoffAgent?.(null);
      }
      return;
    }
    // ⛔ 版本号读不回来就不提交（#513）——不传 0、不传 -1、不省略。乐观锁的意义
    //    就是拒绝盲写，兜底等于把锁摘了。
    const rosterVersion = roster?.rosterVersion ?? null;
    if (!bearer || !selectedThreadId || rosterVersion === null) return;
    setRosterPending(true);
    setRosterMutateFailure(null);
    try {
      await updateAgentRoster(
        selectedThreadId,
        projectId,
        { add: [...change.add], remove: [...change.remove], expectedRosterVersion: rosterVersion },
        bearer,
      );
      // 重读服务端：界面上的编制**和下一次要用的版本号**都来自 `getAgentPanel`，
      // 不把写端口的响应体直接画上去，也不本地拼一个（#513 之后版本号只有一个事实源）。
      await loadRoster();
    } catch (failure) {
      setRosterMutateFailure({ cause: failure });
    } finally {
      setRosterPending(false);
    }
  }, [agentCatalog, bearer, isGuestLocal, loadRoster, rightKey, roster, selectHandoffAgent, selectedThreadId, projectId]);

  /**
   * issue #2259 —— rev-e2e 真栈实测过一次：点击侧栏已有对话，网络面板证实
   * `/chat/thr-<id>?_rsc=...` 的软导航预取请求确实发出了，但 `location.href`
   * 之后仍停在旧路由，主面板不切换。这个 Next 版本上 `useRouter().push()`
   * 不返回 Promise、也不暴露任何失败信号——软导航的 RSC fetch 一旦失败/卡住
   * （真栈负载高、模型调用占满连接池时更容易撞上），调用方无从得知这次
   * 导航有没有真的生效，用户看到的就是"点了没反应"。
   *
   * 反复实测（Playwright 真栈 e2e + 浏览器工具原样复刻 rev-e2e 的
   * read_page+left_click 路径，均可在
   * `apps/web/e2e/copilotkit-v2-thread-persistence.spec.ts` 的
   * 「裸路由 /chat 落地」用例里验证）软导航本身当前工作正常——所以这里不是
   * "猜"出来的修复，是给已经确认过的失败模式补一层兜底：软导航发出后给它一个
   * 短窗口自证成功；到点还没成功就退化为硬导航（`window.location.assign`）——
   * 牺牲一次整页刷新换回"点了必有反应"，不是伪装成功、也不掩盖任何真实报错。
   *
   * ⚠ **2026-08-30 人类实测反馈更正**：「每点一次会话都会整栏刷新」，且是**每次都
   * 发生**，不是像 issue #2259 描述的那样只在真栈负载高时偶发——这个频率分布本身
   * 就是判据，指向"自证成功"这一步的判据本身有系统性偏差，而不是软导航真的每次都
   * 卡住。旧判据只认 `window.location.pathname === path`：这一份来自浏览器 History
   * API 的信号会在**什么时候**真的等于目标路径，与 Next 这个版本的软导航实现细节
   * 绑定，本仓从未验证过它与"页面内容真的切到了新线程"这件事之间没有时间差——如果
   * 软导航先完成内容更新、`location.pathname` 却滞后同步（或反过来），这条判据就会
   * 对**每一次**导航都判"没成功"，与实测的"每点必刷新"完全吻合，比"软导航真的每次
   * 都卡住"这个假设更合理。
   *
   * 改法：判据换成"内容真的切换了没有"这个更接近本意的事实——`confirmedThreadIdRef`
   * 直接镜像 `initialThreadId` prop 本身（见上面该 ref 的声明；2026-09-02 从
   * `selectedThreadIdRef` 换成这份独立的 ref——原因见那条注释：`selectedThreadId`
   * 后来多了一条乐观赋值路径，不能再拿它当"路由真的确认切过去了"的信号），
   * 真的变成目标 `threadId` 才代表这次导航从路由到渲染整条链路都完成了，不依赖
   * `location.pathname` 这一层可能滞后的中间信号。两个判据**任一个**成立都算数
   * （`||`）——只放宽误判"卡住"的条件，不收紧，不会把真正卡住的情形误判成功。
   *
   * `navigationGeneration` 挡的是"检查窗口还没到点，用户已经点了下一条线程"
   * ——那种情况下无论哪个判据都早就不指向**这次**点击的目标，不该被上一次点击
   * 遗留的检查错误地判定为"卡住了"而强制硬导航打断新的选择。
   *
   * ⚠ **issue #2402 —— 上面两次修复都没堵住"退化动作本身"这个洞**：即使判据已经
   * 尽量准了，只要软导航在真实环境下（真栈负载高、模型调用占满连接池，#2259 原始
   * 场景）确实超过 4 秒才完成，判据到点时仍会判"没成功"——这不是判据错，是软导航
   * 这一次真的慢。此时原逻辑退化为 `window.location.assign(path)`：**整页**硬导航，
   * 会把 `app/chat/(v2)/layout.tsx` 挂的 `CopilotKitV2Shell`（连同它内部的会话列表
   * `threads` state）一起重新挂载——这正是人类截图里"左栏会话列表也变成 loading
   * 骨架"的直接原因，也是唯一一条会连累左栏的路径。
   *
   * 改法：兜底动作本身从"整页硬刷新"降级为"重试一次软导航"（再 `router.push`
   * 一次）。`router.push` 只会让 App Router 重新走一次已经在跑的软导航流程，
   * 不触碰 `window.location`，因此不会卸载 `(v2)/layout.tsx` 这层共享布局，左栏
   * 会话列表全程不受影响；"点了必有反应"（#2259 的原始诉求）仍然成立——只是"反应"
   * 换成了"再摧一把已经在飞的软导航"，而不是"炸掉整个页面重来"。
   */
  const pushThreadRoute = React.useCallback((threadId: string | null) => {
    const path = threadHref(threadId);
    cancelPendingFallback(); // 先作废上一次点击的兜底，再取本次代号（顺序反了本次代号会被自己作废）
    const generation = navigationGeneration.current;
    router.push(path);
    fallbackTimerRef.current = window.setTimeout(() => {
      fallbackTimerRef.current = null;
      if (navigationGeneration.current !== generation) return;
      if (confirmedThreadIdRef.current === threadId) return;
      if (window.location.pathname === path) return;
      router.push(path);
    }, 4_000);
  }, [cancelPendingFallback, router, threadHref]);

  const [mobileListOpen, setMobileListOpen] = React.useState(false);
  const mobileToggle = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (!mobileListOpen || !window.matchMedia) return;
    const desktop = window.matchMedia("(min-width: 768px)");
    function onResize() {
      // The desktop sidebar is independent. Do not resurrect a mobile page on rotation.
      if (desktop.matches) setMobileListOpen(false);
    }
    desktop.addEventListener("change", onResize);
    return () => desktop.removeEventListener("change", onResize);
  }, [mobileListOpen]);
  /**
   * 点击列表项——见组件顶部头注：切换到哪条线程只由这次点击本身、同步决定，
   * 不再经过防抖、不再等 `router.push` 结算之后再回读。round 2（150ms 防抖）、
   * round 3（`latestIntentRef` + `popstate` 时间窗）都是想在"显示状态要等导航
   * 结算"这个前提下把时序猜得更准，人类明确要求去掉这类猜测：`applyThreadSelection`
   * 在这里就是最终结果，`pushThreadRoute` 只负责让地址栏/浏览器历史跟上，不影响
   * 已经生效的显示状态，因此快速连续点击 A→B→C 无论各自的软导航请求最终以什么
   * 顺序结算，界面从点击 C 的那一刻起就已经稳定停在 C，不会再被 A/B 的迟到结算
   * 覆盖——没有"迟到结算"这个概念了，因为显示状态压根不读结算结果。
   */
  const selectThread = React.useCallback((threadId: string | null) => {
    setMobileListOpen(false);
    if (threadId === selectedThreadIdRef.current) return;
    applyThreadSelection(threadId);
    pushThreadRoute(threadId);
  }, [applyThreadSelection, pushThreadRoute]);

  const handleDraftSubmitted = React.useCallback(() => {
    submittedDraft.current = panelMountKey;
  }, [panelMountKey]);

  // 复点保留未发送的输入，不查找、复用或创建任何历史记录。
  const handleCreate = React.useCallback(() => {
    setQuery("");
    setAppliedQuery("");
    setFindMessages(false);
    setSearchFilter("all");
    setSearchEngaged(false);
    // 已提交但还没拿到 id 的面板仍在等待回复，新建时也要与它分离。
    if (selectedThreadIdRef.current === null && submittedDraft.current === panelGeneration.current) resetPanel();
    selectThread(null);
    window.requestAnimationFrame(() => {
      if (selectedThreadIdRef.current === null) {
        layoutRef.current?.querySelector<HTMLTextAreaElement>("textarea[data-chat-input]")?.focus({ preventScroll: true });
      }
    });
  }, [resetPanel, selectThread]);

  React.useEffect(() => {
    if (projectId !== null || !bearer) return;
    const openDraft = (event: Event) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      handleCreate();
    };
    window.addEventListener(OPEN_CHAT_DRAFT, openDraft);
    return () => window.removeEventListener(OPEN_CHAT_DRAFT, openDraft);
  }, [projectId, bearer, handleCreate]);

  const [handoffRefreshKey, setHandoffRefreshKey] = React.useState(0);
  const draftOrgId = session?.currentOrgId ?? null;
  const draftUserId = session?.userId ?? null;
  const openHandoffThread = React.useCallback((result: { newThreadId: string; targetAgentId: string }, view?: HandoffView) => {
    // UIUX r1 屏 4 P0-3：新线程不是空白——交接包摘要预填成首条消息草稿（接收方不自动开跑，发不发由用户定）。
    if (view) seedComposerDraft({ orgId: draftOrgId, userId: draftUserId, projectId, threadId: result.newThreadId }, handoffDraftText(view));
    selectHandoffAgent?.(result.targetAgentId);
    void reloadThreads();
    selectThread(result.newThreadId);
  }, [reloadThreads, selectHandoffAgent, selectThread, draftOrgId, draftUserId, projectId]);

  /**
   * `copilotkit-v2-panel.tsx` 把这次调用挂在 `onThreadResolved` —— 见该文件新增的
   * prop。只在 URL 尚未带真实 id 时才需要写地址栏（`selectedThreadId === null`，
   * 即这是"新建对话即发第一条消息"这条路径）；已经带 id 打开的线程续聊不会触发这个
   * 分支（`chatThreadIdRef` 初始值已经等于 URL 里的 id，不会"resolve 出一个不同的
   * id"）。
   *
   * ⚠ 刻意只调 `setSelectedThreadId`，不调组件顶部的 `applyThreadSelection`——
   * 这是唯一不该触发面板 remount 的"切换"：`panelMountKey` 保持不变，仍在飞的
   * SSE 流不会被打断。
   */
  const handleThreadResolved = React.useCallback((resolvedThreadId: string) => {
    // 上一份草稿的迟到回执不能覆盖用户刚打开的历史对话或下一份草稿。
    if (!mountedRef.current || panelGeneration.current !== panelMountKey || selectedThreadIdRef.current !== null) return;
    cancelPendingFallback();
    selectedThreadIdRef.current = resolvedThreadId;
    setSelectedThreadId(resolvedThreadId);
    window.history.replaceState(null, "", threadHref(resolvedThreadId));
    void reloadThreads();
  }, [cancelPendingFallback, panelMountKey, reloadThreads, threadHref]);

  const discovery = useThreadDiscovery({
    threads, bearer, local: isGuestLocal, project: projectId, query: settledQuery,
    body: findMessages, filter: searchFilter, current: selectedThreadId,
  });
  const cards = threads?.groups.flatMap((group) => group.cards) ?? [];
  const matches = discovery.groups.flatMap(group => group.cards);
  // Filtering the sidebar must not change the name of the open conversation.
  const selectedCard = matches.find(card => card.id === selectedThreadId) ?? cards.find(card => card.id === selectedThreadId);
  const lastVisible = React.useRef<{ bearer: typeof bearer; projectId: typeof projectId; card: ThreadCard }>();
  React.useLayoutEffect(() => {
    if (selectedCard) lastVisible.current = { bearer, projectId, card: selectedCard };
    else if (lastVisible.current?.card.id !== selectedThreadId || lastVisible.current?.bearer !== bearer || lastVisible.current?.projectId !== projectId) lastVisible.current = undefined;
  }, [bearer, projectId, selectedCard, selectedThreadId]);
  const last = lastVisible.current;
  const currentCard = selectedCard ?? (last && last.bearer === bearer && last.projectId === projectId && last.card.id === selectedThreadId ? last.card : undefined);
  const conversationTitle = displayConversationTitle(currentCard?.title, t("chatEntry.untitled"))
    ?? (projectId ? t("chatEntry.projectConversation") : t("chatEntry.personalConversation"));
  useBrowserTitle(conversationTitle);
  const returnToThread = [t("chatEntry.backToConversation"), conversationTitle].join(" · ");
  const canCreate = threads?.capabilities.includes("thread.mutate") ?? false;

  /**
   * issue #2075（TW-P2-6）—— 改名 / 删除。
   *
   * v2 轨道此前**根本没有**这两个操作：`ThreadCardButton` 的 `canMutate` 是
   * `selected && onRename && onDelete`，这里两个回调都没传 ⇒ 「…」菜单一次都没渲染过，
   * 用户在 v2 上建的对话既改不了名也删不掉。这不是"视觉缺口"，是功能缺口。
   *
   * ⚠ 2026-08-30 人类裁决（回应"hover 没选中的卡片看不到「…」菜单"）：`ThreadCardButton`
   *   现在对任意卡片都渲染菜单入口，不再要求 `selected`（`thread-list-shell.tsx` 头注）。
   *   版本号因此不能再借用"已经在取的 `threadDetail`"——那只覆盖当前选中的一条。改成
   *   提交那一刻现取：`onRename`/`onDelete` 收到具体 `threadId`，先 `getThread(threadId)`
   *   拿它的最新版本号，再带着这个刚读到的版本号提交，与旧轨道
   *   `personal-chat-screen.tsx`/`chat-read-screen.tsx` 同名回调同一套理由（#513 那条
   *   "版本号只有服务端读端口一个事实源"没有变，只是取的时机从"渲染时"推迟到"提交时"）。
   *
   * `mutatingThreadId` 记录当前操作的是哪一条，与 `selectedThreadId` 分开——否则操作
   * 一张未选中的卡片时，pending/失败提示会错渲到当前选中的另一张卡片上。
   */
  const [mutatingThreadId, setMutatingThreadId] = React.useState<string | null>(null);
  const [mutatePending, setMutatePending] = React.useState<"rename" | "delete" | null>(null);
  const [mutateFailureNotice, setMutateFailure] = React.useState<{ cause: unknown } | null>(null);
  const mutateFailure = mutateFailureNotice ? describeMutateFailure(mutateFailureNotice.cause, locale) : null;

  const handleRename = React.useCallback(async (threadId: string, title: string) => {
    if (!bearer) return;
    if (isGuestLocal) {
      renameGuestThread(threadId, title);
      await reloadThreads();
      if (threadId === selectedThreadId) await loadRightPanel();
      return;
    }
    setMutatingThreadId(threadId);
    setMutatePending("rename");
    setMutateFailure(null);
    try {
      const target = await getThread(threadId, projectId, bearer);
      await renameThread(threadId, projectId, title, target.thread.version);

      // 改名已经在服务端生效——本地立刻乐观修补缓存里的标题，不等一次可能失败的
      // 后台刷新（见 `patchThreadListCache` 头注）。缓存里没有这个 bearer 的既有
      // 数据（从未成功拉取过一次）时退回旧路径，直接等一次真实刷新。
      const optimistic = patchThreadListCache(sourceKey!, (list) => renameCardInThreadList(list, threadId, title));
      if (optimistic) {
        setThreads(optimistic);
        // Renaming can remove a result from the active search.
        if (appliedQuery) void reloadThreads();
        else void fetchThreadList().catch(() => undefined);
      } else {
        await reloadThreads();
      }
      if (threadId === selectedThreadId) await loadRightPanel(); // 标题与 version 都变了，重读详情保持一致
    } catch (failure) {
      // 卸载触发的中止不是一次真实的改名失败——见 `reloadThreads` catch 同一条注释。
      if (!mountedRef.current || (failure instanceof DOMException && failure.name === "AbortError")) return;
      setMutateFailure({ cause: failure });
    } finally {
      if (mountedRef.current) setMutatePending(null);
    }
  }, [appliedQuery, bearer, fetchThreadList, isGuestLocal, loadRightPanel, reloadThreads, selectedThreadId, projectId, sourceKey]);

  const handleDelete = React.useCallback(async (threadId: string) => {
    if (!bearer) return;
    if (isGuestLocal) {
      deleteGuestThread(threadId);
      const nextList = await fetchThreadList();
      setThreads(nextList);
      if (threadId === selectedThreadIdRef.current) {
        const next = nextList.groups.flatMap((group) => group.cards)[0]?.id ?? null;
        applyThreadSelection(next);
        router.replace(threadHref(next ?? null));
      }
      return;
    }
    setMutatingThreadId(threadId);
    setMutatePending("delete");
    setMutateFailure(null);
    try {
      const target = await getThread(threadId, projectId, bearer);
      await deleteThread(threadId, projectId, target.thread.version, null);

      // 删除已经在服务端生效——本地立刻乐观修补缓存把这条卡片摘掉，不等一次
      // 可能失败的后台刷新（见 `patchThreadListCache` 头注：刷新失败不该让
      // 已经删掉的卡片在本地看起来像还在）。缓存里没有这个 bearer 的既有数据时
      // 退回旧路径，直接等一次真实刷新——这种情况没有"旧数据"可乐观修补。
      const optimistic = patchThreadListCache(sourceKey!, (list) => removeCardFromThreadList(list, threadId));
      const nextList = optimistic ?? await fetchThreadList();
      setThreads(nextList);
      if (optimistic) void fetchThreadList().catch(() => undefined); // 后台补一次权威数据，失败不影响上面已生效的修补
      // 删的不是当前打开的这条 ⇒ 路由不该动，用户还在看别的对话。
      if (threadId === selectedThreadIdRef.current) {
        const next = nextList.groups.flatMap((group) => group.cards)[0]?.id ?? null;
        // 删掉的是当前这条 ⇒ 必须离开它的路由；一条都不剩就回 `/chat` 空状态。
        // 同步切一次显示状态（见组件顶部头注），不等 `router.replace` 结算。
        applyThreadSelection(next);
        router.replace(threadHref(next ?? null));
      }
    } catch (failure) {
      // 卸载触发的中止不是一次真实的删除失败——见 `reloadThreads` catch 同一条注释。
      if (!mountedRef.current || (failure instanceof DOMException && failure.name === "AbortError")) return;
      setMutateFailure({ cause: failure });
    } finally {
      if (mountedRef.current) setMutatePending(null);
    }
  }, [applyThreadSelection, bearer, fetchThreadList, isGuestLocal, router, projectId, sourceKey, threadHref]);

  /**
   * issue #2075（TW-P2-6）—— 搜索与置顶。
   *
   * 搜索是纯前端过滤：`listPersonalThreads` 契约里**没有**查询参数，服务端一次返回
   * 该用户的全部个人对话，所以在客户端过滤这份已经在手的数据是这条链路上唯一能做、
   * 也是正确的做法——不是"先做个假的等以后接后端"。
   *
   * 2026-09-03（F109 续，ad-hoc，见 `packages/contracts/src/chat.ts` `ThreadCard.pinned`
   * 头注）—— 置顶改为服务端持久化，`card.pinned` 直接是权威事实，不再有本地
   * `pinnedIds` 这份第二状态需要与服务端数据对齐。取代此前的 `lib/chat-pinned-threads.ts`
   * localStorage 方案（那份实现原样留在 git 历史里，不在这里删掉引用之外的东西）。
   */
  const [pinPending, setPinPending] = React.useState<string | null>(null);
  const [pinFailed, setPinFailed] = React.useState(false);
  const togglePin = React.useCallback(async (card: ThreadCard) => {
    if (isGuestLocal) {
      setGuestThreadPinned(card.id, !card.pinned);
      await reloadThreads();
      return;
    }
    // 防抖：同一条卡片的置顶请求还没落地时再点一次，忽略而不是并发发第二个请求
    // （并发的两次 `pin`/`unpin` 谁先谁后到达服务端不确定，版本号也可能已经过期）。
    if (!bearer || pinPending) return;
    setPinFailed(false);
    setPinPending(card.id);
    try {
      // `ThreadCard`（列表投影）没有 `version` 字段——与 `handleRename`/`handleDelete`
      // 同一条纪律（见上面两个回调的头注）：版本号只有 `getThread` 这个详情读端口
      // 一个事实源，提交那一刻现取，不在列表卡片上顺手带一份可能过期的版本号。
      const target = await getThread(card.id, projectId, bearer);
      await setThreadPinned(card.id, projectId, !card.pinned, target.thread.version);
      await reloadThreads();
    } catch {
      if (mountedRef.current) setPinFailed(true);
    } finally {
      if (mountedRef.current) setPinPending(null);
    }
  }, [bearer, isGuestLocal, pinPending, reloadThreads, projectId]);

  /**
   * issue #3356 —— 这里此前有一个 `matchesQuery` 前端过滤器。**删掉了**，没有搬到
   * 别处：搜索现在由服务端做（见 `appliedQuery` 头注）。留着它就是同一个筛选规则
   * 声明在两处，而且客户端那份只看得见已加载的一页，答案会与服务端不同。
   */
  /**
   * 渲染分组 = 「置顶」组（若有）+ 服务端的时间分组（已置顶的从里面摘出去，
   * 免得同一条对话在列表里出现两次——那正是"同一事实两处"在列表层的形态）。
   */
  const renderGroups: { label: string; cards: ThreadCard[] }[] = [];
  const filing = useFiledThreads(panelOwner);
  const pinnedCards = matches.filter((card) => card.pinned && filing.accept(card));
  if (pinnedCards.length > 0) renderGroups.push({ label: "置顶", cards: pinnedCards });
  for (const group of discovery.groups) {
    const rest = group.cards.filter((card) => !card.pinned && filing.accept(card));
    if (rest.length > 0) renderGroups.push({ label: group.label, cards: rest });
  }
  const visibleCardCount = renderGroups.reduce((sum, group) => sum + group.cards.length, 0);

  /**
   * issue #2039（UIUX 三轮迭代第 1 轮 gap #2）—— 375px 响应式。此前 `w-64 shrink-0`
   * 侧栏在手机宽度常驻，把主区压到 ~119px（真栈实测横向溢出 313px，
   * `.copilotkit-v2-uiux/empty-mobile-375.png` 修复前版）。修法与旧轨道
   * `personal-chat-screen.tsx` 的 list/detail 同一心智：<md 只显示两者之一，
   * 顶部一个仅手机可见的开关在「对话列表 ↔ 当前对话」之间切换；≥md 两栏并排不变。
   * 路由跳转（选中线程/新建）天然重挂载本组件，`mobileListOpen` 自动归位。
   */
  /**
   * issue #2068（TW-P0-3 读半 / TW-P0-4）—— 右栏 Inspector 需要的三样「面板 body 里
   * 才拿得到」的真实状态，由 `CopilotKitV2Panel` 经回调上抛。
   *
   * ⚠ 为什么是回调而不是把 `agent` 提上来：`agent` 由 `CopilotKit` provider 在面板
   * 内部经 `useAgent()` 取得，提上来要么把 provider 边界推到外壳（会 remount 整条
   * SSE 连接），要么在外壳再建一个第二实例（两条连接，两份 run 状态）。既有的
   * `onMessageSent` / `onArtifactLanded` 已经是同一套「面板向外壳上报真实事件」的
   * 模式，这三个是它的延续，不是新机制。
   */
  const [planTodos, setPlanTodos] = React.useState<readonly PlanTodo[] | null>(null);
  const [runState, setRunState] = React.useState<{
    readonly isRunning: boolean;
    readonly phaseLabel: string | null;
    readonly phaseLabelOwned?: boolean;
    readonly startedAt: number | null; readonly recoveryDiagnostic?: string | null;
  }>({ isRunning: false, phaseLabel: null, startedAt: null });
  const [pendingMaterialsCount, setPendingMaterialsCount] = React.useState(0);
  const [uploadingMaterialsCount, setUploadingMaterialsCount] = React.useState(0);

  /**
   * 向壳层登记「这条会话有活在跑」。壳层切换组织之前要回答「切走会怎样」，
   * 而知道答案的是这里——`runState.isRunning` 就是用户屏幕上那个「正在跑」。
   * 登记而不是让壳层去问服务端：壳层挂在 47 个页面上，加一条常驻轮询的代价
   * 远大于它要说的那一句话，而且轮询来的数字可能跟用户眼前看到的不一致。
   * key 带 threadId，换会话自动换账；组件卸载自动销账。
   */
  useReportShellBusy(`chat:${selectedThreadId ?? "none"}`, runState.isRunning);

  /**
   * 对话列表保鲜（状态点 / 排序）：每 10 秒 + 窗口回焦各刷一次。
   *
   * ⚠ 这条节奏此前**寄生在铃铛组件的 `onRefresh` 上**。#3246 把铃铛搬去
   * 图标导航栏之后，它必须留在聊天外壳——否则会随铃铛一起搬走，对话列表从此不再自动
   * 刷新，而没有任何测试会红（老位置的组件还在，只是不在这一屏）。
   */
  /*
   * ⚠ `session ?` 这个门要跟着一起搬：老位置的挂载点本身带着 `session &&` 这个条件
   * （铃铛只在有会话时才渲染），没有会话时这条轮询根本不起。去掉门就是在无会话的渲染路径上凭空多出一条 10 秒定时器 + 一次 focus 订阅，
   * 而 `reloadThreads` 没有 bearer 只会打出注定 401 的请求。搬家要连门一起搬。
   */
  useIntervalFocusRefresh(session && !isGuestLocal ? reloadThreads : undefined);

  const [searchRequest, requestSearchFocus] = React.useReducer((count: number) => count + 1, 0);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const layoutRef = React.useRef<HTMLDivElement>(null);
  const sessionPaneId = React.useId();
  const [sessionWidth, setSessionWidth] = React.useState<number>(CHAT_SESSION_WIDTH.reset);
  const splitLayout = !singleConversation && !hostPanel;
  const {
    sessionListCollapsed, updateSessionListCollapsed, setInspectorWidth, overviewPage, closeRequest, requestClose,
  } = useChatSessionPane(layoutRef, splitLayout);
  const [sidebar, setSidebar] = React.useState<HTMLDivElement | null>(null);
  const [titleTarget, setTitleTarget] = React.useState<HTMLDivElement | null>(null);
  // Never interpret an empty search result or an unavailable list as a first session.
  const noConversations = !!threads && cards.length === 0 && !threads.nextCursor && !listError && !filtering && !appliedQuery && !isGuestLocal;
  const entryLayout = React.useMemo(() => splitLayout ? {
    sidebar, title: titleTarget, noConversations, showConversation: () => setMobileListOpen(false),
  } : null, [sidebar, titleTarget, splitLayout, noConversations]);
  const [overviewTriggerTarget, setOverviewTriggerTarget] = React.useState<HTMLSpanElement | null>(null);

  React.useEffect(() => {
    if (!splitLayout) return;
    try {
      setSessionWidth(readChatSessionWidth(window.localStorage));
    } catch { /* The layout remains usable without browser storage. */ }
  }, [splitLayout]);
  const updateSessionWidth = (width: number) => {
    setSessionWidth(width);
    try { writePanelWidth(CHAT_SESSION_WIDTH.id, width, window.localStorage); } catch { /* Browser storage is optional. */ }
  };
  React.useEffect(() => {
    if (singleConversation) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat || event.shiftKey || event.altKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      // Hidden on mobile or when collapsed on desktop. Focus after React reveals it.
      if (overviewPage) requestClose();
      if (searchRef.current?.getClientRects().length === 0) {
        const layout = layoutRef.current;
        if (layout && getComputedStyle(layout).flexDirection === "column") setMobileListOpen(true);
        else if (splitLayout) updateSessionListCollapsed(false);
      }
      requestSearchFocus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [singleConversation, splitLayout, updateSessionListCollapsed, overviewPage, requestClose]);
  React.useEffect(() => {
    if (searchRequest === 0) return;
    // Allow the inspector to yield its space before focusing the search field.
    const frame = window.requestAnimationFrame(() => {
      searchRef.current?.focus();
      searchRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [searchRequest]);

  const sessionToggleLabel = t(sessionListCollapsed ? "chatEntry.expandConversationList" : "chatEntry.collapseConversationList");
  const sessionToggle = splitLayout && (
    <button type="button"
      className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:flex"
      data-testid="chat-session-list-toggle"
      aria-label={sessionToggleLabel}
      title={sessionToggleLabel}
      aria-controls={sessionPaneId}
      aria-expanded={!sessionListCollapsed}
      onClick={() => updateSessionListCollapsed(!sessionListCollapsed)}
    >
      <PanelLeft aria-hidden className="h-4 w-4" />
    </button>
  );
  const audience = t(threadAudienceKey(selectedThreadId, threadDetail?.thread));
  const threadShareButton = selectedThreadId && bearer && threadDetail?.thread.id === selectedThreadId && threadDetail.messages.length > 0 && threadDetail.thread.createdBy === session?.userId && <ChatShareButton audience={audience} key={JSON.stringify([selectedThreadId, bearer, currentOrgId])} threadId={selectedThreadId} bearer={bearer} compact={splitLayout && threadShareTarget === undefined} />;
  return (
    <ChatEntryContext.Provider value={entryLayout}>
    <ChatUploadProgress>
    <div ref={layoutRef} data-chat-layout={splitLayout || undefined}
      className="relative flex h-full min-h-0 w-full min-w-0 flex-col md:flex-row">
      {!singleConversation && <>
      <div data-chat-list-control className={cn("flex items-center md:hidden", splitLayout && !mobileListOpen
        ? "absolute left-1 top-2 z-20 rounded-xl bg-card/90 backdrop-blur-md"
        : "border-b border-border-subtle px-3 py-2")}>
        <Button
          size="xs"
          variant="ghost"
          ref={mobileToggle}
          className="h-10 min-w-10 max-w-full"
          data-testid="copilotkit-v2-mobile-list-toggle"
          aria-controls={sessionPaneId}
          aria-label={mobileListOpen ? returnToThread : t("chatEntry.conversationList")}
          aria-expanded={mobileListOpen}
          onClick={(event) => {
            // Touch users opening the list to browse should not get a soft keyboard.
            if (!mobileListOpen && event.detail === 0) requestSearchFocus();
            setMobileListOpen(!mobileListOpen);
          }}
        >
          <PanelLeft aria-hidden className="h-4 w-4" />
          {mobileListOpen ? <span className="min-w-0 truncate">{returnToThread}</span> : !splitLayout && t("chatEntry.conversationList")}
        </Button>
      </div>
      <aside
        className={cn(
          "relative min-h-0 w-full min-w-0 flex-1 flex-col gap-2 border-r border-border-subtle bg-panel pb-2 md:flex-none",
          splitLayout ? "md:w-[var(--chat-session-width)] md:min-w-40" : "md:w-64",
          mobileListOpen ? "flex" : "hidden",
          splitLayout && sessionListCollapsed ? "md:hidden" : "md:flex",
        )}
        style={splitLayout ? { "--chat-session-width": `${sessionWidth}%` } as React.CSSProperties : undefined}
        id={sessionPaneId}
        aria-label={t("chatEntry.conversationList")}
        onKeyDown={event => {
          if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing ||
              event.keyCode === 229 || event.repeat || !event.currentTarget.contains(event.target as Node) ||
              (event.target as Element).closest("form") || composingSearch) return;
          if ((event.target === searchRef.current || searchEngaged) && (query || filtering)) {
            event.preventDefault();
            clearConditions();
            searchRef.current?.focus();
          } else if (mobileListOpen) {
            event.preventDefault();
            setSearchEngaged(false);
            setMobileListOpen(false);
            mobileToggle.current?.focus({ preventScroll: true });
          } else if (event.target === searchRef.current || searchEngaged) {
            event.preventDefault();
            setSearchEngaged(false);
            layoutRef.current?.querySelector<HTMLTextAreaElement>("textarea[data-chat-input]")?.focus({ preventScroll: true });
          }
        }}
        data-testid="copilotkit-v2-thread-sidebar"
      >
        <SidebarBrandHeader>{!sessionListCollapsed && sessionToggle}</SidebarBrandHeader>
        {splitLayout && <PanelResizeHandle
          edge="right"
          width={sessionWidth}
          percentage={{ ...CHAT_SESSION_WIDTH, containerWidth: () => layoutRef.current?.clientWidth ?? 0 }}
          onWidthChange={updateSessionWidth}
          controls={sessionPaneId}
          label={t("chatEntry.resizeConversationList")}
          className="hidden md:block"
          testId="chat-session-resize"
        />}
        {/* 2026-09-08 人类直接指令：任务提醒改成全局通知中心（服务端 `/notifications`）。
            issue #3246（2026-09-10 人类原话「这个 notification icon 放在左边的 navbar 吧」）
            起，铃铛不在这里了——它挂在全局图标导航栏底部（`components/shell/rail-notifications.tsx`）。
            铃铛顺带承担的「对话列表保鲜」那半边留在本文件：它属于聊天外壳，不该跟着搬走。 */}
        <div className="flex shrink-0 flex-col gap-0.5 px-3">
          <NewThreadButton onClick={handleCreate} disabled={!bearer} label={t("chatEntry.untitled")} />
          {/* issue #2039（第 3 轮 gap #2，fidelity P2）——个人对话上下文如实说明，
              与旧轨道 `personal-chat-screen.tsx` 同一句文案，不画假项目名填空。 */}
          {projectId ? <p className="text-10 text-muted-foreground">{t("chatEntry.projectHint")}</p> : null}
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-card-foreground/80" />
            <Input
              className="peer h-10 rounded-lg border-transparent bg-transparent pl-10 text-14 placeholder:text-card-foreground/90 transition-colors duration-fast hover:bg-muted focus:bg-card focus:placeholder:text-muted-foreground"
              ref={searchRef}
              type="search"
              data-testid="chat-task-workbench-thread-search"
              aria-label={t(findMessages ? "chatEntry.body" : "chatEntry.search")}
              placeholder={t(findMessages ? "chatEntry.bodyHint" : "chatEntry.searchPlaceholder")}
              onFocus={() => setSearchEngaged(true)}
              aria-keyshortcuts="Meta+K Control+K"
              onCompositionStart={() => setComposingSearch(true)}
              onCompositionEnd={() => setComposingSearch(false)}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {!query && <kbd aria-hidden title={t("chatEntry.searchShortcut")} className="pointer-events-none absolute right-3 top-3 hidden font-sans text-12 text-muted-foreground peer-focus:hidden xl:block">{macShortcut ? "⌘ K" : "Ctrl K"}</kbd>}
          </div>
          {filing.ids.length > 0 && <button type="button" className="transition-colors duration-fast w-full rounded-lg px-3 py-1.5 text-left text-13 text-muted-foreground hover:bg-muted"
            data-testid="chat-filed" aria-pressed={filing.show} onClick={() => filing.setShow(!filing.show)}>
            {t(filing.show ? "chatEntry.history" : "chatEntry.archiveView")}
          </button>}
          {filing.error && <span role="alert">{t("chatEntry.fileError")}</span>}
          {(searchEngaged || filtering) && (
            <div role="group" aria-label={t("chatEntry.searchPlaceholder")} className="flex flex-wrap items-center gap-1">
              {(["body", "failed", "files"] as const).map(mode => (
                <Button key={mode} type="button" variant="ghost" size="xs" data-testid={`thread-filter-${mode}`}
                  aria-pressed={mode === "body" ? findMessages : searchFilter === mode}
                  className="text-12 aria-pressed:bg-muted aria-pressed:text-foreground"
                  onClick={() => {
                    if (mode === "body") setFindMessages(!findMessages);
                    else setSearchFilter(mode === searchFilter ? "all" : mode);
                    searchRef.current?.focus();
                  }}>
                  {t(mode === "body" ? "chatEntry.body" : mode === "files" ? "chatEntry.withFiles" : "chatEntry.failedOnly")}
                </Button>
              ))}
            </div>
          )}
          {splitLayout && !projectId && <div ref={setSidebar} hidden={filtering} className="empty:hidden" />}
        </div>
        {listError ? (
          <div className="flex items-center gap-1 px-3 text-12 text-destructive">
            <span role="alert" data-testid="copilotkit-v2-thread-list-error" className="min-w-0 flex-1 break-words">{listError}</span>
            <Button size="xs" variant="outline" onClick={() => void reloadThreads()}>{t("ui.retry")}</Button>
          </div>
        ) : null}
        {/* ⚠ 改名/删除的失败信息**只**在卡片自己的表单里显示（`ThreadCardButton` 的
            `failure` prop，锚点 `chat-thread-mutate-error`）——在侧栏再印一份，就是同一件事
            声明在两处，且用户会看到两条一模一样的红字。 */}
        {pinFailed && <div role="alert" className="flex items-center justify-between px-3 text-12 text-destructive">
          {t("chatEntry.pinFailed")}
          <Button size="xs" variant="ghost" onClick={() => setPinFailed(false)}>{t("common.close")}</Button>
        </div>}
        {/* 2026-08-29 Claude Design 重设计稿——左栏不再画「本线程的 AI 团队」编制卡
            （人类原话「去掉本线程的AI团队 当前编制为空,从agent市场加入 这一块」）。
            issue #2052（CK-P7）的编制读写能力「没有被移除，换了入口」：`roster`/
            `runRosterMutation`/`agentCandidates` 这些状态原样保留，改传给右栏
            `ChatTaskInspector` 的 `roster` prop，渲染成新增的「编制」页签（见下面
            该组件调用处）。人类 2026-08-29 明确选择「移到右栏 Inspector 里」而不是
            彻底去掉入口——这不是本次重设计的默认选项，是就地问过之后的裁决。
            `copilotkit-v2-roster-landing.spec.ts`（CK-P7 e2e 验收）同步改成先点开
            「编制」页签，不再断言左栏常驻可见。 */}
        <div
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3"
          data-testid="copilotkit-v2-thread-list"
          /* 见 `listInteractingRef` 头注——点击这条锁只在真的按下时才生效，不影响
             hover/滚动；`pointercancel`/`pointerleave` 兜底松开，避免手指划出列表
             却没有触发 `pointerup`（比如拖拽滚动到边界）时列表永久冻结在旧顺序。 */
          onPointerDown={() => { listInteractingRef.current = true; }}
          onPointerUp={releaseListInteraction}
          onPointerCancel={releaseListInteraction}
          onPointerLeave={releaseListInteraction}
        >
          {/* issue #2039（第 2 轮 gap #2）——此前 `flatMap` 把服务端已经分好的
              「今天/本周」时间分组（`listPersonalThreads.out.groups[].label`，契约
              封闭枚举）压平丢掉了（fidelity rubric D3 明确要求分组）。这里按组渲染
              组头；空组服务端本来就不下发，不需要前端过滤。 */}
          {/* issue #2039（第 3 轮 gap #3，uiux-standards U1）——列表在读（threads
              还没回来）时给骨架行，不再闪一帧「还没有对话」的假空态。 */}
          {filtering && <div role="status" className="px-3 py-1 text-11 text-muted-foreground" data-testid="thread-match-count">
            {discovery.pending || query.trim() !== settledQuery ? t("chatEntry.reading")
              : t("chatEntry.matches", { count: visibleCardCount })}
            <span className="sr-only"> {t("chatEntry.hideBriefing")}</span>
            {hasMorePages(threads) && <p>{t("chatEntry.moreHistory")}</p>}
            {discovery.incomplete && <p>{t("chatEntry.partial")}</p>}
          </div>}
          {discovery.missed && <p role="status" className="px-3 text-12 text-destructive">{t("chatEntry.unavailable")}</p>}
          {threads === null && listError === null ? (
            <div data-testid="loading" className="flex animate-pulse flex-col gap-2 px-1 py-2" aria-hidden>
              <div className="h-12 rounded-md bg-muted" />
              <div className="h-12 rounded-md bg-muted" />
              <div className="h-12 rounded-md bg-muted" />
            </div>
          ) : listError && visibleCardCount === 0 ? null : visibleCardCount === 0 && filtering
            ? discovery.pending || query.trim() !== settledQuery ? null : (
            <div className="flex flex-col items-start gap-2 px-1 py-2">
              <p role="status" className="max-w-full break-words text-11 text-muted-foreground" data-testid="chat-task-workbench-thread-search-empty">
                {findMessages || searchFilter !== "all" ? t("chatEntry.noMatches")
                  : t("chatEntry.noSearchResults", { query: appliedQuery })}
              </p>
              <Button size="sm" variant="outline" onClick={() => {
                clearConditions();
                searchRef.current?.focus();
              }}>
                {t("chatEntry.clearFilters")}
              </Button>
            </div>
          ) : visibleCardCount === 0 ? (
            <p className="px-1 py-2 text-11 text-muted-foreground">{t("chatEntry.emptyList")}</p>
          ) : (
            renderGroups.map((group) => (
              <React.Fragment key={group.label}>
                <p className="px-3 pb-1 pt-5 text-12 font-medium text-muted-foreground">{THREAD_GROUP_MESSAGES[group.label] ? t(THREAD_GROUP_MESSAGES[group.label]!) : group.label}</p>
                {group.cards.map((card) => (
                  <ThreadDiscoveryRow key={panelOwner + card.id} card={card} discovery={discovery} filter={searchFilter}
                    searching={filtering} onMatch={(message) => {
                      selectThread(card.id);
                      discovery.setTarget({ threadId: card.id, message });
                    }}>
                    <ThreadCardButton
                      card={card}
                      selected={card.id === selectedThreadId}
                      onSelect={() => selectThread(card.id)}
                      pinned={card.pinned}
                      pinBusy={pinPending !== null}
                      onTogglePin={() => void togglePin(card)}
                      filed={filing.show}
                      onFile={canCreate ? () => filing.toggle(card.id) : undefined}
                      onRename={canCreate ? (title) => void handleRename(card.id, title) : undefined}
                      onDelete={canCreate ? () => void handleDelete(card.id) : undefined}
                      pending={card.id === mutatingThreadId ? mutatePending : null}
                      failure={card.id === mutatingThreadId ? mutateFailure : null}
                    />
                  </ThreadDiscoveryRow>
                ))}
              </React.Fragment>
            ))
          )}
          {/*
            issue #3356 —— 「加载更多」。

            ⚠ 显隐的唯一判据是服务端的 `nextCursor`（`hasMorePages`）：全部加载完
              之后它就是 `null`，按钮不渲染——不是渲染一个点了没反应的按钮
              （本仓刚修过一批这个形状：#3311 通知点击、#3317 重试按钮）。
            ⚠ 骨架期（`threads === null`）不渲染：那时还不知道有没有下一页，
              画一个按钮出来等于在猜。
          */}
          {hasMorePages(threads) ? (
            <div className="px-1 pb-2 pt-1">
              <Button
                size="xs"
                variant="ghost"
                className="text-13 text-muted-foreground"
                data-testid="chat-thread-list-load-more"
                disabled={loadMorePending}
                onClick={() => void loadMore()}
              >
                {loadMorePending ? t("ui.loading") : t("chatEntry.loadMore")}
              </Button>
              {loadMoreError ? (
                <p className="pt-1 text-10 text-destructive" data-testid="chat-thread-list-load-more-error">
                  {loadMoreError}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </aside></>}
      <div data-chat-center={splitLayout || undefined} className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !singleConversation && mobileListOpen ? "hidden md:flex" : "flex")}>
        {projectId && !singleConversation ? <ProjectChatContextBar projectId={projectId} orgId={currentOrgId} bearer={bearer} returnHref={projectReturnHref} /> : null}
        {cloudPresetNeedsSignIn ? (
          <div
            data-testid="chat-cloud-auth-banner"
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-destructive/20 bg-destructive/5 px-4 py-2.5 text-12 text-foreground"
          >
            <div className="flex min-w-0 items-center gap-2">
              <AlertTriangle aria-hidden className="h-4 w-4 shrink-0 text-destructive" />
              <span className="font-medium text-foreground">
                {locale === "en"
                  ? `Plan ${activeModelPolicy.preset === "hybrid-flagship" ? "C" : "B"} uses remote WorkspaceX cloud models. Please sign in or register first, or switch back to local Plan A.`
                  : `当前已选择套餐 ${activeModelPolicy.preset === "hybrid-flagship" ? "C" : "B"}（远端云端模型），本机尚未登录。请先登录或免费注册，或切回本机免费模型。`}
              </span>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Link
                href="/login?next=/chat"
                data-testid="chat-cloud-auth-login-btn"
                className="inline-flex items-center rounded-control bg-primary px-3 py-1 text-12 font-medium text-primary-foreground transition-colors duration-fast hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {locale === "en" ? "Sign In" : "立即登录"}
              </Link>
              <Link
                href="/register?next=/chat"
                data-testid="chat-cloud-auth-register-btn"
                className="inline-flex items-center rounded-control border border-border bg-card px-3 py-1 text-12 font-medium text-foreground transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {locale === "en" ? "Register Free" : "免费注册"}
              </Link>
              <button
                type="button"
                data-testid="chat-cloud-auth-switch-local-btn"
                onClick={() => void handleSwitchBackToLocalPlan()}
                className="inline-flex items-center rounded-control px-2.5 py-1 text-12 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {locale === "en" ? "Switch to Local A" : "切回本地模型 A"}
              </button>
            </div>
          </div>
        ) : null}
        <div className="relative flex min-h-0 flex-1 flex-col">
        {threadShareTarget !== undefined ? (threadShareTarget && threadShareButton ? createPortal(threadShareButton, threadShareTarget) : null)
          : splitLayout ? (
            <ChatConversationHeader
              key={selectedThreadId}
              title={conversationTitle}
              project={!!projectId}
              projectId={projectId}
              audience={audience}
              onRename={canCreate && selectedThreadId && currentCard ? text => handleRename(selectedThreadId, text) : undefined}
              saving={mutatePending !== null}
              failure={selectedThreadId === mutatingThreadId ? mutateFailure : null}
              sidebarToggle={sessionListCollapsed && sessionToggle}
              share={threadShareButton}
              contextTarget={setTitleTarget}
              overviewTarget={showTaskInspector ? setOverviewTriggerTarget : undefined}
            />
          ) : (
            <div className="flex h-14 shrink-0 items-center gap-2 px-3 md:h-16 md:px-6" data-testid="copilotkit-v2-thread-topbar">
              <span className="mr-auto truncate text-14 font-semibold text-card-foreground md:text-16" data-testid="copilotkit-v2-thread-topbar-title" title={conversationTitle}>
                {conversationTitle}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-12 text-muted-foreground md:text-13" data-testid="copilotkit-v2-thread-topbar-visibility">
                <Lock aria-hidden className="h-3.5 w-3.5" />
                {t(projectId ? "chatEntry.projectVisibility" : "chatEntry.privateVisibility")}
              </span>
              {threadShareButton}
            </div>
          )}
        <div className="min-h-0 flex-1">
        {/* AG07 handoff 卡片经 context 进消息流（Agent 的一条消息），不再钉在线程头下（UIUX r1 屏 4 P0-1）。 */}
        <ChatHandoffStream
          fallbackEmptyState={emptyState}
          threadId={isGuestLocal ? null : selectedThreadId}
          sessionToken={isGuestLocal ? undefined : (bearer ?? undefined)}
          refreshKey={handoffRefreshKey}
          onOpenThread={openHandoffThread}
          onOpenSourceThread={selectThread}
        >
        {/* issue #4244：助手消息引用来自同一次 `getThread`（`onMessageSent` 会重读）。 */}
        <ThreadCitationsProvider messages={threadDetail?.messages}>
        <CopilotKitV2Panel
          key={panelMountKey}
          chatThreadId={selectedThreadId}
          observedRunId={observedRunId}
          projectId={projectId}
          onDraftSubmitted={handleDraftSubmitted}
          onThreadResolved={handleThreadResolved}
          onLeaveUnavailableThread={() => selectThread(null)}
          /* 🔴 issue #2094 —— 除右栏外还要重读左栏线程列表。
             自动命名与卡片状态都发生在服务端（首条消息落库时改 `chat_threads.title`，
             `status` 由最近一次 run 派生），而侧栏此前只在挂载与增删线程时取一次。
             于是服务端已经把标题改成任务名了，屏幕上那张卡还写着「新对话」——
             真栈实测 `TW-P1-1` 红在这里，红的并不是服务端那一半
             （`tests/chat/thread-card-projection.test.ts` 5 条全绿，证明起名真的发生了）。
             ⚠ 复用既有的 `onMessageSent`，不新加 prop：panel 那侧是在途高冲突区
             （#2072），而这个回调本来就是「一轮对话有动静了」这个事实，不是右栏专用的。 */
          onMessageSent={() => {
            void loadRightPanel();
            void reloadThreads();
            setHandoffRefreshKey((n) => n + 1);
            if (selectedThreadId) onConversationSettled?.(selectedThreadId);
          }}
          /* issue #2050 —— 落地成功后重读右栏「产物」，让新产物真的出现在栏里。 */
          onArtifactLanded={() => void loadRightPanel()}
          /* issue #2068 —— 见上面三个 state 的注释：面板向外壳上报真实运行/计划状态。 */
          onPlanTodosChange={setPlanTodos}
          onRunStateChange={setRunState}
          onPendingMaterialsChange={setPendingMaterialsCount}
          onUploadingMaterialsChange={setUploadingMaterialsCount}
          /* issue #3347 —— 右栏「材料」页签的上传入口（点击 + 拖拽）要用的正是
             composer 那一个（同一个）附件控制器。面板把它的最小能力面上报到这里，外壳
             原样转给 `ChatTaskInspector`；外壳不自己 `useChatAttachments`——那会造出
             第二条 pending 队列，上传成功但发消息时不跟着走（#3346 的形状）。 */
          onAttachUploadPortChange={setAttachUploadPort}
          threadAttachments={materials?.items ?? null}
          archived={archived}
          canWrite={canWriteThread}
          canDecide={canWriteThread && (personalOwnerCanDecide || threadDetail?.capabilities.includes("approval.decide") === true)}
          canGeneratePersona={canGeneratePersona}
        />
        </ThreadCitationsProvider>
        </ChatHandoffStream>
        </div>
        </div>
      </div>
      {/* issue #2068（TW-P0-4）—— 右栏从「产物 + 材料」固定两段堆叠换成四页签动态
          Inspector（进度 / 材料 / 产物 / 运行详情），按真实信号自动切换、无内容折叠成
          40px 图标栏。产物/材料两块仍是原来那两个组件（`ChatArtifactsPanel` /
          `ChatMaterialsPanel`），只是移进页签里——不另造第二份视觉。
          页签选择规则抽在 `lib/chat-task-inspector-tabs.ts`（有 vitest 逐条钉死）。
          issue #2099（真实 devapp 实测：条目点了没反应）—— `onOpenArtifact` 打开下面
          的只读预览弹窗；`ChatTaskInspector` 内部把它原样转给 `ChatArtifactsPanel`
          的 `onOpen`，不在这一层重新实现点击逻辑。 */}
      {showTaskInspector && <ChatTaskInspector
        sessionOverview
        dockedOverview={splitLayout}
        overviewPage={overviewPage}
        closeRequest={closeRequest}
        onDockedWidthChange={setInspectorWidth}
        overviewTriggerTarget={overviewTriggerTarget}
        citedMessages={threadDetail?.messages}
        hostPanel={hostPanel}
        onRunStarted={handleExternalRunStarted}
        projectId={projectId}
        canEditArtifacts={canWriteThread && canGeneratePersona}
        bearer={bearer ?? undefined}
        hasSelection={selectedThreadId !== null}
        threadId={selectedThreadId}
        artifacts={artifacts}
        materials={materials}
        loading={rightLoading}
        artifactsError={artifactsError}
        materialsError={materialsError}
        onRetry={() => void loadRightPanel()}
        onOpenArtifact={(item) => setOpenArtifact({ artifactId: item.artifactId, title: item.title })}
        pendingMaterialsCount={pendingMaterialsCount}
        uploadingMaterialsCount={uploadingMaterialsCount}
        attachUploadPort={attachUploadPort}
        /* issue #3347 —— 只读/归档时上传入口禁用并写出理由，理由与 composer 底部
           那行同源（`canWriteThread`/`archived`）。服务端本就按 `composer.send` 能力
           拒绝越权上传（`NO_WRITE_ROLE`），这里只是让前端诚实反映它已经在拒的事。 */
        uploadDisabledReason={
          archived ? t("chatEntry.uploadArchived")
            : !canWriteThread ? t("chatEntry.uploadReadOnly")
              : selectedThreadId === null ? t("chatEntry.uploadNoThread")
                : null
        }
        planTodos={planTodos}
        isRunning={runState.isRunning}
        runPhaseLabel={runState.phaseLabel}
        runPhaseLabelOwned={runState.phaseLabelOwned}
        runStartedAt={runState.startedAt}
        recoveryDiagnostic={runState.recoveryDiagnostic}
        /* phase-18 F09 —— 右栏「记忆」页签（会话知识面板）。与编制同一条规则：选中了线程才开。 */
        showKnowledge={selectedThreadId !== null}
        /* 2026-08-29——CK-P7 编制搬进右栏「编制」页签（见上面移除左栏 `RosterPanel`
           那处的头注）。只在选中了一条线程时传，未选中时整个 prop 是 `undefined`，
           `ChatTaskInspector` 因此完全不渲染这个页签——与此前"未选中线程时左栏
           也不画编制卡片"是同一条规则，只是换了地方生效。 */
        roster={selectedThreadId === null ? undefined : {
          roster,
          loading: rosterLoading,
          error: rosterError,
          hasSelection: selectedThreadId !== null,
          // rebase 注：main 在这之后合入了 CK-P8（归档只读态，`getThread` 真实下发
          // `thread.archived`）。服务端 `update-agent-roster.ts` 本就对归档线程拒绝
          // （`THREAD_ARCHIVED_READONLY`），但按「按钮不渲染 且 接口拒绝」的既有
          // 纪律，编辑入口也不该在归档线程上渲染——不是新增能力，是让前端诚实
          // 反映服务端已经在拒的事。
          canMutate: canWriteThread && (isGuestLocal || threadDetail?.capabilities.includes("thread.mutate") === true),
          pending: rosterPending,
          mutateFailure: rosterMutateFailure,
          candidates: agentCandidates,
          candidatesLoading: agentCatalogKey !== null && currentCatalog === null,
          candidatesError: agentCatalogError,
          onAdd: (agentId) => {
            const trimmed = agentId.trim();
            if (trimmed !== "") void runRosterMutation({ add: [trimmed], remove: [] });
          },
          onRemove: (agentId) => void runRosterMutation({ add: [], remove: [agentId] }),
          onRetry: () => void loadRoster(),
        }}
      />}
      {/* issue #2099 —— 只读预览弹窗，Radix `Dialog` 自己 portal 到 body，挂在这个
          位置纯粹是"逻辑上属于这棵组件树"，不影响实际渲染层级。个人线程恒
          `projectId=null`（本壳从不传 projectId，与 `landAsArtifact`/`listThread
          Artifacts` 等同一约定）。 */}
      {openArtifact !== null && selectedThreadId !== null ? (
        <ChatArtifactPreviewDialog
          threadId={selectedThreadId}
          projectId={projectId}
          artifactId={openArtifact.artifactId}
          title={openArtifact.title}
          bearer={bearer ?? undefined}
          onClose={() => setOpenArtifact(null)}
        />
      ) : null}
    </div>
    </ChatUploadProgress>
    </ChatEntryContext.Provider>
  );
}
