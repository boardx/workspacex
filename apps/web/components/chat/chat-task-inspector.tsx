"use client";
import { renderChatPhase } from "@/lib/chat-runtime-display";
import * as React from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/lib/i18n/provider";
import type { chatInspectorZhCN } from "@/lib/i18n/namespaces/chat-inspector";
import type { ChatHostPanel } from "./chat-host-panel";
import { Bot, NotebookPen, ListChecks, FolderOpen, Mic, Package, Settings2, Users, Brain, PanelRightClose, PanelRightOpen, ChevronLeft, ChevronRight, History, Link2, type LucideIcon } from "lucide-react";
import { PanelResizeHandle } from "@/components/shell/panel-resize-handle";
import {
  CHAT_OVERVIEW_WIDTH, PANEL_WIDTH_DEFAULT, chatOverviewRange, clampPanelWidth,
  panelWidthStorageKey, readPanelWidth, writePanelWidth,
} from "@/lib/chat-workbench/panel-width";
import { stripCanvasFenceIdentity } from "@/lib/canvas/canvas-fence-identity";
import { formatBytes } from "@/lib/chat-attachment-format";
import { cn } from "@/lib/utils";
import { ChatArtifactsPanel } from "@/components/chat/chat-artifacts-panel";
import { ChatMaterialsPanel } from "@/components/chat/chat-materials-panel";
import { RosterPanel, type RosterPanelProps } from "@/components/chat/chat-roster-panel";
import {
  ChatMaterialsDropOverlay, useFileDropSurface, type ChatMaterialsUploadPort,
} from "@/components/chat/chat-composer-attachments";
import {
  OverviewFileRow,
  RightPanelDirectUploadButton,
  RightPanelMaterialCard,
  useRightPanelDirectMaterials,
} from "@/components/chat/right-panel-direct-materials";
import type { PlanTodo } from "@/components/chat/agent-plan-panel";
import { ThreadKnowledgeTab, useThreadKnowledge } from "@/components/chat/knowledge/thread-knowledge-tab";
import { onOpenClaimSources, onOpenKnowledgePanel, requestOpenClaimSources } from "@/lib/knowledge-graph-events";
import { readChatMemoryRequest } from "@/lib/chat-memory-link";
import { highlightChatMessage, useFocusMessageFromUrl } from "@/lib/chat-message-focus";
import {
  INSPECTOR_TABS,
  nextInspectorTab,
  type InspectorSignals,
  type InspectorTab,
} from "@/lib/chat-task-inspector-tabs";
import type { ChatAttachment, ListThreadArtifactsOut, ListThreadAttachmentsOut } from "@/lib/live-chat";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AgentArtifactVersionsView } from "@/components/chat/workbench/agent-artifact-versions-panel";
import { useAgentArtifactVersions } from "@/lib/chat-workbench/use-agent-artifact-versions";
import { ChatArtifactView, type LoadedArtifact } from "@/components/chat/chat-artifact-view";
import { ChatAttachmentView } from "@/components/chat/chat-attachment-view";
import { ChatAttachmentPreviewModal } from "@/components/chat/chat-attachment-preview-modal";
import { artifactFileName } from "@/lib/chat-workbench/artifact-download";
import {
  // `activeTab` 这个名字在本文件里已经是「右栏四个页签里选中的那一个」（InspectorTab）。
  // 同名会静默遮蔽——tsc 正是在这里报的 TS2349，重命名而不是让两个概念共用一个词。
  EMPTY_ARTIFACT_TABS, activateTab, activeTab as activeArtifactTab, closeTab, openTab,
  type ArtifactItem, type ArtifactTab, type ArtifactTabState,
} from "@/lib/chat-workbench/artifact-tabs";
import { onOpenFileInRightPanel, onOpenInRightPanel } from "@/lib/chat-workbench/panel-document";
import { OverviewHint, OverviewMenu } from "./chat-overview-actions";
import { Input } from "@/components/ui/input";
import { ArrowLeft, Check, Copy, CornerUpLeft, Download, FoldHorizontal, Maximize, Search, UnfoldHorizontal, X } from "lucide-react";
import { scrollToAnchor } from "@/lib/chat-workbench/scroll-to-anchor";

const mobileQuery = "(max-width: 767px)";
const overviewOverlayQuery = "(max-width: 1030px)";
const OVERVIEW_WIDTH = 380;
const PREVIEW_WIDTH = 540;
/** 持久化用的面板 id。每条侧栏一把 key，右栏与将来的左栏不共用一个宽度。 */
const INSPECTOR_PANEL_ID = "chat-inspector";
function useCompactInspector(query: string): boolean {
  const subscribe = React.useCallback((notify: () => void) => {
    const media = window.matchMedia?.(query);
    media?.addEventListener("change", notify);
    return () => media?.removeEventListener("change", notify);
  }, [query]);
  return React.useSyncExternalStore(subscribe, () => window.matchMedia?.(query).matches ?? false, () => false);
}

/** Recalculate when the session list changes size, even if the viewport stays put. */
function useOverviewRange(ref: React.RefObject<HTMLElement>, enabled: boolean) {
  const [available, setAvailable] = React.useState<number>();
  React.useLayoutEffect(() => {
    if (!enabled) return;
    const panel = ref.current;
    const center = panel?.parentElement?.querySelector<HTMLElement>(":scope > [data-chat-center]");
    if (!center || !panel) return;
    const measure = () => {
      const width = center.getBoundingClientRect().width + panel.getBoundingClientRect().width;
      if (width > 0) setAvailable(width);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(center);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [enabled, ref]);
  return chatOverviewRange(available);
}

/**
 * issue #2068（TW-P0-4）—— 右栏动态 Inspector。
 *
 * ## 它替换掉了什么
 *
 * `copilotkit-v2-shell.tsx` 此前的右栏是**固定两段竖直堆叠**（产物在上、材料在下），
 * 没有页签、没有「进度」、没有「运行详情」、不会按阶段切换、空态也常驻占 w-72。
 * 人类 2026-08-26 审计原话：「不许常驻占六分之一屏」。
 *
 * ## 折叠态不是"藏起来"，是**换一种形态**
 *
 * 折叠时渲染的是一条 w-10 的竖向图标页签栏——四个页签**仍然可见、仍然是 role=tab**，
 * 点任意一个就展开。整条栏 40px，远低于 1280 视口的 1/12（106px）。
 * 做成"完全消失 + 一个孤零零的展开按钮"会把"现在没内容"变成"这里什么都没有"，
 * 用户不知道右栏存在过——那是把占屏问题换成了发现性问题。
 *
 * ## 「进度」页签里放什么（issue #2068 第一件：把计划状态接进活体面板）
 *
 * `write_todos` 的结构化计划早就在 wire 上（`copilotkit-agui.controller.ts` 的
 * `STATE_SNAPSHOT`），消费 hook（`lib/agui-plan-todos.ts`）与渲染组件
 * （`agent-plan-panel.tsx`）也都在 main 上——此前只接在预览面板
 * （`copilotkit-preview-panel.tsx`），活体面板从没接过。这里是它的活体落点。
 *
 * ⚠ **issue #2260 更正：计划快照的权威数据源改成账本，不是 AG-UI SSE 快照。**
 * `planTodos`（父组件订阅 `useAguiPlanTodos` 的 `STATE_SNAPSHOT`）只在**实时
 * AG-UI 桥**这一条通路上更新——`confirmPlan`/`resumePlanRun`/`retryPlanStep`
 * 触发的续跑（issue #2250）走的是 queued/tick 通路，对浏览器不可见
 * （`accept-message-plan-run-creator.ts` 头注），永远不会推一次新的
 * `STATE_SNAPSHOT`。于是「确认并执行」之后，本页签曾经停在确认前的旧计划
 * 快照上，而顶部阶段指示器（`copilotkit-v2-plan-control.tsx`，读同一张账本）
 * 正确跟着 run 推进到 `完成`——两处矛盾。账本（`getPlanLedger`）在两条通路上
 * 都会被写入（`ingestEnginePlanSnapshot` 的两个调用点），因此改为本组件也
 * `usePlanLedgerPolling(threadId)` 读同一张账本；账本有步骤时优先于
 * `planTodos`（后者只作为账本还没取到第一帧时的短暂占位，不再是稳态来源）。
 *
 * ⚠ **只做「读」这半边。** 计划的可编辑（调顺序 / 删步骤 / 加约束，验收卡 TW-P0-3③）
 * 当前**没有任何写入通路**：`mutateThread.in.op` 是封闭枚举 `["create","rename","delete"]`
 * （`packages/contracts/src/chat.ts`，已签契约），无路由、无表、无读模型。做一个纯前端
 * 的"删了就没了、下一帧快照一到又回来"的按钮，正是本仓验收卡反伪造条款判 0 的那种
 * 假按钮。因此 `chat-task-workbench-plan-step-{reorder,delete}` /
 * `-plan-add-constraint` 三个锚点**故意不实现**，TW-P0-3③ 继续红着——那是如实的
 * 差距信号，不是遗漏。
 */

export interface ChatTaskInspectorProps {
  readonly hostPanel?: ChatHostPanel;
  readonly sessionOverview?: boolean;
  readonly dockedOverview?: boolean;
  /** Narrow /chat layouts switch between the conversation and an independent overview page. */
  readonly overviewPage?: boolean;
  readonly closeRequest?: number;
  readonly overviewTriggerTarget?: HTMLElement | null;
  /** 实际占用内容区的宽度。收起及窄屏独立页均为 0。 */
  readonly onDockedWidthChange?: (width: number) => void;
  readonly citedMessages?: readonly {
    id: string;
    citations: readonly { citationId: string; sourceFullName: string }[];
  }[] | undefined;
  readonly hasSelection: boolean;
  readonly threadId: string | null;
  readonly projectId?: string | null;
  readonly canEditArtifacts?: boolean;
  readonly onRunStarted?: (runId: string) => void;
  readonly artifacts: ListThreadArtifactsOut | null;
  readonly materials: ListThreadAttachmentsOut | null;
  readonly loading: boolean;
  readonly artifactsError: string | null;
  readonly materialsError: string | null;
  readonly onRetry: () => void;
  /** issue #2099 —— 产物条目点击回调；不传时「产物」页签的条目诚实退回不可点
   *  （见 `ChatArtifactsPanel` 自己的 `onOpen` 可选约定），不是这里另造一条规则。 */
  readonly onOpenArtifact?: (item: ListThreadArtifactsOut["items"][number]) => void;
  /** 取产物源用的会话令牌。不传时 `ChatArtifactView` 退回同源 cookie 那条路径。 */
  readonly bearer?: string;
  /** 已上传但还没随消息发出的材料条数（composer 附件区），与已落库材料一起算「材料」。 */
  readonly pendingMaterialsCount: number;
  /** 正在上传、还没成功的材料条数——人类实测：从这个页签点「+」上传时，进度只出现在
   *  composer 里，「材料」这边在传完之前毫无反馈。默认 0（未接线时行为不变）。 */
  readonly uploadingMaterialsCount?: number;
  /**
   * issue #3347 —— 「材料」页签的上传入口（点击 + 拖拽）。
   *
   * 这是 composer 那**同一个** `useChatAttachments` 控制器的最小能力面，由
   * `CopilotKitV2Panel` 经外壳桥上来（见 `copilotkit-v2-shell.tsx` 的
   * `attachUploadPort`）。`null` = 当前没有可用的上传通道（未登录 / 还没线程），
   * 此时不渲染入口——渲染一个点了必炸的按钮比不渲染更坏（既有纪律，见
   * `ChatMaterialsPanel` 头注）。
   *
   * ⚠ 不在这里新建第二个控制器：那会造出第二条 pending 队列，它的 `attachmentIds`
   * 永远不会被 composer 的发送路径读到 ⇒ 「上传成功但消息发出去时文件没跟着走」
   * ——正是 #3346 那条 P0 的形状。
   */
  readonly attachUploadPort?: ChatMaterialsUploadPort | null;
  /** issue #3347 —— 只读 / 归档时的禁用理由；非 `null` 时上传入口禁用并写出理由。 */
  readonly uploadDisabledReason?: string | null;
  /** `STATE_SNAPSHOT` 解析出的计划快照；null = 本轮还没有计划。 */
  readonly planTodos: readonly PlanTodo[] | null;
  readonly isRunning: boolean;
  /** 当前阶段文案（`copilotkit-v2-run-progress.ts`），无可翻译事件时为 null。 */
  readonly runPhaseLabel: string | null;
  readonly runPhaseLabelOwned?: boolean;
  readonly recoveryDiagnostic?: string | null;
  /** `RUN_STARTED` 时刻（epoch ms）；秒数在本组件内派生——见 panel 侧同名 prop 的注释：
   *  每秒变一次的值不上抛，重渲染只落在这棵子树上。 */
  readonly runStartedAt: number | null;
  /**
   * 2026-08-29 Claude Design 重设计稿——CK-P7 本会话编制从左栏搬进这里的「编制」
   * 页签（人类明确要求左栏拿掉「本线程的 AI 团队」卡片；同一份能力换个入口，
   * 不是撤掉。见 `copilotkit-v2-shell.tsx` 对应改动的头注）。整个 prop 可选：
   * `chat-read-screen.tsx`/`personal-chat-screen.tsx` 两条旧轨道各自仍在别处画
   * 自己的编制面板，不传这个 prop 时「编制」页签完全不渲染、不占页签栏一个位置
   * ——不是"渲染了一个空白页签"。
   */
  readonly roster?: RosterPanelProps;
  /**
   * phase-18 F09 —— 「记忆」页签（会话知识面板，`getThreadKnowledge`）。只有真实 `/chat` 壳传 `true`；
   * 旧轨道两屏不传，页签不渲染、也不发请求。
   */
  readonly showKnowledge?: boolean;
}

const TAB_META: Record<InspectorTab, { labelKey: keyof typeof chatInspectorZhCN; Icon: typeof ListChecks }> = {
  recording: { labelKey: "chatInspector.recording", Icon: Mic },
  materials: { labelKey: "chatInspector.materials", Icon: FolderOpen },
  artifacts: { labelKey: "chatInspector.artifacts", Icon: Package },
  roster: { labelKey: "chatInspector.roster", Icon: Users },
  memory: { labelKey: "chatInspector.memory", Icon: Brain },
  "run-details": { labelKey: "chatInspector.run-details", Icon: Settings2 },
};

function OverviewRow({ label, detail, Icon, onClick }: {
  label: string;
  detail?: string | undefined;
  Icon?: LucideIcon;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={detail ? `${label} ${detail}` : label}
      className="flex min-h-11 w-full items-center gap-2.5 rounded-control px-0.5 py-2 text-left text-14 transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {Icon && <Icon aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {detail && <span className="max-w-[50%] truncate text-13 text-muted-foreground">{detail}</span>}
      <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

export function ChatTaskInspector(props: ChatTaskInspectorProps): JSX.Element {
  const { t } = useI18n();
  const {
    hasSelection, threadId, artifacts, materials, loading, hostPanel, onDockedWidthChange,
    artifactsError, materialsError, onRetry, onOpenArtifact, pendingMaterialsCount,
    uploadingMaterialsCount = 0,
    planTodos, isRunning, runPhaseLabel, runPhaseLabelOwned, runStartedAt, roster,
    attachUploadPort = null, uploadDisabledReason = null, showKnowledge = false,
  } = props;

  const useOverview = props.sessionOverview === true && !hostPanel;
  const docked = useOverview && props.dockedOverview === true;
  const compact = useCompactInspector(useOverview ? overviewOverlayQuery : mobileQuery);
  const mobile = docked ? props.overviewPage === true : compact;

  /** ⚠ 计时器只在真的有一轮在跑时才起（同 `copilotkit-v2-run-progress.ts` 的纪律）：
   *  常驻 `setInterval` 会让完全空闲的页面每秒重渲染一次右栏。 */
  const [nowTick, setNowTick] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (useOverview || runStartedAt === null) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      setNowTick(Date.now());
    }, 1_000);
    return () => window.clearInterval(id);
  }, [runStartedAt, useOverview]);
  const runElapsedSeconds = runStartedAt === null
    ? null
    : Math.floor(Math.max(0, nowTick - runStartedAt) / 1_000);

  const materialsCount = (materials?.items.length ?? 0) + pendingMaterialsCount;
  const artifactsCount = artifacts?.items.length ?? 0;
  const signals: InspectorSignals = React.useMemo(
    () => ({ materialsCount, artifactsCount, isRunning }),
    [materialsCount, artifactsCount, isRunning],
  );

  // 2026-09-30 人类：「三个地方有计划……保留一个地方就可以了」→ 计划只在消息流里显示；
  // 「进度」页签撤掉（它显示的阶段与已用时长在「运行详情」里本来就有）。
  const [activeTab, setActiveTab] = React.useState<InspectorTab>("materials");
  /**
   * 2026-09-23 人类交办「对标 Claude Code / Codex，应该在右边可以打开结果」——
   * 右栏里被打开的那一个产物。非 null = 产物页签进入**详情态**（列表 ↔ 详情，
   * 带返回），此前唯一的打开方式是模态对话框，模态挡住对话就没法边看边追问。
   *
   * ⚠ 按 threadId 清空：换线程后旧线程的产物 id 在新线程上取不到源，会渲染成
   * 一条 NOT_VISIBLE，看起来像「这个产物坏了」而不是「你换线程了」。
   */
  const [artifactTabs, setArtifactTabs] = React.useState<ArtifactTabState>(EMPTY_ARTIFACT_TABS);
  React.useEffect(() => { setArtifactTabs(EMPTY_ARTIFACT_TABS); setArtifactListMode(true); }, [threadId]);
  /**
   * 「回到列表」与「开着哪几份」是**两件事**，不能用一个状态表示。
   *
   * 第一版让「返回」直接把开着的几份全清掉——于是「看完 A，回列表点开 B」之后
   * A 就没了，页签条永远只有一份，这个功能等于不存在（两条测试当场红）。
   * 返回只是把列表铺回来，开着的那几份仍然开着，随时能切回去。
   */
  const [artifactListMode, setArtifactListMode] = React.useState(true);
  const [generatedPreview, setGeneratedPreview] = React.useState(false);
  const [enlargedFile, setEnlargedFile] = React.useState<{ threadId: string; attachment: ChatAttachment } | null>(null);
  React.useEffect(() => { setEnlargedFile(null); }, [threadId]);
  /*
   * ⚠ 这里**故意没有**「关掉最后一份 ⇒ 回到列表」那条 effect。
   *
   * 我先写了它，然后发现它守的状态从界面上到不了：页签条只在开着 ≥2 份时才画，
   * 只剩一份时没有关闭按钮，所以「把份数关到 0」在 UI 上不存在（写它的那条测试
   * 当场红在「找不到关闭按钮」上）。份数为 0 只在换线程时出现，而换线程那条
   * effect 已经把列表态一起设回去了。
   *
   * 留着它就是一段永远不执行的分支加一条永远绿的测试——[[red-does-not-mean-it-ran]]
   * 的同一形状。要么让它可达，要么不写；这里选不写。
   */
  const openInPanel = artifactListMode ? null : activeArtifactTab(artifactTabs);
  const openInPanelTab = React.useCallback((tab: ArtifactTab) => {
    setArtifactTabs((prev) => openTab(prev, tab));
    setArtifactListMode(false);
  }, []);
  const openArtifactInPanel = React.useCallback((item: ArtifactItem) => {
    openInPanelTab({ kind: "artifact", id: item.artifactId, title: item.title, item });
  }, [openInPanelTab]);

  /**
   * 人类实测反馈（2026-08-30）—— 右栏展开后（有任务在跑/有产物材料），点头部
   * 「收起」按钮没有反应，要等任务结束、信号清空才会真的收起，看起来像"延迟"。
   *
   * 根因：这里原先只有一个 `manuallyExpanded` 布尔值，「收起」按钮只是把它
   * 设回 `false`——但折叠态是 `!manuallyExpanded && isInspectorCollapsed(...)`，
   * 只要 `isInspectorCollapsed` 因为还有信号（isRunning/有计划/有产物材料）
   * 判 `false`，收起按钮怎么点结果都是"仍然展开"，这不是延迟，是这颗按钮在
   * 有内容时**从不生效**，只在信号自然清空的那一刻顺带"看起来生效了"。
   *
   * 改法：把"用户手动展开过"这一个方向的标记，换成一个三态的显式覆盖——
   * `"expanded"` / `"collapsed"` / `null`（未覆盖）。「收起」显式写入
   * `"collapsed"`，不再指望自动判据"恰好也判折叠"。
   *
   * ⚠ issue #2695（2026-09-04 人类原话「应改为仅手动点击才展开」，覆盖上面
   * 2026-08-30 那版"新内容到达就清掉收起覆盖"的对称设计）—— 那版设计的本意
   * 是好的（不让用户错过新动态），但实测效果是：只要有新素材/产物/运行信号
   * 到达，无论用户是否点过「收起」，面板都会自己弹开，用户体验成了"关不掉的
   * 面板"。人类的结论很直接：**折叠只能靠自动判据探测"有没有内容"，展开只能
   * 靠用户手点**——不再有"新内容到达 = 视同用户想展开"这一条自动路径。
   * 所以这里不再监听信号跃迁去清 `"collapsed"` 覆盖；`nextInspectorTab` 仍然
   * 正常跑，只是切**未必可见的** `activeTab`，供用户之后手动展开时落在最新
   * 页签上，本身不触发展开。
   */
  const [override, setOverride] = React.useState<"expanded" | "collapsed" | null>(null);

  const [overview, setOverview] = React.useState(true);
  const [searching, setSearching] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [folded, setFolded] = React.useState<{ artifacts?: boolean; sources?: boolean }>({});
  const searchButton = React.useRef<HTMLButtonElement>(null);
  const searchInput = React.useRef<HTMLInputElement>(null);
  const overviewList = React.useRef<HTMLDivElement>(null);
  const scrollPosition = React.useRef(0);
  const directList = React.useRef<HTMLDivElement>(null);
  const revealUpload = React.useRef(false);
  React.useLayoutEffect(() => {
    setOverview(true);
    setSearching(false);
    setQuery("");
    setFolded({});
    scrollPosition.current = 0;
    revealUpload.current = false;
    if (overviewList.current) overviewList.current.scrollTop = 0;
  }, [threadId]);

  const prevSignalsRef = React.useRef<InspectorSignals | null>(null);
  React.useEffect(() => {
    if (useOverview) return;
    const prev = prevSignalsRef.current;
    prevSignalsRef.current = signals;
    setActiveTab((current) => nextInspectorTab(prev, signals, current));
  }, [signals, useOverview]);

  /**
   * issue #2695 —— 折叠态只有"用户手点展开/收起"（`override`）与"默认折叠"
   * 两条路径，不再有 `isInspectorCollapsed` 驱动的自动展开默认路径：`override`
   * 为 `null`（用户从没手动操作过）时一律折叠,即便此刻已经有素材/产物/在跑的
   * run——那也只是把「进度/产物/材料」标出来等用户自己点开看,不是替用户点开。
   * `isInspectorCollapsed` 本体仍在 `chat-task-inspector-tabs.ts` 里保留、被
   * 单测钉住,是给未来"折叠时页签角标要不要标红点"一类需求留的信号,不在这里
   * 驱动展开态。
   */
  const hostPanelRef = React.useRef(hostPanel); hostPanelRef.current = hostPanel;
  const dismissHostForNative = React.useCallback(() => { if (hostPanelRef.current?.open) hostPanelRef.current.onOpenChange(false); }, []);
  const hostTrigger = React.useRef<HTMLButtonElement>(null);
  const hostMobileTrigger = React.useRef<HTMLButtonElement>(null);
  const inspectorRef = React.useRef<HTMLElement>(null);
  const hostPanelId = React.useId();
  const hostOpen = hostPanel?.open === true;
  const hostInArtifacts = hostPanel?.placement === "artifacts";
  const collapsed = !hostOpen && override !== "expanded";
  const generated = useAgentArtifactVersions({
    threadId,
    projectId: props.projectId,
    sessionToken: props.bearer,
    canEdit: props.canEditArtifacts,
    onRunStarted: props.onRunStarted,
    refreshKey: `${isRunning}:${artifactsCount}`,
    enabled: !collapsed && !hostOpen && !hostPanel?.hostArtifactsOnly
      && ((useOverview && overview) || activeTab === "artifacts"),
  });
  const hostMobileOpen = mobile && Boolean(hostPanel) && !collapsed;
  React.useEffect(() => {
    if (!hostMobileOpen) return;
    const trigger = hostMobileTrigger.current;
    inspectorRef.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    return () => { if (trigger?.isConnected) trigger.focus({ preventScroll: true }); };
  }, [hostMobileOpen, hostPanel?.scope]);
  const closeInspector = () => {
    setOverride("collapsed");
    if (hostOpen) hostPanel?.onOpenChange(false);
    if (hostPanel) (mobile ? hostMobileTrigger : hostTrigger).current?.focus();
  };
  // A returning workspace cannot revive another stage's native tab or expansion.
  const hostScope = hostPanel?.scope;
  React.useEffect(() => { if (hostScope) { setOverride("collapsed"); setActiveTab("materials"); } }, [hostScope]);
  /*
   * R11 —— 执行过程里的工具结果也能被送进右栏（人类原话里的「浏览网页」）。
   * 走 window 事件而不是 Context，理由同 `lib/shell-panel-events.ts` 文件头注：
   * 执行过程画在消息流里、右栏是另一棵子树，两边在多份单测里各自被 mock。
   * 收到就**切到「产物」页签并展开右栏**——否则事件生效了用户也看不见，
   * 那等于没生效（这一晚已经因为「做了但看不见」返工过一次）。
   */
  React.useEffect(() => onOpenInRightPanel((doc) => {
    dismissHostForNative();
    openInPanelTab({ kind: "result", ...doc });
    setActiveTab("artifacts");
    setOverview(false);
    setOverride("expanded");
  }), [openInPanelTab, dismissHostForNative]);

  /* E4 —— 文件（上传的材料 / 生成的产出物）走同一条页签，不另起一排。 */
  React.useEffect(() => onOpenFileInRightPanel((doc) => {
    dismissHostForNative();
    openInPanelTab({ kind: "file", ...doc });
    setActiveTab("artifacts");
    setOverview(false);
    setOverride("expanded");
  }), [openInPanelTab, dismissHostForNative]);



  const recordingContent = hostPanel?.recordingContent;
  const recordingVisible = Boolean(recordingContent) && !collapsed && !hostOpen && activeTab === "recording";
  const recordingPanelId = `${hostPanelId}-recording`;

  // roster / memory 是可选能力：调用方没传（旧轨道两屏）就不占页签栏一个位置。
  const visibleTabs = INSPECTOR_TABS.filter(
    (tab) => (tab !== "roster" || roster !== undefined) && (tab !== "memory" || showKnowledge) && (tab !== "recording" || recordingContent !== undefined),
  );
  React.useEffect(() => {
    if ((activeTab === "roster" && roster === undefined) || (activeTab === "memory" && !showKnowledge) || (activeTab === "recording" && !recordingContent)) {
      setActiveTab("materials");
    }
  }, [activeTab, roster, showKnowledge, recordingContent]);

  /*
   * phase-18 F09 —— 「记忆」页签的数据（`getThreadKnowledge`）。选中线程后在 effect 里取一次
   * （不阻塞首帧），角标显示 `claims.length`；每次点开页签再刷新一次，看到的是最新整理结果。
   */
  // issue #4350：「整理中」轮询只在「记忆」页签真的摆在前台时跑（页签切走 / 右栏收起 ⇒ 暂停；点回来 selectTab 会先重读一次）。
  const knowledge = useThreadKnowledge(showKnowledge ? threadId : null, { active: activeTab === "memory" && !collapsed });
  // F15：记忆来源抽屉「跳到原消息」打开别的对话时带 `?focusMessage=`：消息加载出来后高亮它。
  useFocusMessageFromUrl(showKnowledge ? threadId : null);
  const knowledgeCount = knowledge.status === "ready" && knowledge.data !== null ? knowledge.data.claims.length : null;
  const reloadKnowledge = knowledge.reload;

  const selectTab = React.useCallback((tab: InspectorTab) => {
    dismissHostForNative();
    setActiveTab(tab);
    setOverview(false);
    setOverride("expanded");
    if (tab === "memory") reloadKnowledge();
  }, [reloadKnowledge, dismissHostForNative]);

  // 回答下「已记下 N 条 · 查看」→ 切到「记忆」页签并展开右栏（见 `lib/knowledge-graph-events.ts`）。
  React.useEffect(() => {
    if (!showKnowledge) return undefined;
    return onOpenKnowledgePanel(() => selectTab("memory"));
  }, [showKnowledge, selectTab]);
  // F13：回答下点引用 chip → 同样切到「记忆」页签；抽屉由面板自己取走待打开的那条来打开。
  React.useEffect(() => {
    if (!showKnowledge) return undefined;
    return onOpenClaimSources(() => selectTab("memory"));
  }, [showKnowledge, selectTab]);
  // 大脑页的「去对话里看」（`lib/chat-memory-link.ts`）：带 `?memory=` 打开对话 ⇒ 切到「记忆」页签，
  // 带着某一条的 id 时再打开它的来源抽屉。每个对话只接一次，之后切页签不会被链接拽回来。
  const memoryLinkHandled = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!showKnowledge || threadId === null || memoryLinkHandled.current === threadId) return;
    memoryLinkHandled.current = threadId;
    const request = readChatMemoryRequest(window.location.search);
    if (request === null) return;
    if (request.claimId !== null) requestOpenClaimSources(request.claimId);
    else selectTab("memory");
  }, [showKnowledge, threadId, selectTab]);

  /**
   * issue #3347 —— 整条右栏都是落区，不只是「材料」页签的那块内容区。
   *
   * 理由有两条，都不是审美：
   *  ① 用户拖到右栏时未必正停在「材料」页签上（默认页签是「进度」）。只在材料页签
   *     内容区接 drop，等于"看着像能拖、松手没反应"。落在任意页签都收下，并自动切
   *     到「材料」页签把结果亮出来。
   *  ② 不接的话浏览器**默认会打开那个文件**，把用户从这条对话里导航走。见
   *     `useFileDropSurface` 的 onDrop 注释。
   *
   * `enabled` 为假（没有上传通道 / 只读 / 归档）时，handlers 仍然挂着但全部早退——
   * 于是 drop 的 `preventDefault` 也不发生……那会退回浏览器打开文件。所以只读态**也**
   * 要接住：`onFiles` 走"说明为什么不能上传"的分支，不是静默丢弃。
   */
  const canUpload = uploadDisabledReason === null;
  const rightPanelMaterials = useRightPanelDirectMaterials(threadId, props.bearer);
  // Use real attachment metadata from either thread materials or direct right-panel uploads.
  const openFile: ChatAttachment | undefined = React.useMemo(() => {
    if (openInPanel?.kind !== "file" || openInPanel.threadId !== threadId) return undefined;
    const fromThread = materials?.items.find((item) => item.id === openInPanel.attachmentId);
    if (fromThread) return fromThread;
    const fromDirect = rightPanelMaterials.items.find((item) => item.id === openInPanel.attachmentId);
    if (!fromDirect) return undefined;
    const normalizedStatus: ChatAttachment["extractionStatus"] =
      fromDirect.extractionStatus === "processing"
        ? "pending"
        : fromDirect.extractionStatus;
    const normalizedError: ChatAttachment["extractionError"] =
      fromDirect.extractionError === "credit_required" ||
      fromDirect.extractionError === "credit_accounting_unavailable" ||
      fromDirect.extractionError === "extraction_failed"
        ? fromDirect.extractionError
        : fromDirect.extractionError
          ? "extraction_failed"
          : undefined;
    return {
      id: fromDirect.id,
      filename: fromDirect.filename,
      mime: fromDirect.mime,
      bytes: fromDirect.bytes,
      createdAt: fromDirect.createdAt,
      extractionStatus: normalizedStatus,
      extractionError: normalizedError,
    };
  }, [openInPanel, threadId, materials?.items, rightPanelMaterials.items]);
  const [uploadNotice, setUploadNotice] = React.useState<{ readonly text: string } | { readonly key: "chatInspector.drop.nonFile" | "chatInspector.drop.unavailable" } | null>(null);
  const showMaterials = React.useCallback((notice: { readonly text: string } | { readonly key: "chatInspector.drop.nonFile" | "chatInspector.drop.unavailable" } | null) => {
    setUploadNotice(notice);
    selectTab("materials"); // 复用既有的"切页签并展开"，不在这里重写一遍
  }, [selectTab]);
  // 换线程 = 换一段对话，上一段的落区说明不该跟过来（同 `useChatAttachments` 切线程清空）。
  React.useEffect(() => { setUploadNotice(null); }, [threadId]);
  const uploadToOverview = (files: FileList | null) => {
    if (!files?.length || !canUpload) return;
    revealUpload.current = true;
    setFolded((previous) => ({ ...previous, sources: false }));
    setQuery("");
    void rightPanelMaterials.uploadFiles(files);
  };
  const { dragActive, dragHandlers } = useFileDropSurface({
    enabled: true,
    onFiles: (files) => {
      if (!canUpload) { showMaterials(uploadDisabledReason !== null ? { text: uploadDisabledReason } : { key: "chatInspector.drop.unavailable" }); return; }
      // 传统材料页签与输入框共用附件队列。概览的“来源”直接上传，不生成待发送附件。
      if (!useOverview && attachUploadPort) {
        showMaterials(null);
        attachUploadPort.pickFiles(files);
        return;
      }
      if (useOverview) {
        setUploadNotice(null);
        setOverview(true);
        setOverride("expanded");
        uploadToOverview(files);
        return;
      }
      showMaterials(null);
      void rightPanelMaterials.uploadFiles(files);
    },
    onNonFile: () => showMaterials({ key: "chatInspector.drop.nonFile" }),
  });
  /** 拖拽高亮只在真的能接的时候亮——只读态亮一个"松开即上传"是骗人。 */
  const dropActive = dragActive && canUpload;

  /*
   * 2026-09-23 人类要求：「可以拖拽边界」。此前整个壳里一处拖拽都没有——右栏只有
   * `w-72`（288px）/ `w-10` 两档写死。现在展开态的宽度由状态给，并持久化到 localStorage：
   * 用户调过的宽度是他的工作习惯，不是服务端事实，同 `shell.leftCollapsed` 的既有先例。
   *
   * ⚠ 初值**不在 useState 里读 localStorage**：SSR 没有 storage，首帧两端必须一致，
   *   否则 hydration 警告（同 `app-shell.tsx` 折叠态的做法，把读取放进 effect）。
   *   折叠态与移动态照旧用类名，宽度只作用于「桌面 + 展开」这一档。
   */
  // The docked overview and its previews keep one preferred width. Embedded hosts
  // still store separate preview widths and apply their own viewport limits.
  const preview = useOverview && !overview && activeTab === "artifacts";
  const widthKey = docked ? CHAT_OVERVIEW_WIDTH.id : hostPanel?.layout === "workshop" ? "workshop-artifacts"
    : preview ? "chat-inspector-preview" : INSPECTOR_PANEL_ID;
  const [width, setWidth] = React.useState<number | null>(null);
  const [viewport, setViewport] = React.useState<number>();
  React.useEffect(() => {
    if (docked) {
      try { setWidth(readPanelWidth(widthKey, window.localStorage)); }
      catch { setWidth(null); }
      return;
    }
    const restore = () => {
      setViewport(window.innerWidth);
      try {
        const storage = window.localStorage;
        const stored = storage.getItem(panelWidthStorageKey(widthKey));
        setWidth(useOverview && stored === null ? null : readPanelWidth(widthKey, storage, window.innerWidth));
      } catch {
        setWidth(useOverview ? null : readPanelWidth(widthKey, null, window.innerWidth));
      }
    };
    restore();
    window.addEventListener("resize", restore);
    return () => window.removeEventListener("resize", restore);
  }, [widthKey, useOverview, docked]);
  const applyWidth = React.useCallback((next: number) => {
    // Persist the preference, never a temporary limit caused by a narrower window.
    const adjusted = clampPanelWidth(next, window.innerWidth, docked ? CHAT_OVERVIEW_WIDTH : undefined);
    setWidth(adjusted);
    try { writePanelWidth(widthKey, adjusted, window.localStorage); } catch { /* 无本地存储时仍能调宽 */ }
  }, [widthKey, docked]);
  const sizable = !mobile && !collapsed;
  const overviewRange = useOverviewRange(inspectorRef, docked && sizable);
  const overviewId = React.useId();
  const floating = useOverview && sizable && !docked;
  const previewWidth = viewport ? Math.min(PREVIEW_WIDTH, Math.round(viewport * 0.43)) : PREVIEW_WIDTH;
  const [readingWidth, setReadingWidth] = React.useState(false);
  // Dragging over a temporary reading width must never persist that temporary value on cancel.
  const [dragWidth, setDragWidth] = React.useState<number | null>(null);
  React.useLayoutEffect(() => {
    if (!docked || !sizable) setDragWidth(null);
  }, [docked, sizable]);
  const preferredWidth = readingWidth ? overviewRange.max : width ?? overviewRange.reset;
  const effectiveWidth = docked
    ? clampPanelWidth(dragWidth ?? preferredWidth, undefined, overviewRange)
    : width ?? (preview ? previewWidth : useOverview ? OVERVIEW_WIDTH : PANEL_WIDTH_DEFAULT);
  const isWidePanel = docked
    ? effectiveWidth >= overviewRange.max
    : effectiveWidth >= Math.min(480, previewWidth);
  // A temporary reading width must not overwrite the user's own divider setting.
  const [resetFrom, setResetFrom] = React.useState<{ width: number; reading: boolean } | null>(null);
  React.useEffect(() => { if (!docked || !sizable) setResetFrom(null); }, [docked, sizable]);
  const resetWidth = (next: number) => {
    if (effectiveWidth === next) return;
    setResetFrom({ width: width ?? overviewRange.reset, reading: readingWidth });
    setReadingWidth(false);
    applyWidth(next);
  };
  const toggleWide = () => {
    setResetFrom(null);
    if (!docked) return applyWidth(isWidePanel ? OVERVIEW_WIDTH : previewWidth);
    if (isWidePanel && !readingWidth) return applyWidth(overviewRange.reset);
    setReadingWidth(!readingWidth);
  };
  const dockedWidth = docked && sizable ? effectiveWidth : 0;
  React.useEffect(() => { onDockedWidthChange?.(dockedWidth); }, [dockedWidth, onDockedWidthChange]);
  React.useEffect(() => () => { onDockedWidthChange?.(0); }, [onDockedWidthChange]);

  const showOverview = useOverview && overview && !collapsed;
  React.useLayoutEffect(() => {
    if (showOverview && overviewList.current) overviewList.current.scrollTop = scrollPosition.current;
  }, [showOverview]);
  React.useLayoutEffect(() => {
    if (!showOverview || !revealUpload.current || !directList.current?.firstElementChild) return;
    revealUpload.current = false;
    directList.current.firstElementChild.scrollIntoView?.({ block: "nearest" });
  }, [showOverview, rightPanelMaterials.items]);

  function updateQuery(value: string) {
    setQuery(value);
    if (overviewList.current) overviewList.current.scrollTop = 0;
  }
  function toggleSearch() {
    updateQuery("");
    setSearching(!searching);
    if (searching) searchButton.current?.focus();
    else requestAnimationFrame(() => searchInput.current?.focus());
  }
  const headerTrigger = docked ? props.overviewTriggerTarget : null;
  const toggleRef = React.useRef<HTMLButtonElement>(null);
  const backRef = React.useRef<HTMLButtonElement>(null);
  const restoreToggleFocus = React.useRef(false);
  const lastCloseRequest = React.useRef(props.closeRequest);
  React.useLayoutEffect(() => {
    if (lastCloseRequest.current === props.closeRequest) return;
    lastCloseRequest.current = props.closeRequest;
    if (!docked) return;
    restoreToggleFocus.current = false;
    setOverride("collapsed");
  }, [docked, props.closeRequest]);
  React.useEffect(() => {
    if (!docked) return;
    if (mobile && !collapsed && !inspectorRef.current?.contains(document.activeElement)) {
      restoreToggleFocus.current = true;
    }
    if (!restoreToggleFocus.current) return;
    toggleRef.current?.focus({ preventScroll: true });
    if (collapsed) restoreToggleFocus.current = false;
  }, [collapsed, docked, mobile]);
  // Opening a detail or going back unmounts the focused row. Keep Escape
  // available in the pane without stealing focus from the chat or a dialog.
  React.useEffect(() => {
    if (!docked || collapsed || document.activeElement !== document.body) return;
    (showOverview ? toggleRef : backRef).current?.focus({ preventScroll: true });
  }, [collapsed, docked, showOverview]);
  const toggleLabel = t(collapsed ? "chatInspector.overview" : !docked ? "chatInspector.collapse"
    : mobile ? "chatEntry.backToConversation" : "chatInspector.overview.close");
  const overviewToggle = (
    <button type="button" ref={toggleRef}
      aria-label={toggleLabel}
      title={toggleLabel}
      data-testid={!collapsed ? "chat-task-workbench-inspector-collapse"
        : mobile && docked ? "chat-task-workbench-mobile-open" : "chat-task-workbench-inspector-expand"}
      aria-expanded={!collapsed} onClick={() => {
        if (collapsed) {
          restoreToggleFocus.current = true;
          setOverride("expanded");
        } else closeInspector();
      }} className={cn("flex h-8 items-center justify-center gap-2 rounded-control text-14 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        mobile && docked ? "h-10 w-10" : "w-8")}>
      {collapsed ? <PanelRightOpen aria-hidden className="h-[18px] w-[18px]" />
        : docked && !mobile ? <PanelRightClose aria-hidden className="h-[18px] w-[18px]" />
        : <X aria-hidden className="h-[18px] w-[18px]" />}
    </button>
  );
  const term = searching ? query.trim().normalize("NFKC").toLowerCase() : "";
  const matches = (name: string) => !term || name.normalize("NFKC").toLowerCase().includes(term);
  const visibleDrafts = term ? artifacts?.items.filter((item) => matches(stripCanvasFenceIdentity(item.title))) ?? [] : artifacts?.items ?? [];
  const visibleGenerated = term ? generated.artifacts.filter((item) => matches(item.name)) : generated.artifacts;
  const directMaterials = term ? rightPanelMaterials.items.filter((item) => matches(item.filename)) : rightPanelMaterials.items;
  const threadMaterials = showOverview ? materials?.items.filter((item) =>
    matches(item.filename) && !rightPanelMaterials.items.some((direct) => direct.id === item.id)) ?? [] : [];
  const citations = showOverview ? props.citedMessages?.slice().reverse().flatMap((message) =>
    message.citations.filter((citation) => matches(citation.sourceFullName))
      .map((citation) => ({ ...citation, messageId: message.id }))) ?? [] : [];
  const sourceCount = threadMaterials.length + directMaterials.length + citations.length;
  const totalArtifacts = visibleDrafts.length + visibleGenerated.length;
  const hitCount = totalArtifacts + sourceCount;
  const overviewBusy = loading || generated.loading;
  // The initial state follows the loaded data. Explicit choices survive refresh and search.
  const hideArtifacts = docked && !term && (folded.artifacts ?? (!totalArtifacts && !overviewBusy && !artifactsError && !generated.loadFailed));
  const hideSources = docked && !term && (folded.sources ?? (!sourceCount && !loading && !materialsError && !uploadDisabledReason));
  const headerButton = "grid h-8 w-8 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-disabled-foreground";
  const overviewSection = docked ? "mb-7" : "border-t border-border-subtle py-4";
  const overviewHeading = cn("flex items-center gap-2",
    docked ? "text-13 font-medium text-muted-foreground" : "text-14 font-semibold");
  const sectionHeading = (key: "artifacts" | "sources", count: number, hidden: boolean) => {
    const label = <>{t(key === "artifacts" ? "chatInspector.artifacts" : "chatInspector.sources")}
      {count > 0 && <span className="text-13 font-normal tabular-nums text-muted-foreground"> {count}</span>}
    </>;
    return <h3 className={overviewHeading}>
      {docked && !term ? <button type="button" aria-expanded={!hidden} aria-controls={overviewId + key}
        data-testid={`chat-overview-toggle-${key}`}
        className="flex h-8 items-center gap-1 rounded-control transition-colors duration-fast hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setFolded((previous) => ({ ...previous, [key]: !hidden }))}>
        {label}
        <ChevronRight className={cn("h-3.5 w-3.5", !hidden && "rotate-90")} aria-hidden />
      </button> : label}
    </h3>;
  };
  const [missingSource, setMissingSource] = React.useState(false);
  React.useEffect(() => { setMissingSource(false); }, [threadId, showOverview]);
  const locateMessage = (messageId: string) => {
    const found = highlightChatMessage(messageId);
    setMissingSource(!found);
    if (mobile && found) {
      closeInspector();
      // The transcript regains layout when the compact overview page closes.
      requestAnimationFrame(() => highlightChatMessage(messageId));
    }
  };

  const artifactsSection = showOverview && (
    <section key="artifacts" className={overviewSection} hidden={Boolean(term && !totalArtifacts && !overviewBusy && !artifactsError && !generated.loadFailed)}>
      <div className="mb-2 flex min-h-7 items-center justify-between gap-2">
        {sectionHeading("artifacts", !overviewBusy && !artifactsError && !generated.loadFailed ? totalArtifacts : 0, hideArtifacts)}
        {hasSelection && <button type="button" title={t("chatInspector.artifacts.viewAll")}
          aria-label={t("chatInspector.artifacts.viewAll")}
          className="grid h-7 w-7 place-items-center rounded-control text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => { setGeneratedPreview(false); setArtifactListMode(true); selectTab("artifacts"); }}>
          <History aria-hidden className="h-4 w-4" />
        </button>}
      </div>
      <div id={overviewId + "artifacts"} hidden={hideArtifacts}>
        {!term && !loading && !artifactsError && totalArtifacts === 0 && (!threadId || generated.count === 0) && (
          <p className="pb-2 leading-relaxed text-muted-foreground">{t("chatInspector.overview.artifactsEmpty")}</p>
        )}
        {visibleDrafts.map((item) => (
          <OverviewFileRow key={item.artifactId} name={stripCanvasFenceIdentity(item.title)} kind="text" wrapName={docked}
            detail={<>{t(`chatInspector.artifacts.mode.${item.mode}`)}
              {item.version !== null && t("chatInspector.artifacts.version", { version: item.version })}</>}
            onPreview={() => { selectTab("artifacts"); openArtifactInPanel(item); }} />
        ))}
        {visibleGenerated.map((artifact) => {
          const latest = artifact.versions.at(-1);
          if (!latest) return <OverviewFileRow key={artifact.artifactId} name={artifact.name}
            kind="file" wrapName={docked} detail={t("chatInspector.overview.unavailable")} />;
          const kind = artifact.kind === "docx" ? "doc" : artifact.kind === "png" ? "image" : artifact.kind === "pdf" ? "pdf" : "file";
          return <OverviewFileRow key={artifact.artifactId} name={artifact.name} kind={kind} wrapName={docked}
            detail={[artifact.kind === "other" ? null : artifact.kind.toUpperCase(),
              formatBytes(latest.sizeBytes),
              t("artifactVersions.version", { version: latest.version }),
            ].filter(Boolean).join(" · ") || t("chatInspector.previewItem")}
            onPreview={() => {
              generated.selectArtifact(artifact.artifactId);
              setGeneratedPreview(true);
              setArtifactListMode(true);
              selectTab("artifacts");
            }} />;
        })}
        {(loading || (generated.loading && generated.count === null)) && (
          <p role="status" className="text-muted-foreground">{t("artifactVersions.loading")}</p>
        )}
        {generated.loadFailed && (
          <div className="text-muted-foreground" role="alert">
            <p>{t("artifactVersions.loadFailed")}</p>
            <OverviewRow label={t("ui.retry")} onClick={generated.refreshList} />
          </div>
        )}
        {artifactsError && <OverviewRow label={t("ui.retry")} onClick={onRetry} />}
      </div>
    </section>
  );
  const sourcesSection = showOverview && (
    <section key="sources" className={overviewSection} hidden={Boolean(term && !sourceCount && !overviewBusy && !materialsError)}>
      <div className="mb-2 flex items-center justify-between gap-2">
        {sectionHeading("sources", !loading && !materialsError ? sourceCount : 0, hideSources)}
        <RightPanelDirectUploadButton onUploadFiles={uploadToOverview} disabled={!canUpload} />
      </div>
      <div id={overviewId + "sources"} hidden={hideSources}>
        {directMaterials.length > 0 && (
          <div ref={directList} data-testid="chat-overview-direct-materials">
            {directMaterials.map((item) => (
              <RightPanelMaterialCard compact
                key={item.id}
                item={item}
                onPreview={threadId ? () => {
                  selectTab("artifacts");
                  openInPanelTab({ kind: "file", id: `material:${item.id}`, title: item.filename, threadId, attachmentId: item.id, mime: item.mime });
                } : undefined}
                onRemove={() => rightPanelMaterials.removeItem(item.id)}
              />
            ))}
          </div>
        )}
        {!term && !loading && !materialsError && sourceCount === 0 && (
          <p className="pb-2 leading-relaxed text-muted-foreground">
            {uploadDisabledReason ?? t("chatInspector.overview.sourcesEmpty")}
          </p>
        )}
        {threadMaterials.map((item) => (
          <RightPanelMaterialCard compact
            key={item.id}
            onLocate={docked && item.messageId ? () => locateMessage(item.messageId) : undefined}
            item={{
              id: item.id,
              filename: item.filename,
              mime: item.mime,
              bytes: item.bytes,
              createdAt: item.createdAt,
              uploadState: "ready",
              extractionStatus: item.extractionStatus,
              extractionError: item.extractionError,
              extractedExcerpt: (item as ChatAttachment & { extractedExcerpt?: string | null }).extractedExcerpt ?? null,
            }}
            onPreview={threadId ? () => {
              selectTab("artifacts");
              openInPanelTab({ kind: "file", id: `material:${item.id}`, title: item.filename, threadId, attachmentId: item.id, mime: item.mime });
            } : undefined}
          />
        ))}
        {citations.map((citation) => (
          <OverviewRow key={`${citation.messageId}:${citation.citationId}`} label={citation.sourceFullName} Icon={Link2}
            detail={t("chatInspector.locateCitation")} onClick={() => locateMessage(citation.messageId)} />
        ))}
        {missingSource && <p role="status" className="text-12 text-muted-foreground">{t("chatInspector.missingSource")}</p>}
        {loading && <p role="status" className="text-muted-foreground">{t("chatInspector.materials.loading")}</p>}
        {materialsError && <OverviewRow label={t("ui.retry")} onClick={onRetry} />}
      </div>
    </section>
  );

  const inspector = (
    <aside
      ref={inspectorRef}
      id={docked ? overviewId : undefined}
      data-overview-page={docked && mobile && !collapsed ? "true" : undefined}
      {...dragHandlers}
      onKeyDown={(event) => {
        if (!hostPanel && !docked) return;
        if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        // Portalled menus and enlarged previews handle their own Escape key.
        if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
        event.preventDefault();
        if (showOverview && searching) {
          toggleSearch();
          return;
        }
        closeInspector();
      }}
      style={sizable ? { width: `${String(effectiveWidth)}px` } : undefined}
      className={cn(
        "relative flex min-h-0 min-w-0 shrink-0 flex-col border-l border-border-subtle bg-panel-alt",
        docked && !collapsed && "h-full self-stretch bg-muted/20",
        docked && collapsed && "absolute right-2 top-2 z-20 border-0 bg-transparent",
        floating && "my-3 mr-3 h-[calc(100%_-_1.5rem)] self-stretch rounded-card border bg-card shadow-md",
        mobile && !(docked && collapsed) ? "min-h-0 flex-1 w-full border-l-0" : collapsed ? "w-10" : undefined,
      )}
      data-testid="chat-task-workbench-inspector"
      data-collapsed={collapsed ? "true" : "false"}
      data-active-tab={hostOpen ? "host" : activeTab}
      data-drop-active={dropActive ? "true" : "false"}
      aria-label={t(useOverview ? "chatInspector.overview" : "chatInspector.label")}
    >
      {/* 遮罩是 `pointer-events-none` 的纯视觉层，drag 事件继续落在挂了 handlers 的
          这个 `aside` 上（同 `ChatFullSurfaceDropOverlay` 的做法）。`relative` 在
          className 里，遮罩才有定位参照。 */}
      {/* 把手贴在右栏的**左**边界上：往左拖变宽。折叠态（40px 图标条）与移动态不给把手——
          那两档不是「更窄的同一档」，是另一种形态。 */}
      {sizable && (
        <PanelResizeHandle
          edge="left"
          width={effectiveWidth}
          onWidthChange={(next) => { setResetFrom(null); setReadingWidth(false); applyWidth(next); }}
          label={t(docked ? "chatInspector.overview.resize" : "chatInspector.resize")}
          {...(docked && {
            hint: t("chatInspector.overview.resizeHint"),
            limits: { min: t("chatInspector.overview.minimum"), max: t("chatInspector.overview.maximum") },
            onResetWidth: () => resetWidth(overviewRange.reset),
            pixels: overviewRange,
            onWidthPreview: setDragWidth,
            controls: overviewId,
            className: "-left-1.5 w-3",
          })}
          testId="chat-task-workbench-inspector-resize"
        />
      )}
      <ChatMaterialsDropOverlay active={dropActive} />
      {useOverview ? (
        <div className={cn("flex shrink-0 items-center justify-between gap-2",
          collapsed ? "justify-center" : docked ? "h-12 pl-5 pr-3" : "min-h-16 pl-5 pr-4")}>
          {!collapsed && (docked || showOverview
            ? <div className="flex min-w-0 items-center gap-1">
              {!showOverview && <button type="button" ref={backRef} aria-label={t("chatInspector.overview.back")} title={t("chatInspector.overview.back")}
                className="-ml-2 grid h-8 w-8 shrink-0 place-items-center rounded-control transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setOverview(true)}>
                <ArrowLeft aria-hidden className="h-4 w-4" />
              </button>}
              <h2 className="truncate text-16 font-semibold">{t(showOverview ? "chatInspector.overview"
                : preview && (openInPanel || generatedPreview) ? "chatInspector.overview.preview" : TAB_META[activeTab].labelKey)}</h2>
            </div>
            : <button type="button" className="-ml-2 flex items-center gap-1 rounded-control p-1 text-14 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setOverview(true)}>
              <ChevronLeft aria-hidden className="h-4 w-4" />{t("chatInspector.overview")}
            </button>)}
          <div className="flex shrink-0 items-center gap-1">
            {docked && showOverview && <>
              <OverviewHint label={t("chatInspector.overview.find")}>
                <button type="button" ref={searchButton} className={cn(headerButton, searching && "bg-muted text-foreground")}
                  data-testid="chat-overview-search-toggle" onClick={toggleSearch}
                  aria-expanded={searching} aria-label={t("chatInspector.overview.find")} title={t("chatInspector.overview.find")}>
                  <Search aria-hidden className="h-4 w-4" />
                </button>
              </OverviewHint>
              {hasSelection && <OverviewMenu busy={overviewBusy}
                onRefresh={() => { onRetry(); generated.refreshList(); generated.refreshProgress(); }} />}
            </>}
            {!collapsed && !mobile && (!docked || overviewRange.max > overviewRange.reset) ? (
              <OverviewHint label={t(isWidePanel ? "chatInspector.overview.restore" : "chatInspector.overview.widen")}>
                <button
                  type="button"
                  data-testid="chat-inspector-toggle-wide"
                  aria-label={t(isWidePanel ? "chatInspector.overview.restore" : "chatInspector.overview.widen")}
                  title={t(isWidePanel ? "chatInspector.overview.restore" : "chatInspector.overview.widen")}
                  onClick={toggleWide}
                  className={headerButton}
                >
                  {isWidePanel ? <FoldHorizontal aria-hidden className="size-4" /> : <UnfoldHorizontal aria-hidden className="size-4" />}
                </button>
              </OverviewHint>
            ) : null}
            {/* Auto-focus lands here. A Radix tooltip would consume the first Escape. */}
            {overviewToggle}
          </div>
        </div>
      ) : <div
        role="tablist"
        aria-orientation={collapsed ? "vertical" : "horizontal"}
        aria-label={t("chatInspector.tabs")}
        className={cn(
          "flex shrink-0 items-center border-b border-border-subtle",
          collapsed ? "flex-col gap-1 py-2" : "flex-row gap-1 px-2 py-2.5",
          recordingContent ? "gap-0.5 px-1" : "justify-center",
        )}
      >
        {hostPanel && !hostInArtifacts && <button ref={hostTrigger} type="button" role="tab"
          id={`${hostPanelId}-tab`} aria-controls={`${hostPanelId}-panel`} aria-selected={hostOpen}
          aria-label={hostPanel.title} title={hostPanel.title} data-testid="chat-task-workbench-host-open"
          onClick={() => { setOverride("collapsed"); hostPanel.onOpenChange(true); }}
          className={cn("flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md text-11 transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", collapsed ? "w-8" : "px-2", hostOpen ? "bg-muted text-card-foreground" : "text-muted-foreground")}>
          <NotebookPen aria-hidden className="h-4 w-4" />
        </button>}
        {visibleTabs.map((tab) => {
          const { labelKey, Icon } = TAB_META[tab];
          const label = t(labelKey);
          const projectArtifact = hostInArtifacts && tab === "artifacts";
          const selected = !collapsed && (hostOpen ? projectArtifact : tab === activeTab);
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              ref={projectArtifact ? hostTrigger : undefined}
              id={tab === "recording" ? `${recordingPanelId}-tab` : projectArtifact && hostOpen ? `${hostPanelId}-tab` : undefined}
              aria-controls={tab === "recording" ? recordingPanelId : projectArtifact && hostOpen ? `${hostPanelId}-panel` : undefined}
              aria-selected={selected}
              /*
                2026-09-03 人类反馈（真栈截图）「右边的 tabs 要简约，默认是 icon，
                选中的时候显示文字」—— 未选中页签只画图标（`aria-label`/`title` 兜住
                读屏与鼠标悬停），只有选中的那一个才展开出文字标签；折叠态本来就
                一直是纯图标，不受影响。文本从"始终可见"改成"只在选中时出现"，
                读屏必须另有名字，`aria-label` 常驻不受选中态影响。
              */
              aria-label={label}
              title={label}
              data-testid={`chat-task-workbench-inspector-tab-${tab}`}
              onClick={() => {
                if (projectArtifact) {
                  if (hostOpen) return;
                  setOverride("collapsed");
                  hostPanel.onOpenChange(true);
                } else {
                  if (hostOpen) hostPanel?.onOpenChange(false);
                  selectTab(tab);
                }
              }}
              className={cn(
                "relative flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md text-11 transition-colors duration-fast",
                // 2026-09-03 人类反馈（真栈截图）「右边的 tab，样式不对」—— 原来是
                // `ring-2 ring-ring`（`--ring` 近黑，同 `--primary`），页签本身已经用
                // `bg-muted` 标出选中态，焦点环再叠一圈实心近黑矩形，在小尺寸页签上
                // 视觉上就是一个突兀的黑框。改成 `ring-inset` + 更细的 1px + 更低的
                // 不透明度（`ring-ring/40`）：焦点提示还在（键盘可见），只是不再是一块
                // 生硬的黑框，跟其余页签/按钮的克制视觉一致。
                "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring/40",
                collapsed || !selected ? "w-8 px-0" : "px-3",
                recordingContent && selected && "min-w-8 shrink px-1",
                selected
                  ? "bg-card font-medium text-card-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-card hover:text-card-foreground",
              )}
            >
              <Icon aria-hidden className="h-4 w-4 shrink-0" />
              {selected ? <span className="truncate">{label}</span> : null}
              {tab === "memory" && knowledgeCount !== null && knowledgeCount > 0 ? (
                <span
                  className="pointer-events-none absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-pill border border-border-subtle bg-card px-1 text-9 font-medium tabular-nums text-muted-foreground"
                  data-testid="chat-task-workbench-inspector-tab-memory-count"
                  aria-label={t("chatInspector.memoryCount", { count: knowledgeCount })}
                >
                  {knowledgeCount}
                </span>
              ) : null}
            </button>
          );
        })}
        {collapsed ? null : (
          <button
            type="button"
            aria-label={t("chatInspector.collapse")}
            aria-expanded
            title={t("chatInspector.collapse")}
            data-testid="chat-task-workbench-inspector-collapse"
            onClick={closeInspector}
            className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring/40"
          >
            <PanelRightClose aria-hidden className="h-4 w-4" />
          </button>
        )}
      </div>}

      {docked && sizable && resetFrom && dragWidth === null && (
        <div className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-control bg-muted px-2 text-12">
          <span role="status">{t("chatInspector.overview.reset", { width: effectiveWidth })}</span>
          <button type="button" data-testid="chat-overview-undo-width"
            className="transition-colors duration-fast min-h-7 rounded-control px-2 font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              applyWidth(resetFrom.width);
              setReadingWidth(resetFrom.reading);
              setResetFrom(null);
              inspectorRef.current?.querySelector<HTMLElement>('[role="separator"]')?.focus();
            }}>{t("chatInspector.overview.undo")}</button>
        </div>
      )}
      {docked && showOverview && searching && (
        <div className="mx-5 mb-1 flex shrink-0 items-center gap-1">
          <Input ref={searchInput} value={query} data-testid="chat-overview-search" type="text" role="searchbox"
            aria-label={t("chatInspector.overview.find")} placeholder={t("chatInspector.overview.find")}
            onChange={(event) => updateQuery(event.target.value)} />
          {query && <button type="button" aria-label={t("chatInspector.overview.clear")} className={headerButton}
            data-testid="chat-overview-search-clear" onClick={() => { updateQuery(""); searchInput.current?.focus(); }}>
            <X aria-hidden className="h-4 w-4" />
          </button>}
        </div>
      )}
      {showOverview && (
        <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 text-13", docked && "pt-3")}
          data-testid="chat-session-overview" ref={overviewList} aria-busy={overviewBusy}
          onScroll={(event) => { scrollPosition.current = event.currentTarget.scrollTop; }}>
          {term && !overviewBusy && !artifactsError && !materialsError && !generated.loadFailed && (
            <p role="status" data-testid="chat-overview-hits" className="mb-2 text-12 text-muted-foreground">
              {hitCount ? t("chatInspector.overview.matches", { count: hitCount }) : t("chatInspector.overview.noMatches")}
            </p>
          )}
          {docked && sourceCount > 0 && !totalArtifacts
            ? [sourcesSection, artifactsSection] : [artifactsSection, sourcesSection]}
          {!term && hasSelection && (roster !== undefined || showKnowledge) && <section className={overviewSection}>
            {roster !== undefined && <OverviewRow Icon={Bot} label={t("chatInspector.assistants")}
              detail={roster.roster?.agents[0]?.name} onClick={() => selectTab("roster")} />}
            {showKnowledge && <OverviewRow Icon={Brain} label={t("chatInspector.memory")}
              detail={knowledgeCount === null ? undefined : t("chatInspector.memoryCount", { count: knowledgeCount })}
              onClick={() => selectTab("memory")} />}
          </section>}
        </div>
      )}

      {collapsed ? !useOverview && (
        <div className="flex flex-1 items-start justify-center pt-1">
          <button
            type="button"
            aria-label={t("chatInspector.expand")}
            aria-expanded={false}
            title={t("chatInspector.expand")}
            data-testid="chat-task-workbench-inspector-expand"
            onClick={() => setOverride("expanded")}
            className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PanelRightOpen aria-hidden className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : !showOverview && !recordingVisible && (
        <div
          role="tabpanel"
          tabIndex={0}
          aria-label={hostOpen ? hostPanel?.title : t(TAB_META[activeTab].labelKey)}
          id={hostOpen ? `${hostPanelId}-panel` : undefined}
          aria-labelledby={hostOpen ? `${hostPanelId}-tab` : undefined}
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain"
        >
          {hostOpen ? <>
            {hostInArtifacts && !hostPanel?.hostArtifactsOnly && <button type="button" className="self-start px-4 pt-3 text-12 text-muted-foreground transition-colors hover:text-panel-alt-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => {
              setArtifactListMode(true);
              selectTab("artifacts");
            }}>{t("bilingualR13R14.chat.backToArtifacts")}</button>}
            {hostPanel?.content}
          </> : activeTab === "materials" ? (
            <>{hostPanel?.materialsContent}<ChatMaterialsPanel
              hasSelection={hasSelection}
              threadId={threadId}
              materials={materials}
              loading={loading}
              error={materialsError}
              onRetry={onRetry}
              uploadCtl={attachUploadPort}
              uploadNotice={uploadNotice === null ? null : "key" in uploadNotice ? t(uploadNotice.key) : uploadNotice.text}
              readOnlyReason={uploadDisabledReason}
              pendingCount={pendingMaterialsCount}
              uploadingCount={uploadingMaterialsCount}
              dropActive={dropActive}
              directItems={rightPanelMaterials.items}
              {...(useOverview || !attachUploadPort ? {
                onDirectUpload: (files: FileList | null) => void rightPanelMaterials.uploadFiles(files),
              } : {})}
              onRemoveDirect={(id) => rightPanelMaterials.removeItem(id)}
            /></>
          ) : activeTab === "artifacts" && hostPanel?.hostArtifactsOnly ? hostPanel.content : activeTab === "artifacts" ? (
            <>
            {openInPanel && threadId ? (
              <ArtifactDetail
                overview={useOverview}
                docked={docked}
                tabs={artifactTabs}
                onActivate={(id) => { setArtifactTabs((prev) => activateTab(prev, id)); }}
                onClose={(id) => { setArtifactTabs((prev) => closeTab(prev, id)); }}
                threadId={threadId}
                projectId={props.projectId ?? null}
                bearer={props.bearer}
                tab={openInPanel}
                onBack={() => { setGeneratedPreview(false); setArtifactListMode(true); }}
                onEnlarge={onOpenArtifact !== undefined && openInPanel.kind === "artifact"
                  ? () => { onOpenArtifact(openInPanel.item); }
                  : openFile && threadId && !(docked && /\.docx$/i.test(openFile.filename))
                    ? () => { setEnlargedFile({ threadId, attachment: openFile }); }
                  : undefined}
              />
            ) : preview && generatedPreview && generated.artifact ? (
              <div className={cn("mx-5 min-w-0 pb-5 pt-3", !docked && "border-t border-border-subtle")}>
                <AgentArtifactVersionsView embedded documentPreview wordExcerpt={docked} state={generated} />
              </div>
            ) : (
            <ChatArtifactsPanel
              hasSelection={hasSelection}
              artifacts={artifacts}
              loading={loading}
              error={artifactsError}
              onRetry={onRetry}
              onOpen={threadId ? openArtifactInPanel : onOpenArtifact}
              versions={threadId ? <AgentArtifactVersionsView embedded state={generated} /> : null}
              hostArtifact={hasSelection && hostInArtifacts && hostPanel.savedArtifactTitle ? {
                title: hostPanel.savedArtifactTitle,
                onOpen: () => hostPanel.onOpenChange(true),
              } : undefined}
              versionsCount={threadId ? generated.count : 0}
              onRefresh={() => { onRetry(); generated.refreshList(); generated.refreshProgress(); }}
            />
            )}
            </>
          ) : activeTab === "roster" && roster !== undefined ? (
            <RosterPanel {...roster} />
          ) : activeTab === "memory" && showKnowledge ? (
            <ThreadKnowledgeTab state={knowledge} />
          ) : (
            <RunDetailsTab
              threadId={threadId}
              isRunning={isRunning}
              runPhaseLabel={runPhaseLabel}
              runPhaseLabelOwned={runPhaseLabelOwned}
              runElapsedSeconds={runElapsedSeconds}
              recoveryDiagnostic={props.recoveryDiagnostic}
            />
          )}
        </div>
      )}
      {recordingContent && (
        <div id={recordingPanelId} role="tabpanel" aria-labelledby={`${recordingPanelId}-tab`}
          tabIndex={0} hidden={!recordingVisible}
          className={cn("min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain", recordingVisible ? "flex" : "hidden")}>
          {recordingContent(() => selectTab("materials"))}
        </div>
      )}
      {enlargedFile && enlargedFile.threadId === threadId ? (
        <ChatAttachmentPreviewModal
          threadId={enlargedFile.threadId}
          attachment={enlargedFile.attachment}
          onClose={() => { setEnlargedFile(null); }}
        />
      ) : null}
    </aside>
  );
  if (recordingContent) return <>
    {mobile && <button ref={hostMobileTrigger} type="button" data-testid="chat-task-workbench-mobile-open"
      aria-label={t("chatInspector.openMobile")} aria-expanded={!collapsed} onClick={() => setOverride("expanded")}
      className="flex h-10 w-10 shrink-0 items-center justify-center self-start rounded-container text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <PanelRightOpen aria-hidden className="h-4 w-4" />
    </button>}
    {/* Keep the recorder mounted when the user folds the inspector or changes viewport. */}
    <div role={mobile ? "dialog" : undefined} aria-label={mobile ? t("chatInspector.mobileTitle") : undefined}
      className={mobile ? cn("fixed inset-y-0 right-0 z-30 h-dvh max-h-dvh w-[min(92vw,24rem)] min-w-0 flex-col border-l border-border-subtle bg-panel-alt shadow-lg", collapsed ? "hidden" : "flex") : "contents"}>
      {inspector}
    </div>
  </>;
  if (!mobile || docked) return headerTrigger && collapsed ? createPortal(overviewToggle, headerTrigger) : inspector;
  // Host workspaces share the Inspector content without a document-level Escape
  // interceptor: the independent member-chat plugin must keep its own keyboard focus.
  if (hostPanel) return <>
    <button ref={hostMobileTrigger} type="button" data-testid="chat-task-workbench-mobile-open" aria-label={t("chatInspector.openMobile")}
      aria-expanded={!collapsed} onClick={() => { setOverride("collapsed"); hostPanel.onOpenChange(true); }}
      className="flex h-10 w-10 shrink-0 items-center justify-center self-start rounded-container text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <PanelRightOpen aria-hidden className="h-4 w-4" />
    </button>
    {!collapsed && <div role="dialog" aria-modal={false} aria-label={t("chatInspector.mobileTitle")} className="fixed inset-y-0 right-0 z-30 flex h-dvh max-h-dvh w-[min(92vw,24rem)] min-w-0 flex-col border-l border-border-subtle bg-panel-alt shadow-lg">{inspector}</div>}
  </>;
  const openMobile = (
    <DialogTrigger asChild>
      <button type="button" data-testid="chat-task-workbench-mobile-open"
        aria-label={t(useOverview ? "chatInspector.overview" : "chatInspector.openMobile")}
        title={t(useOverview ? "chatInspector.overview" : "chatInspector.openMobile")}
        className="flex h-10 shrink-0 items-center justify-center gap-2 rounded-container px-2 text-14 text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <PanelRightOpen aria-hidden className="h-[18px] w-[18px]" />
      </button>
    </DialogTrigger>
  );
  return (
    <Dialog open={!collapsed} onOpenChange={(open) => { if (open) setOverride("expanded"); else closeInspector(); }}>
      {openMobile}
      <DialogContent
        hideClose
        aria-describedby={undefined}
        className={cn("left-auto right-0 top-0 flex h-dvh max-h-dvh max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none p-0",
          useOverview ? preview ? "w-[min(100%,540px)]" : "w-[min(100%,420px)]" : "w-[min(92vw,24rem)]")}
      >
        <DialogTitle className="sr-only">{t(useOverview ? "chatInspector.overview" : "chatInspector.mobileTitle")}</DialogTitle>
        {inspector}
      </DialogContent>
    </Dialog>
  );
}

/**
 * 「运行详情」页签 —— 技术信息的收纳处（验收卡 TW-P0-2③：模型名 / middleware /
 * LangGraph 节点这类词不出现在主界面，收进这里）。
 *
 * ⚠ 本轮只放**当前真实拿得到**的几样：线程 id、当前阶段、已耗时。
 * 模型 id、middleware 链、LangGraph 节点在 v2 的 AG-UI 事件流里**没有真实数据源**
 * （`lib/copilotkit-v2-run-progress.ts` 文件头已逐维核实过一次同样的边界），
 * 不为了把这一页填满而编造。
 *
 * issue #2770 —— 此前还有一行「当前模式」（PROP-CHAT-UIUX-ITER-002 V3），读的是
 * composer「任务模式」开关的 state；该开关已删（要不要先计划由内核自动判，见
 * `copilotkit-v2-panel-body.tsx` 同 issue 头注），这一行随之删除，不改成一句编造的
 * 固定文案——同本组件其余行"没有真实数据就不放"的纪律。
 */
function RunDetailsTab({
  threadId, isRunning, runPhaseLabel, runPhaseLabelOwned, runElapsedSeconds, recoveryDiagnostic,
}: {
  threadId: string | null;
  isRunning: boolean;
  runPhaseLabel: string | null;
  runPhaseLabelOwned?: boolean;
  runElapsedSeconds: number | null;
  recoveryDiagnostic?: string | null;
}) {
  const { t, locale } = useI18n();
  const rows: readonly (readonly [string, string, string])[] = [
    ["thread", t("chatInspector.threadId"), threadId ?? t("chatInspector.notCreated")],
    ["status", t("chatInspector.status"), t(isRunning ? "chatInspector.running" : "chatInspector.idle")],
    ["phase", t("chatInspector.phase"), renderChatPhase(runPhaseLabel, runPhaseLabelOwned, locale) ?? "—"],
    ["elapsed", t("chatInspector.elapsed"), runElapsedSeconds !== null
      ? t(runElapsedSeconds === 1 ? "chatInspector.seconds.one" : "chatInspector.seconds", { count: runElapsedSeconds }) : "—"],
    ...(recoveryDiagnostic ? [["recovery", t("chatInspector.recovery"), recoveryDiagnostic] as const] : []),
  ];
  return (
    <dl className="flex flex-col gap-1.5 p-3 text-11" data-testid="chat-task-workbench-inspector-run-details">
      {rows.map(([id, label, value]) => (
        <div key={id} className="flex min-w-0 items-baseline justify-between gap-2">
          <dt className="shrink-0 text-muted-foreground">{label}</dt>
          <dd className="min-w-0 truncate text-right text-card-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * 右栏里的产物详情态。
 *
 * 这一档与模态的分工（2026-09-23）：**默认在右栏**（不挡对话，可以边看结果边追问，
 * 边界可拖），需要更大幅面时点「放大」才升到模态。两处渲染同一个 `ChatArtifactView`，
 * 不是两套展示逻辑——同一事实不得声明在两处。
 *
 * `onEnlarge` 可选：宿主没给模态入口时（如 `onOpenArtifact` 未传）不画这颗按钮，
 * 而不是画一颗点了没反应的——同 `ChatArtifactsPanel` 的 `onOpen` 可选约定（#2099）。
 */
function ArtifactDetail({
  threadId, projectId, bearer, tab, onBack, onEnlarge, tabs, onActivate, onClose, overview, docked,
}: {
  readonly overview: boolean;
  readonly docked: boolean;
  readonly threadId: string;
  readonly projectId: string | null;
  readonly bearer: string | undefined;
  readonly tab: ArtifactTab;
  readonly onBack: () => void;
  readonly onEnlarge?: () => void;
  readonly tabs: ArtifactTabState;
  readonly onActivate: (artifactId: string) => void;
  readonly onClose: (id: string) => void;
}): React.JSX.Element {
  /**
   * 载入到的那一份。动作条按它开关：**没载到就不给按**——一颗点了没反应的
   * 「复制」比没有这颗按钮更糟（#2099 同一条纪律）。
   */
  /** 工具结果的正文一送进来就在手上；产物要等取源回来（`onLoaded`）。 */
  const { t: translate } = useI18n();
  const [loaded, setLoaded] = React.useState<LoadedArtifact | null>(null);
  const [fileBlob, setFileBlob] = React.useState<{ tab: ArtifactTab; url: string } | null>(null);
  const doc: LoadedArtifact | null = tab.kind === "result"
    ? { markdown: tab.text, version: null, savedAt: "" }
    // 文件是二进制，「复制全文」「下载 .md」两个动作对它没有意义——禁用而不是画一个
    // 点了会存出一份坏文件的按钮（同 #2099 那条：不画点了没反应/点了做错事的按钮）。
    : tab.kind === "file" ? null
    : loaded;
  /*
   * ⚠ 这里**不能**写一条 `useEffect(() => setLoaded(null), [tab.id])` 来「切换时清空」。
   * 子组件的 effect 先于父组件跑：`ChatArtifactView` 挂载时先回调 `onLoaded(内容)`，
   * 父的重置 effect 随后把它清成 null，动作条就永远是禁用态（两条测试当场红）。
   * 切换本身已经由 `key={tab.id}` 重新挂载 + 取源开始时的 `onLoaded(null)` 覆盖到了。
   */
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => { setCopied(false); }, 1600);
    return () => { clearTimeout(timer); };
  }, [copied]);

  const copy = (): void => {
    if (doc === null) return;
    void navigator.clipboard?.writeText(doc.markdown).then(() => { setCopied(true); });
  };
  const download = (): void => {
    if (doc === null) return;
    // 下载的是**已经载到的这一份**，不重新取源：否则会出现「看到的是 v3、
    // 存下来的是 v4」这种同一动作里两处不一致。
    const url = URL.createObjectURL(new Blob([doc.markdown], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = artifactFileName(tab.title);
    a.click();
    URL.revokeObjectURL(url);
  };

  const actionClass =
    "rounded p-1 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-card-foreground disabled:pointer-events-none disabled:bg-disabled disabled:text-disabled-foreground";

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="chat-inspector-artifact-detail">
      <div className={cn("flex items-center gap-1", overview ? "mx-5 py-3" : "border-b border-border px-2 py-1.5",
        overview && !docked && "border-t border-border-subtle")}>
        {!overview && <button
          type="button"
          onClick={onBack}
          data-testid="chat-inspector-artifact-back"
          className="flex items-center gap-1 rounded px-1.5 py-1 text-12 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-card-foreground"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          {translate("chatInspector.artifacts")}
        </button>}
        <span className={cn("min-w-0 flex-1 truncate font-medium text-card-foreground", overview ? "text-14" : "text-12")}
          title={tab.kind === "artifact" ? stripCanvasFenceIdentity(tab.title) : tab.title}>
          {tab.kind === "artifact" ? stripCanvasFenceIdentity(tab.title) : tab.title}
        </span>
        {tab.kind === "file" && overview ? fileBlob?.tab === tab && (
          <a href={fileBlob.url} download={tab.title} className={actionClass}
            aria-label={translate("chatAttachments.download")} title={translate("chatAttachments.download")}
            data-testid="chat-inspector-file-download">
            <Download aria-hidden className="size-4" />
          </a>
        ) : <>
        <button
          type="button" onClick={copy} disabled={doc === null}
          data-testid="chat-inspector-artifact-copy"
          aria-label={translate(copied ? "chatInspector.copied" : "chatInspector.copy")} title={translate(copied ? "chatInspector.copied" : "chatInspector.copy")}
          className={actionClass}
        >
          {copied
            ? <Check className="size-3.5 text-success" aria-hidden />
            : <Copy className="size-3.5" aria-hidden />}
        </button>
        <button
          type="button" onClick={download} disabled={doc === null}
          data-testid="chat-inspector-artifact-download"
          aria-label={translate("chatInspector.download")} title={translate("chatInspector.download")} className={actionClass}
        >
          <Download className="size-3.5" aria-hidden />
        </button>
        </>}
        {onEnlarge ? (
          <button
            type="button"
            onClick={onEnlarge}
            data-testid="chat-inspector-artifact-enlarge"
            aria-label={translate("chatInspector.enlarge")}
            title={translate("chatInspector.overview.document")}
            className={actionClass}
          >
            <Maximize className="size-3.5" aria-hidden />
          </button>
        ) : null}
      </div>
      {/* 同时开着好几份时才画页签条：只开着一份时它是一条重复了上面标题的空行。
          R2 之后「看完 A 再看 B」要返回列表、在列表里重新找 B——来回切两三次就是
          六到八次点击。开着的几份之间切换应该是一次点击。判据（满了淘汰谁、关掉
          当前这份落到哪）在 lib/chat-workbench/artifact-tabs.ts，不写成内联三元。 */}
      {tabs.tabs.length > 1 ? (
        <div
          role="tablist" aria-label={translate("chatInspector.opened")}
          data-testid="chat-inspector-artifact-tabs"
          className="flex min-w-0 gap-0.5 overflow-x-auto border-b border-border px-1.5 py-1"
        >
          {tabs.tabs.map((t) => {
            const current = t.id === tab.id;
            return (
              <span
                key={t.id}
                className={cn(
                  "group inline-flex max-w-[11rem] shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-11",
                  current ? "bg-muted text-card-foreground" : "text-muted-foreground transition-colors duration-fast hover:bg-muted",
                )}
              >
                <button
                  type="button" role="tab" aria-selected={current}
                  data-testid="chat-inspector-artifact-tab"
                  onClick={() => { onActivate(t.id); }}
                  className="min-w-0 truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  title={t.title}
                >{t.title}</button>
                <button
                  type="button"
                  data-testid="chat-inspector-artifact-tab-close"
                  aria-label={translate("chatInspector.closeTitle", { title: t.title })}
                  onClick={() => { onClose(t.id); }}
                  className="shrink-0 rounded text-muted-foreground transition-colors duration-fast hover:text-card-foreground"
                ><X className="size-3" aria-hidden /></button>
              </span>
            );
          })}
        </div>
      ) : null}
      {tab.kind === "artifact" ? <ArtifactSourceLine item={tab.item} />
        : tab.kind === "result" ? <ResultSourceLine url={tab.url} />
        : !overview && <p className="border-b border-border-subtle px-3 py-1 text-10 text-muted-foreground">{tab.mime}</p>}
      {tab.kind === "file" ? (
        /*
         * E4 —— 文件在右栏里直接预览（图片 / PDF / pptx / 文本原样渲染，其余诚实说
         * 「不支持预览，请下载」）。渲染与模态**共用同一份** `ChatAttachmentView`，
         * 同一个文件在两处长得逐字一样。
         */
        <div className={cn("min-h-0 flex-1 overflow-auto", overview ? "mx-5 mb-5 [&_pre]:max-h-full [&_pre]:text-14 [&_pre]:leading-relaxed" : "p-2",
          overview && (docked ? "[&_pre]:border-0 [&_pre]:bg-transparent [&_pre]:p-0" : "[&_pre]:bg-card [&_pre]:p-5"))}
          data-testid="chat-inspector-file-view">
          <ChatAttachmentView
            key={tab.id}
            threadId={tab.threadId}
            attachmentId={tab.attachmentId}
            filename={tab.title}
            mime={tab.mime}
            wordExcerpt={docked}
            onState={({ src, failed }) => setFileBlob(src && !failed ? { tab, url: src } : null)}
            compact
          />
        </div>
      ) : tab.kind === "result" ? (
        /*
         * 工具结果直接就是正文，没有取源这一步。用 `<pre>` 而不是 markdown 渲染：
         * 抓回来的网页正文 / 脚本输出是**别人的字节**，按 markdown 解释会把里面的
         * `#`、`*`、`|` 当语法吃掉，显示出来的就不是它实际收到的东西了。
         * 产物是我们自己落地的 markdown，那条路径才该渲染。
         */
        <pre
          data-testid="chat-inspector-result-text"
          className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words px-3 py-2 text-12"
        >{tab.text}</pre>
      ) : (
      <ChatArtifactView
        /*
         * 窄栏守卫：右栏可以被拖到 240px，代码块与表格在那个宽度下会横向溢出，
         * 把整条右栏撑出横向滚动条（连标题栏一起歪掉）。给它们各自的横向滚动，
         * 正文本身仍然在栏宽内重排。
         */
        className={cn("min-h-0 flex-1 overflow-y-auto [&_pre]:overflow-x-auto [&_table]:block [&_table]:overflow-x-auto",
          overview ? "mx-5 mb-5 mt-3 text-14 leading-relaxed" : "px-3 py-2 text-13",
          overview && !docked && "rounded-card border border-border-subtle bg-card p-5 shadow-sm")}
        key={tab.id}
        threadId={threadId}
        projectId={projectId}
        artifactId={tab.kind === "artifact" ? tab.item.artifactId : ""}
        bearer={bearer}
        onLoaded={setLoaded}
      />
      )}
    </div>
  );
}

/** 工具结果的「出处」就是它访问的那个地址（`externalHttpUrl` 已经判过协议）。 */
function ResultSourceLine({ url }: { readonly url: string | null }): React.JSX.Element | null {
  if (url === null) return null;
  return (
    <p className="border-b border-border-subtle px-3 py-1 text-10 text-muted-foreground">
      <a
        data-testid="chat-inspector-result-source-url"
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="break-all text-primary underline underline-offset-2"
      >{url}</a>
    </p>
  );
}

/**
 * 这一份产物**自己的出处** —— TW-P1-4 的「来源」锚点。
 *
 * ## 它替换了什么（2026-09-23，R7 留下的那条缺口）
 *
 * `-sources` 原先挂在产物**列表的包裹 div** 上：列表在就算「来源齐」，哪怕每一条都
 * 写着「未挂出处」。R7 修掉了同类的「预览」「版本」两颗，这颗当时没修——搬到逐条
 * 出处行上会让同名锚点出现 N 次，而 Playwright 的 `getByTestId` 是 strict 的。
 *
 * 详情态一次只显示一份产物，所以锚点在这里天然唯一，而且它陈述的是**这一份**的出处：
 *   · `hasSource` 逐产物不同（列表标题那种静态文字做不到这一点，所以它不可证伪）；
 *   · `messageId` 是 `listThreadArtifacts` 契约里就有的回链（与 `provenanceBacklink
 *     .messageId` 同一事实的两个读投影），可以真的跳回那条消息。
 *
 * ⚠ 仍然**没有**逐条引用清单（citations 在服务端 `findCitationsForMessage` 里，
 * 但没有按产物读回的接口）。所以这条线说的是「有没有挂出处 + 出处在哪条消息」，
 * 不是「出处有哪些」。不在文案上暗示后者。
 */
function ArtifactSourceLine({ item }: { readonly item: ArtifactItem }): React.JSX.Element {
  const { t } = useI18n();
  const [missing, setMissing] = React.useState(false);
  const messageId: unknown = (item as { messageId?: unknown }).messageId;
  const canJump = typeof messageId === "string" && messageId !== "";

  return (
    <p
      data-testid="chat-task-workbench-artifact-sources"
      className="flex items-center gap-2 border-b border-border-subtle px-3 py-1 text-10 text-muted-foreground"
    >
      <span>{t(item.hasSource ? "chatInspector.artifacts.source" : "chatInspector.artifacts.noSource")}</span>
      {canJump ? (
        <button
          type="button"
          data-testid="chat-inspector-artifact-source-jump"
          onClick={() => { setMissing(!scrollToAnchor("data-message-id", messageId)); }}
          className="inline-flex items-center gap-0.5 rounded px-1 text-primary transition-colors duration-fast hover:bg-muted"
        >
          <CornerUpLeft className="size-3" aria-hidden />
          {t("chatInspector.jumpSource")}
        </button>
      ) : null}
      {/* 找不到就说出来。静默失败会让用户以为这颗按钮坏了——原消息可能只是还没加载
          进当前这一页（对话列表是分页的），那是两件不同的事。 */}
      {missing ? <span data-testid="chat-inspector-artifact-source-missing">{t("chatInspector.missingSource")}</span> : null}
    </p>
  );
}
