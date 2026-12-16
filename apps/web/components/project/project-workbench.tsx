"use client";
import { useBrowserTitle } from "@/components/system/browser-title";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { localizedProjectTabs, localizedProjectSubNav } from "@/lib/i18n/project-workbench-copy";
import Link from "next/link";
import { useOptionalSession } from "@/components/session/session-provider";
import { ChevronLeft } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StateShell } from "@/components/state/state-shell";
import { OrgDisabledBanner } from "./parts";
import { UI_STATES, type UiState } from "@/lib/ui-state";
import type { Identity } from "@/lib/identity";
import {
  ROLE_CAN_WRITE, ROLE_STAGE_CONTROL,
  ROLE_BADGE_TONE, PROJECT_ROLES,
  resolveTabForKind,
  type ProjectTab, type ProjectRole, type ProjectContainerKind,
} from "@/lib/project-workbench";
import { getStoredSessionToken, ApiError } from "@/lib/api-client";
import {
  findProject, getProjectOverview, listAgendaSegments,
  type ProjectListItem, type ProjectOverview, type ListAgendaSegmentsOut,
} from "@/lib/live-projects";
import {
  getProjectTopic, getProjectGrouping,
  type ProjectTopicOut, type ProjectGroupingOut,
} from "@/lib/live-project-prep";
import { getViewerOptions, type ViewerOptionsOut } from "@/lib/live-collab-viewer-role";
import { getCheckinBoard, type CheckinBoardOut } from "@/lib/live-checkin";
import { queryProvenance, type QueryProvenanceOut } from "@/lib/live-provenance";
import { TabOverview } from "./tab-overview";
import { TabLive } from "./tab-live";
import { TabResults } from "./tab-results";
import { deliveryOverviewSub, isDeliveryReviewSub, ProjectDeliveryReview } from "./delivery/project-delivery-review";
import { TabTodo } from "./tab-todo";
import { TabResearch } from "./tab-research";
import { TabPrep } from "./tab-prep";
import { TabSettings } from "./tab-settings";
import { TabGeneralOverview } from "./tab-general-overview";
import { ProjectGrowthWorkbench } from "./growth/project-growth-workbench";
import { ChenghaiConsultingRoom } from "./growth/chenghai-consulting-room";
import { CHENGHAI_CONSULTING_PROJECT, isChenghaiConsultingStep } from "./growth/chenghai-consulting-case";
import { NingyueConsultingRoom, NINGYUE_CONSULTING_PROJECT } from "./growth/ningyue-consulting-room";
import { growthView } from "./growth/growth-worksheet";
import { ProjectContent } from "./project-content";
import { TabBrain } from "./tab-brain";

/**
 * 项目工作台（project 域主编排 · Layout B / 原型 wsDetailView 的 React 转译）。
 *
 * ⚠ 原型证据（byte offset）：项目列表卡片「进入项目」按钮 → `openWs`（byte 15169552 区）
 *   → 本工作台，顶部是**阶段式** tab（isWsOver@15221492 / isWsRov@15277095 /
 *   isWsScope@15348094 / isWsAgenda@15368783 / isWsDuring@15401543 / isWsAfter@15500356 /
 *   isWsTodo@15530664 + isSetup）。这是静态原型里项目空间的**权威**布局。
 *
 * ── 路由收敛（2026-08-02，issue #317）──────────────────────────────────
 * 原 Layout A（`/projects/[projectId]` 工作面清单）与本工作台（当时挂在静态 `/project`，
 * 无 `[projectId]` 参数）曾是「两版并存·待裁决」（`ui.md` A-0，见 ui-preview/project-v2/README.md
 * 第四节）。列表卡片「进入项目」实际链接的是 `/projects/${id}`，从未接到过 `/project`——
 * 与已修过的 `/studio/interview`→`/itv`、`/studio/prototype`→`/canvas` 同一类漂移。
 * 处置：本工作台迁到 `/projects/[projectId]`（唯一落点），按 `params.projectId` 接收
 * `projectId`/`projectName`；Layout A 的工作面清单折入「概览」tab（见 `tab-overview.tsx`
 * `PROJECT_SURFACES`），不静默丢弃「现场大屏尚未建」这条诚实信息。静态 `/project` 退役为
 * `redirect("/projects")` 桩。A-0 本身仍是设计签核材料里登记的待裁决项，这次处置是
 * issue #317（人类直接拍板）的落地，不是 agent 自行改签核状态。
 *
 * 复用已确认的三栏骨架 AppShell（图标栏 + 组织切换顶栏）；工作台自身提供第二级
 * 项目头（‹全部项目 + 项目名 + 三类人 + Facilitator(AI)）、视角切换器、主标签、视角说明条。
 *
 * ⚠ 视角切换器是**预览手段，不是权限实现**：真实两层交集鉴权在服务端 NestJS Guard + RLS。
 *   `?as=` 只改本地展示（且四视角真的改变界面——观察者看到的显著更少）。
 * ⚠ 组织停用（`?orgState=disabled`）时全项目只读：显示只读原因条，不隐藏内容（uc-00-1 V12）。
 */
export function ProjectWorkbench({
  identity, uiState, tab, view, sub, evidenceId, orgDisabled = false, qs, projectId, defaultTab = false,
}: {
  /**
   * issue #1316：不再由页面层拼一份 mock 身份——省略时 `AppShell` 落到
   * `SessionProvider` 解析出的真实会话身份（同 `/projects` 列表页的路径）。
   * 只有 `ui-preview/project-v2/` 之类的原型/签核材料路由才该显式传一个假身份。
   */
  identity?: Identity;
  uiState: UiState;
  tab: ProjectTab;
  defaultTab?: boolean;
  view: ProjectRole;
  sub: string | null;
  evidenceId?: string;
  orgDisabled?: boolean;
  qs: { org?: string };
  /**
   * 真实项目标识（F317：路由从静态 `/project` 迁到 `/projects/[projectId]` 后，
   * 由页面层传入 `params.projectId`）。用于跳转「工作面」子屏（canvas/files）、
   * 以及（F353）拉取真实项目基本信息。虚构的项目头（`PROJECT_HEADER`：组织名、时长、
   * 分组数、引导师、项目经理、参与者数、AI Facilitator）已随 `lib/mock/project.ts` 删除，
   * 页头只显示真实项目信息，拿不到就如实说明。
   */
  projectId?: string;
}) {
  const { locale, t } = useI18n();
  const tRef = React.useRef(t);
  tRef.current = t;
  const canWrite = ROLE_CAN_WRITE[view] && !orgDisabled;
  const stageControl = ROLE_STAGE_CONTROL[view] && !orgDisabled;
  const isObserver = view === "observer";

  /**
   * F353 —— 真实项目基本信息（id/name/kind/status/readOnlyReason）。
   *
   * 需要 `orgId` 才能查（`listProjects` 的列表投影带 `readOnlyReason`/`tags`，概览没有）。
   * 没有 `qs.org` 或没登录时保持 `null`。
   * ⚠ 项目中枢 R1 起页头**不再**依赖它：名称 / 类型 / 状态优先取自下方的 `liveOverview`
   *   （不需要 `?org=`），这里只是带 `?org=` 进来时的补充投影（供概览 tab 的基本信息块）。
   */
  const [liveProject, setLiveProject] = React.useState<ProjectListItem | null>(null);
  const [liveLoading, setLiveLoading] = React.useState(false);
  const [liveError, setLiveError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!projectId || !qs.org) {
      setLiveProject(null);
      setLiveError(null);
      return;
    }
    const token = getStoredSessionToken();
    if (!token) {
      setLiveProject(null);
      setLiveError(null);
      return;
    }
    let cancelled = false;
    setLiveLoading(true);
    setLiveError(null);
    findProject(qs.org, projectId)
      .then((p) => {
        if (!cancelled) setLiveProject(p);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setLiveError(e instanceof ApiError ? e.reasonCode ?? `HTTP ${e.status}` : e instanceof Error ? e.message : tRef.current("projBilingual.unknownError"));
        }
      })
      .finally(() => {
        if (!cancelled) setLiveLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, qs.org]);

  /**
   * F362 —— 概览 tab 专用的真实 overview（`currentAgendaSegment`/`roleCounts`/
   * `backflow`/`blueprint`）。不需要 `qs.org`（`getProjectOverview` 的 `orgId` 在服务端
   * 取自 principal）。项目中枢 R1 起**所有 tab 都拉**：它同时是页头的项目名 / 类型 / 状态
   * 来源，也是「你在不在这个项目里」的服务端判定（403 ⇒ 下方 `accessDenied`）。
   *
   * ⚠ F964：拉取范围扩大到「成果沉淀」tab 一起共用——`tab-results.tsx`「成果去向」区
   *   需要的正是同一份 `backflow` 白名单字段（uc-00-2 V1，coverage.md 逐字点名它是
   *   「成果沉淀 · 成果去向区」的前端消费点），不重新声明第二次拉取。
   */
  const [liveOverview, setLiveOverview] = React.useState<ProjectOverview | null>(null);
  const [liveOverviewLoading, setLiveOverviewLoading] = React.useState(false);
  const [liveOverviewError, setLiveOverviewError] = React.useState<string | null>(null);
  /**
   * 首次 overview 请求是否已落定（成功 / 失败 / 没有会话可发）。种类（`kind`）来自它：落定前种类未知，
   * 工作台按工作坊渲染 tab 条；但**工作坊专属 tab 的内容**要等它落定再挂——否则通用项目上的 `?tab=todo`
   * 会先挂 `TabTodo`，打出一次工作坊看板请求（`GET /tasks` → 403 NO_PROJECT_ROLE），随后才落回概览。
   */
  const [overviewSettled, setOverviewSettled] = React.useState(false);
  const [overviewReloadKey, setOverviewReloadKey] = React.useState(0);

  React.useEffect(() => {
    if (!projectId) {
      setLiveOverview(null);
      setLiveOverviewError(null);
      setOverviewSettled(true);
      return;
    }
    const token = getStoredSessionToken();
    if (!token) {
      setLiveOverview(null);
      setLiveOverviewError(null);
      setOverviewSettled(true);
      return;
    }
    let cancelled = false;
    setLiveOverviewLoading(true);
    setOverviewSettled(false);
    setLiveOverviewError(null);
    getProjectOverview(projectId)
      .then((o) => {
        if (!cancelled) setLiveOverview(o);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setLiveOverviewError(e instanceof ApiError ? e.reasonCode ?? `HTTP ${e.status}` : e instanceof Error ? e.message : tRef.current("projBilingual.unknownError"));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLiveOverviewLoading(false);
          setOverviewSettled(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, overviewReloadKey]);

  /**
   * 项目中枢 R1 —— 项目是必须受邀才能进的容器：`getProjectOverview` 在服务端按
   * `project_memberships` 判定，非成员得到 `NO_PROJECT_ROLE`（组织管理员未提升为超管
   * 得到 `ADMIN_NOT_SUPERUSER`）。这两种 403 不是故障，是访问范围——此时整个工作台
   * 主体换成「需要邀请」面板，不渲染任何 tab 内容（各 tab 自己的请求也会被拒，
   * 但逐个 tab 各显示一条 403 文案，用户读不出「你不在这个项目里」这件事）。
   */
  const accessDenied =
    liveOverviewError === "NO_PROJECT_ROLE" || liveOverviewError === "ADMIN_NOT_SUPERUSER";

  /**
   * 页头的项目名/类型/状态：优先用 `getProjectOverview`（不依赖 `?org=`，服务端按
   * principal 取 org），其次才是带 `?org=` 时的 `findProject`。两者字段同源
   * （`projects` 表同一行），这里只是取「先到的那份」。
   */
  const headerProject: { name: string; kind: ProjectListItem["kind"]; status: ProjectListItem["status"] } | null =
    liveOverview ? { name: liveOverview.name, kind: liveOverview.kind, status: liveOverview.status } : liveProject;

  /**
   * #4615：每种容器一份显式的 tab 清单（工作坊 7 个；通用项目 概览 / 内容 / 大脑 / 成果 / 设置），
   * 唯一事实源是 `lib/project-workbench.ts` 的 `TAB_DEFS_BY_KIND`；另一种容器的 tab 键经别名表映射
   * （通用项目的 `?tab=research&sub=…` ⇒ 内容 / 大脑），映射不到落回概览。
   * 种类未知（还没读到）时按工作坊渲染，同设置页的处置。
   */
  useBrowserTitle(headerProject?.name);
  const projectKind = headerProject?.kind ?? null;
  const consultingRoom = projectKind === "general" && (projectId === NINGYUE_CONSULTING_PROJECT || projectId === CHENGHAI_CONSULTING_PROJECT);
  const standardTabs = localizedProjectTabs(projectKind, locale);
  const tabDefs = consultingRoom
    ? [{ key: "growth" as const, label: t("projBilingual.consultingRoom") }, ...standardTabs.filter((item) => item.key !== "growth")]
    : standardTabs;
  const shownTab = resolveTabForKind(consultingRoom && defaultTab && !sub ? "growth" : tab, projectKind, sub);
  /** 种类未落定时不挂通用项目没有的 tab 内容（见 `overviewSettled` 注释）。 */
  /**
   * #4743：四个工作坊角色名（引导师/组长/组员/观察者）只属于工作坊——通用项目里不出视角切换器、
   * 角色说明条、角色专属按钮。种类未落定前也先不画（免得通用项目先闪一下再消失）；落定后仍未知
   * （读不到 overview）按工作坊渲染，同上面 tab 清单的处置。
   */
  /**
   * UIUX R4：overview 读取**失败**（网络 / 5xx）且种类未知时，不能假装是工作坊——此前会掉进工作坊壳
   * （视角切换器、「引导师视角」、研究洞察 / 现场协作等 tab），通用项目的一次偶发故障看起来像换了个产品。
   * 这时只给一个说清楚的失败面板 + 重试；访问受限（403）走上面的 `accessDenied`，不在此列。
   */
  const loadFailed = projectKind === null && liveOverviewError !== null && !accessDenied;
  const showWorkshopRoles = !loadFailed && (projectKind === "workshop" || (projectKind === null && overviewSettled));
  // UIUX R4：种类落定前所有 tab 都先给骨架——此前通用 tab（概览 / 内容 / 大脑…）会先闪出工作坊概览
  // 的占位卡（「当前没有进行中的环节」「真实数据 / 请先登录」），再整页换成通用概览。
  const kindPending = projectKind === null && !overviewSettled;
  /** 各 tab 专属拉取用的 tab：种类未落定时不为工作坊专属 tab 发请求（同上，通用项目会 403）。 */
  const fetchTab: ProjectTab | null = kindPending ? null : shownTab;

  /**
   * #853 —— 项目筹备 tab 专用的真实议程环节列表（`GET /workshops/:workshopId/
   * agenda-segments`，F853 补的 `listAgendaSegments`）。同 F362 那次 `liveOverview`
   * 的取法：只在「筹备」tab 激活时拉取，不需要 `qs.org`（`orgId` 服务端取自
   * principal）。`refreshSegments` 单独导出给 `TabPrep`：新建一条环节成功后**重新
   * 打一次这个真实 GET**，不在本地把新行 append 进 state——那是本仓一贯的纪律
   * （同 `template-apply-dialog.tsx` 对 `onApplied` 的注释）。
   */
  const [liveSegments, setLiveSegments] = React.useState<ListAgendaSegmentsOut | null>(null);
  const [liveSegmentsLoading, setLiveSegmentsLoading] = React.useState(false);
  const [liveSegmentsError, setLiveSegmentsError] = React.useState<string | null>(null);

  const refreshSegments = React.useCallback(() => {
    if (!projectId) return;
    if (!getStoredSessionToken()) return;
    setLiveSegmentsLoading(true);
    setLiveSegmentsError(null);
    listAgendaSegments(projectId)
      .then((rows) => setLiveSegments(rows))
      .catch((e: unknown) => {
        setLiveSegmentsError(e instanceof ApiError ? e.reasonCode ?? `HTTP ${e.status}` : e instanceof Error ? e.message : tRef.current("projBilingual.unknownError"));
      })
      .finally(() => setLiveSegmentsLoading(false));
  }, [projectId]);

  React.useEffect(() => {
    // F963：现场协作主持台状态条同一份真实数据（当前进行中环节），同「筹备」tab
    // 共用一次拉取，不重复声明第二份 state。
    if (!projectId || (fetchTab !== "prep" && fetchTab !== "live")) {
      setLiveSegments(null);
      setLiveSegmentsError(null);
      return;
    }
    if (!getStoredSessionToken()) {
      setLiveSegments(null);
      setLiveSegmentsError(null);
      return;
    }
    refreshSegments();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refreshSegments 只依赖 projectId，随它一起重建
  }, [projectId, fetchTab]);

  /**
   * F950（2026-08-16 delta）—— 项目筹备 tab 的定题/分组，与上面 `liveSegments` 同一套
   * 取法：只在「筹备」/「现场协作」两个 tab 激活时拉取（F01/phase-10：现场协作 tab
   * 的视角切换器需要真实分组列表，不新建第二条取分组的路径，同一份状态两个 tab 共用）；
   * `refreshTopic`/`refreshGrouping` 单独导出给 `TabPrep`，保存成功后重新打一次真实
   * GET，不在本地拼接乐观更新的值。
   */
  const [liveTopic, setLiveTopic] = React.useState<ProjectTopicOut | null>(null);
  const [liveTopicLoading, setLiveTopicLoading] = React.useState(false);
  const [liveTopicError, setLiveTopicError] = React.useState<string | null>(null);

  const refreshTopic = React.useCallback(() => {
    if (!projectId) return;
    if (!getStoredSessionToken()) return;
    setLiveTopicLoading(true);
    setLiveTopicError(null);
    getProjectTopic(projectId)
      .then((row) => setLiveTopic(row))
      .catch((e: unknown) => {
        setLiveTopicError(e instanceof ApiError ? e.reasonCode ?? `HTTP ${e.status}` : e instanceof Error ? e.message : tRef.current("projBilingual.unknownError"));
      })
      .finally(() => setLiveTopicLoading(false));
  }, [projectId]);

  const [liveGrouping, setLiveGrouping] = React.useState<ProjectGroupingOut | null>(null);
  const [liveGroupingLoading, setLiveGroupingLoading] = React.useState(false);
  const [liveGroupingError, setLiveGroupingError] = React.useState<string | null>(null);

  const refreshGrouping = React.useCallback(() => {
    if (!projectId) return;
    if (!getStoredSessionToken()) return;
    setLiveGroupingLoading(true);
    setLiveGroupingError(null);
    getProjectGrouping(projectId)
      .then((row) => setLiveGrouping(row))
      .catch((e: unknown) => {
        setLiveGroupingError(e instanceof ApiError ? e.reasonCode ?? `HTTP ${e.status}` : e instanceof Error ? e.message : tRef.current("projBilingual.unknownError"));
      })
      .finally(() => setLiveGroupingLoading(false));
  }, [projectId]);

  /**
   * F02（phase-10 viewer-role 束）—— `tab-live.tsx` 视角切换器的服务端权威数据源。
   * **不复用** `liveGrouping`（那份数据服务 `tab-prep.tsx` 的全量分组视图，见
   * `get-project-grouping.ts` 头注）；这里打独立端点 `getViewerOptions`，只在
   * `shownTab === "live"` 时拉取。
   */
  const [liveViewerOptions, setLiveViewerOptions] = React.useState<ViewerOptionsOut | null>(null);

  React.useEffect(() => {
    if (!projectId || fetchTab !== "live" || !getStoredSessionToken()) {
      setLiveViewerOptions(null);
      return;
    }
    let live = true;
    getViewerOptions(projectId)
      .then((out) => { if (live) setLiveViewerOptions(out); })
      .catch(() => { if (live) setLiveViewerOptions(null); });
    return () => { live = false; };
  }, [projectId, fetchTab]);

  React.useEffect(() => {
    const needsGrouping = fetchTab === "prep" || fetchTab === "live";
    if (!projectId || !needsGrouping || !getStoredSessionToken()) {
      setLiveGrouping(null);
      setLiveGroupingError(null);
    } else {
      refreshGrouping();
    }
    if (!projectId || fetchTab !== "prep" || !getStoredSessionToken()) {
      setLiveTopic(null);
      setLiveTopicError(null);
      return;
    }
    refreshTopic();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 两者只依赖 projectId/tab，随它们一起重建
  }, [projectId, fetchTab]);

  /**
   * F05（phase-10 group-checkin 束）—— 「分组与签到」聚合视图的真实数据源，只在
   * `live` tab 拉取（同 `liveSegments`/`liveGrouping` 只在需要的 tab 才发请求的既有纪律，
   * 不要为不可见的 tab 打空转请求）。角色投影已经在服务端完成（组长只见本组），
   * 前端只管渲染服务端给的 `groups`，不重复判一次「你能看到几组」。
   */
  const [liveCheckin, setLiveCheckin] = React.useState<CheckinBoardOut | null>(null);
  const [liveCheckinLoading, setLiveCheckinLoading] = React.useState(false);
  const [liveCheckinError, setLiveCheckinError] = React.useState<string | null>(null);

  const refreshCheckin = React.useCallback(() => {
    if (!projectId) return;
    if (!getStoredSessionToken()) return;
    setLiveCheckinLoading(true);
    setLiveCheckinError(null);
    getCheckinBoard(projectId)
      .then((row) => setLiveCheckin(row))
      .catch((e: unknown) => {
        setLiveCheckinError(e instanceof ApiError ? e.reasonCode ?? `HTTP ${e.status}` : e instanceof Error ? e.message : tRef.current("projBilingual.unknownError"));
      })
      .finally(() => setLiveCheckinLoading(false));
  }, [projectId]);

  React.useEffect(() => {
    if (!projectId || fetchTab !== "live" || !getStoredSessionToken()) {
      setLiveCheckin(null);
      setLiveCheckinError(null);
      return;
    }
    refreshCheckin();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只依赖 projectId/tab，随它们一起重建
  }, [projectId, fetchTab]);

  /**
   * F964 —— 「成果沉淀 · 审计与反馈」区的真实 `queryProvenance`，按
   * `targetKind:"project"` + `targetId:projectId` 收窄到本项目（`live-provenance.ts`
   * 头注）。同 `findProject` 一样需要 `qs.org`——契约的 `queryProvenance.in.orgId`
   * 是必填字段，服务端不会替这条读路径从 principal 推断组织；没有 `?org=` 或未登录时
   * 保持 `null`，`TabResults` 据此显示诚实的「暂无真实数据」而不是空转（同 F353 纪律）。
   */
  // 审计只读本项目的事件，链接没带 `?org=`（直接输入 / 收藏 / 邀请落地后跳转）时用当前会话所在的组织，
  // 不再把它误报成「没登录」。项目基本信息（findProject）仍只认 `?org=`：不带时不发那次请求，避免非成员 403。
  const sessionOrg = useOptionalSession()?.session?.currentOrgId;
  const queryOrg = qs.org ?? sessionOrg;
  const [liveAudit, setLiveAudit] = React.useState<QueryProvenanceOut | null>(null);
  const [liveAuditLoading, setLiveAuditLoading] = React.useState(false);
  const [liveAuditError, setLiveAuditError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!projectId || shownTab !== "results" || !queryOrg) {
      setLiveAudit(null);
      setLiveAuditError(null);
      return;
    }
    const token = getStoredSessionToken();
    if (!token) {
      setLiveAudit(null);
      setLiveAuditError(null);
      return;
    }
    let cancelled = false;
    setLiveAuditLoading(true);
    setLiveAuditError(null);
    queryProvenance(queryOrg, 50, { targetKind: "project", targetId: projectId })
      .then((out) => {
        if (!cancelled) setLiveAudit(out);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setLiveAuditError(e instanceof ApiError ? e.reasonCode ?? `HTTP ${e.status}` : e instanceof Error ? e.message : tRef.current("projBilingual.unknownError"));
        }
      })
      .finally(() => {
        if (!cancelled) setLiveAuditLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, shownTab, queryOrg]);

  const href = (o: Partial<{ tab: string; as: string; state: string; sub: string }>) => {
    const p = new URLSearchParams();
    if (qs.org) p.set("org", qs.org);
    if (orgDisabled) p.set("orgState", "disabled");
    const t = o.tab ?? shownTab; if (t && (t !== "overview" || consultingRoom)) p.set("tab", t);
    const as = o.as ?? view; if (as) p.set("as", as);
    const st = o.state ?? uiState; if (st && st !== "default") p.set("state", st);
    const sb = "sub" in o ? o.sub : sub; if (sb) p.set("sub", sb);
    const s = p.toString();
    return s ? `?${s}` : "?";
  };

  // 通用项目的「成果」等 tab 没有分页可切：此前仍画出工作坊的「洞察报告 / 结论与决策 / 产出物 / 行动项」
  // 子导航，点哪个都还是同一页——假导航。只有工作坊（各子页真的不同）才出子导航。
  const subNav = accessDenied || projectKind === "general" ? undefined : localizedProjectSubNav(shownTab, locale);

  return (
    // hideRoleSwitcher：工作台自带四视角切换器（project-role-switcher），顶栏让位不再出第二套
    <AppShell identity={identity} previewRole={null} hideRoleSwitcher>
      <div className="flex h-full min-h-0 flex-col bg-card" data-testid="project-workbench">
        {/* ── 项目头 ─────────────────────────────────────────── */}
        <div className={showWorkshopRoles ? "shrink-0 border-b border-border px-6 pt-4" : "shrink-0 border-b border-border px-4 pt-3 sm:px-6 sm:pt-4"}>
         {/* 通用项目：头部与正文同一列宽（max-w-5xl），不再头左贴边、正文居中两套对齐；工作坊保持全宽 */}
         <div className={showWorkshopRoles ? undefined : "mx-auto w-full max-w-5xl sm:px-6"}>
          <div className="mb-3.5 flex flex-wrap items-start gap-3">
            <Button asChild size="sm" variant="outline" data-testid="project-back-to-list">
              <Link href="/projects"><ChevronLeft aria-hidden className="h-3.5 w-3.5" />{t("projectWorkbench.back")}</Link>
            </Button>
            <div className="min-w-0 basis-full sm:flex-1">
              <h1 className={showWorkshopRoles ? "break-words text-14 font-medium" : "break-words text-20 font-semibold leading-tight tracking-tight"} data-testid="project-title">
                {headerProject?.name ?? (liveOverviewLoading || liveLoading ? t("projectWorkbench.loading") : accessDenied ? t("projectWorkbench.inviteTitle") : t("projectWorkbench.unavailableTitle"))}
              </h1>
              {headerProject && (
                <div className="mt-1 flex flex-wrap items-center gap-2" data-testid="project-header-meta">
                  <Badge tone="outline">{t(`projects.kind.${headerProject.kind}`)}</Badge>
                  <Badge tone="outline">{t(`projects.status.${headerProject.status}`)}</Badge>
                </div>
              )}
            </div>

            {showWorkshopRoles && (
              <>
            {/* 视角切换器（四档）—— 预览手段，生产不可达在 page 层控制 */}
            <div
              data-testid="project-role-switcher"
              className="flex min-w-0 max-w-full flex-wrap items-center gap-0.5 rounded-lg border border-border-subtle bg-panel p-1"
            >
              <span className="px-1.5 font-mono text-9 uppercase tracking-wider text-muted-foreground">{t("projectWorkbench.view")}</span>
              {PROJECT_ROLES.map((r) => (
                <Button key={r} asChild size="xs" variant={r === view ? "primary" : "ghost"} className="transition-colors" data-testid={`project-role-${r}`}>
                  <a href={href({ as: r })}>{t(`projectWorkbench.role.${r}`)}</a>
                </Button>
              ))}
            </div>

            {/* 角色相关动作（组长/组员有；观察者无——只读；组织停用时也隐藏） */}
            {view === "groupLead" && canWrite && (
              <Button size="sm" variant="primary" data-testid="project-submit-group">{t("projectWorkbench.submitGroup")}</Button>
            )}
            {view === "member" && canWrite && (
              <Button size="sm" variant="outline" data-testid="project-raise-hand">{t("projectWorkbench.raiseHand")}</Button>
            )}
              </>
            )}
          </div>

          {/* ── 主标签 ─────────────────────────────────────── */}
          {loadFailed || (projectKind === null && !overviewSettled) ? (
            <div className="flex h-9 items-center gap-4" data-testid="project-tabs-skeleton" aria-hidden>
              {loadFailed ? null : [0, 1, 2, 3].map((i) => <span key={i} className="h-3 w-10 animate-pulse rounded bg-muted" />)}
            </div>
          ) : (
          <nav className="flex gap-1 overflow-x-auto" data-testid="project-tabs" aria-label={t("projectWorkbench.tabs")}>
            {tabDefs.map((t) => {
              const active = t.key === shownTab;
              return (
                // next/link：同页切 tab 走客户端导航（保留会话 / overview 等已拉取的状态）；
                // 此前是裸 <a>，每次切 tab 都整页重载、重新确认登录、重拉概览（实测 2~4 秒）
                <Link
                  key={t.key}
                  href={href({ tab: t.key, sub: undefined })}
                  scroll={false}
                  data-testid={`project-tab-${t.key}`}
                  aria-current={active ? "page" : undefined}
                  className={[
                    "flex h-9 shrink-0 items-center gap-1.5 border-b-2 px-3 text-13 font-medium transition-colors",
                    active ? "border-primary text-background-foreground" : "border-transparent text-muted-foreground hover:text-background-foreground",
                    t.key === "settings" ? "ml-2" : "",
                  ].join(" ")}
                >
                  {t.label}
                </Link>
              );
            })}
          </nav>
          )}
         </div>

          {/* ── 视角说明条（仅工作坊） ───────────────────────── */}
          {showWorkshopRoles && (
          <div
            data-testid="project-role-scope-note"
            className="-mx-6 mt-0 flex flex-wrap items-center gap-2.5 border-t border-border bg-panel px-6 py-2"
          >
            <Badge tone={ROLE_BADGE_TONE[view]} data-testid="project-role-badge">{t("projectWorkbench.roleView", { role: t(`projectWorkbench.role.${view}`) })}</Badge>
            <span data-testid="project-scope-description" className="order-last min-w-0 basis-full text-11 leading-relaxed text-muted-foreground md:order-none md:basis-0 md:flex-1">{t(`projectWorkbench.note.${view}`)}</span>
            {canWrite
              ? <span className="shrink-0 font-mono text-9 text-success" data-testid="project-scope-can-write">{t("projectWorkbench.canWrite")}</span>
              : <span className="shrink-0 font-mono text-9 text-muted-foreground" data-testid="project-scope-readonly">{t("projectWorkbench.readOnly")}</span>}
            {stageControl && <span className="shrink-0 font-mono text-9 text-primary" data-testid="project-scope-stage-control">{t("projectWorkbench.stageControl")}</span>}
          </div>
          )}
        </div>

        {/* ── 预览调试条（仅 dev） ───────────────────────────── */}
        {(!projectId || identity) && <PreviewBar href={href} uiState={uiState} tab={tab} tabDefs={tabDefs} view={view} orgDisabled={orgDisabled} qs={qs} />}

        {/* ── 主体：可选左子导航 + 内容 ─────────────────────── */}
        <div className="flex min-h-0 flex-1">
          {subNav && (
            <aside className="hidden w-48 shrink-0 flex-col gap-0.5 border-r border-border bg-panel p-3 md:flex" data-testid="project-sub-nav">
              <span className="px-2 pb-2 text-10 font-medium uppercase tracking-wide text-muted-foreground">{subNav.section}</span>
              {subNav.items.map((it, i) => {
                const active = sub ? sub === it.key : i === 0;
                return (
                  <Link
                    key={it.key}
                    href={href({ sub: it.key })}
                    scroll={false}
                    data-testid={`project-subnav-${it.key}`}
                    aria-current={active ? "true" : undefined}
                    className={[
                      "flex items-center gap-2 rounded-md px-2.5 py-2 text-12 transition-colors",
                      active ? "bg-card font-medium text-background-foreground shadow-sm" : "text-muted-foreground hover:bg-muted",
                    ].join(" ")}
                  >
                    <span className="min-w-0 flex-1 truncate">{it.label}</span>
                  </Link>
                );
              })}
            </aside>
          )}

          {/* 外层 AppShell 已经有唯一的 <main>；这里再用 <main> 会造成嵌套 / 重复地标，读屏软件读不清 */}
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto" data-testid="project-main">
            {orgDisabled && (
              <div className="p-6 pb-0">
                <OrgDisabledBanner title={t("projectWorkbench.org.title")} reason={t("projectWorkbench.org.reason")} hint={t("projectWorkbench.org.hint")} />
              </div>
            )}
            {accessDenied ? (
              <ProjectAccessDenied code={liveOverviewError ?? ""} projectId={projectId ?? ""} />
            ) : loadFailed ? (
              <ProjectLoadFailed code={liveOverviewError ?? ""} busy={liveOverviewLoading} onRetry={() => setOverviewReloadKey((k) => k + 1)} />
            ) : (
            <StateShell
              state={uiState}
              className={showWorkshopRoles ? "p-6" : "p-0 sm:p-6"}
              emptyHint={t("projectWorkbench.empty", { tab: t(`projectWorkbench.tab.${projectKind ?? "workshop"}.${shownTab}`) })}
              errors={{ [t("projectWorkbench.publicationField")]: t("projectWorkbench.requiresVersion") }}
              depFailure={{ what: t("projectWorkbench.dependency") }}
              denial={{
                layer: "project",
                reason: isObserver
                  ? t("projectWorkbench.observerDenied")
                  : t("projectWorkbench.roleDenied"),
              }}
              successMessage={t("projectWorkbench.published")}
            >
              {kindPending ? (
                <div className="flex flex-col gap-3" data-testid="project-tab-kind-pending" role="status" aria-label={t("projectWorkbench.loadingAria")}>
                  <span className="h-20 animate-pulse rounded-lg bg-muted" />
                  <span className="h-32 animate-pulse rounded-lg bg-muted" />
                  <span className="h-24 animate-pulse rounded-lg bg-muted" />
                </div>
              ) : renderTab(
                shownTab, projectKind, (t, sb) => href({ tab: t, sub: sb }), view, sub, evidenceId, orgDisabled, projectId ?? "",
                liveProject, liveLoading, liveError,
                liveOverview, liveOverviewLoading, liveOverviewError,
                liveSegments, liveSegmentsLoading, liveSegmentsError, refreshSegments,
                liveTopic, liveTopicLoading, liveTopicError, refreshTopic,
                liveGrouping, liveGroupingLoading, liveGroupingError, refreshGrouping,
                liveViewerOptions,
                liveCheckin, liveCheckinLoading, liveCheckinError,
                liveAudit, liveAuditLoading, liveAuditError,
                () => setOverviewReloadKey(k => k + 1),
              )}
            </StateShell>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

/** overview 读取失败（非 403）：说清楚发生了什么、能怎么办；原始码只作小字附注。 */
function ProjectLoadFailed({ code, busy, onRetry }: { code: string; busy: boolean; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-3 p-6" data-testid="project-load-failed" role="alert">
      <h2 className="text-16 font-semibold">{t("projectWorkbench.loadFailedTitle")}</h2>
      <p className="text-12 leading-relaxed text-muted-foreground">
        {t("projectWorkbench.loadFailedHint")}
      </p>
      <p className="font-mono text-11 text-muted-foreground">{code}</p>
      <div className="flex gap-2">
        <Button size="sm" variant="primary" disabled={busy} onClick={onRetry} data-testid="project-load-failed-retry">
          {busy ? t("projectWorkbench.retrying") : t("projectWorkbench.retry")}
        </Button>
        <Button asChild size="sm" variant="outline" data-testid="project-load-failed-back">
          <a href="/projects">{t("projectWorkbench.backList")}</a>
        </Button>
      </div>
    </div>
  );
}

/**
 * 非成员打开项目：说清楚「这是受邀才能进的容器」，给出下一步（找项目负责人邀请），
 * 不渲染任何 tab 内容。两种 403 分别说明（项目层 / 组织层），原始码保留在文案末尾。
 */
function ProjectAccessDenied({ code, projectId }: { code: string; projectId: string }) {
  const { t } = useI18n();
  const projectLayer = code === "NO_PROJECT_ROLE";
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-3 p-6" data-testid="project-access-denied" data-reason={code}>
      <h2 className="text-16 font-semibold">{t("projectWorkbench.accessTitle")}</h2>
      <p className="text-12 leading-relaxed text-muted-foreground">
        {projectLayer
          ? t("projectWorkbench.projectDenied")
          : t("projectWorkbench.orgDenied")}
      </p>
      <p className="font-mono text-10 text-muted-foreground">
        {t("projectWorkbench.projectCode", { id: projectId, code })}
      </p>
      <div>
        <Button asChild size="sm" variant="outline" data-testid="project-access-denied-back">
          <a href="/projects">{t("projectWorkbench.backMine")}</a>
        </Button>
      </div>
    </div>
  );
}

function renderTab(
  tab: ProjectTab,
  projectKind: ProjectContainerKind | null,
  tabHref: (tab: string, sub?: string) => string,
  view: ProjectRole,
  sub: string | null,
  evidenceId: string | undefined,
  orgDisabled: boolean,
  projectId: string,
  liveProject: ProjectListItem | null,
  liveLoading: boolean,
  liveError: string | null,
  liveOverview: ProjectOverview | null,
  liveOverviewLoading: boolean,
  liveOverviewError: string | null,
  liveSegments: ListAgendaSegmentsOut | null,
  liveSegmentsLoading: boolean,
  liveSegmentsError: string | null,
  refreshSegments: () => void,
  liveTopic: ProjectTopicOut | null,
  liveTopicLoading: boolean,
  liveTopicError: string | null,
  refreshTopic: () => void,
  liveGrouping: ProjectGroupingOut | null,
  liveGroupingLoading: boolean,
  liveGroupingError: string | null,
  refreshGrouping: () => void,
  liveViewerOptions: ViewerOptionsOut | null,
  liveCheckin: CheckinBoardOut | null,
  liveCheckinLoading: boolean,
  liveCheckinError: string | null,
  liveAudit: QueryProvenanceOut | null,
  liveAuditLoading: boolean,
  liveAuditError: string | null,
  refreshOverview: () => void,
) {
  switch (tab) {
    case "overview":
      if (projectKind === "general") {
        return <TabGeneralOverview projectId={projectId} liveOverview={liveOverview} tabHref={tabHref} />;
      }
      return (
        <TabOverview
          view={view}
          readOnly={orgDisabled}
          projectId={projectId}
          liveProject={liveProject}
          liveLoading={liveLoading}
          liveError={liveError}
          liveOverview={liveOverview}
          liveOverviewLoading={liveOverviewLoading}
          liveOverviewError={liveOverviewError}
        />
      );
    case "growth":
      if (projectId === CHENGHAI_CONSULTING_PROJECT && projectKind === "general" && (!sub || isChenghaiConsultingStep(sub))) {
        return <ChenghaiConsultingRoom key={projectId} projectId={projectId} sub={sub} tabHref={tabHref} />;
      }
      if (projectId === NINGYUE_CONSULTING_PROJECT && projectKind === "general" && !sub) {
        return <NingyueConsultingRoom projectId={projectId} tabHref={tabHref} />;
      }
      return (
        <ProjectGrowthWorkbench
          key={projectId}
          projectId={projectId}
          tabHref={tabHref}
          {...growthView(sub)}
          readOnly={orgDisabled || (liveOverview?.status ?? liveProject?.status) !== "active"}
          hasResults={(liveOverview?.backflow.length ?? 0) > 0}
        />
      );
    case "content": return <ProjectContent projectId={projectId} canWrite={ROLE_CAN_WRITE[view] && !orgDisabled} sub={sub} />;
    case "brain": return <TabBrain projectId={projectId} evidenceId={evidenceId} canAdopt={ROLE_CAN_WRITE[view] && !orgDisabled} />;
    case "research": return <TabResearch view={view} readOnly={orgDisabled} sub={sub} projectId={projectId} evidenceId={evidenceId} />;
    case "prep":
      return (
        <TabPrep
          view={view}
          readOnly={orgDisabled}
          projectId={projectId}
          liveProject={liveProject}
          liveSegments={liveSegments}
          liveSegmentsLoading={liveSegmentsLoading}
          liveSegmentsError={liveSegmentsError}
          onSegmentCreated={refreshSegments}
          liveTopic={liveTopic}
          liveTopicLoading={liveTopicLoading}
          liveTopicError={liveTopicError}
          onTopicSaved={refreshTopic}
          liveGrouping={liveGrouping}
          liveGroupingLoading={liveGroupingLoading}
          liveGroupingError={liveGroupingError}
          onGroupingSaved={refreshGrouping}
        />
      );
    case "live":
      return (
        <TabLive
          view={view}
          readOnly={orgDisabled}
          liveSegments={liveSegments}
          liveSegmentsLoading={liveSegmentsLoading}
          liveSegmentsError={liveSegmentsError}
          liveGrouping={liveGrouping}
          liveGroupingLoading={liveGroupingLoading}
          liveGroupingError={liveGroupingError}
          viewerOptions={liveViewerOptions}
          liveCheckin={liveCheckin}
          liveCheckinLoading={liveCheckinLoading}
          liveCheckinError={liveCheckinError}
          onAdvanced={refreshSegments}
        />
      );
    case "results": {
      const consultingProject = projectKind === "general";
      if (consultingProject && sub && isDeliveryReviewSub(sub)) {
        return (
          <ProjectDeliveryReview
            sub={sub}
            tabHref={tabHref}
            overview={liveOverview?.projectId === projectId ? liveOverview : null}
            loading={liveOverviewLoading}
            unavailable={Boolean(liveOverviewError)}
            readOnly={orgDisabled}
            refreshOverview={refreshOverview}
          />
        );
      }
      return (
        <TabResults
          deliveryHref={consultingProject ? tabHref("results", deliveryOverviewSub) : undefined}
          view={view}
          readOnly={orgDisabled}
          liveOverview={liveOverview}
          liveOverviewLoading={liveOverviewLoading}
          liveOverviewError={liveOverviewError}
          liveAudit={liveAudit}
          liveAuditLoading={liveAuditLoading}
          liveAuditError={liveAuditError}
        />
      );
    }
    case "todo": return <TabTodo view={view} readOnly={orgDisabled} projectId={projectId} />;
    case "settings":
      // B3-T5：容器种类决定成员面板走哪组契约（`/members` vs `/collaborators`），取「先到的那份」同页头。
      return <TabSettings view={view} readOnly={orgDisabled} projectId={projectId} projectKind={liveOverview?.kind ?? liveProject?.kind ?? null} />;
  }
}

/** 仅开发/预览环境的调试切换条（生产构建不渲染，UC-0.4 R9 / R12 V8）*/
function PreviewBar({
  href, uiState, tab, tabDefs, view, orgDisabled, qs,
}: {
  href: (o: Partial<{ tab: string; as: string; state: string; sub: string }>) => string;
  uiState: UiState;
  tab: ProjectTab;
  tabDefs: ReadonlyArray<{ key: ProjectTab; label: string }>;
  view: ProjectRole;
  orgDisabled: boolean;
  qs: { org?: string };
}) {
  const { t } = useI18n();
  if (process.env.NODE_ENV === "production") return null;
  // 组织停用开关：拼一个反转 orgState 的链接
  const toggleOrgHref = (() => {
    const p = new URLSearchParams();
    if (qs.org) p.set("org", qs.org);
    if (!orgDisabled) p.set("orgState", "disabled");
    if (tab !== "overview") p.set("tab", tab);
    if (view) p.set("as", view);
    if (uiState !== "default") p.set("state", uiState);
    const s = p.toString();
    return s ? `?${s}` : "?";
  })();
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border-subtle bg-panel-alt px-6 py-1.5" data-testid="project-preview-bar">
      <span className="font-mono text-9 uppercase tracking-wider text-muted-foreground">{t("projBilingual.preview.states")}</span>
      {UI_STATES.map((s) => (
        <Button key={s} asChild size="xs" variant={s === uiState ? "primary" : "ghost"} className="transition-colors" data-testid={`project-preview-state-${s}`}>
          <a href={href({ state: s })}>{t(`projBilingual.uiState.${s}`)}</a>
        </Button>
      ))}
      <span className="ml-2 font-mono text-9 uppercase tracking-wider text-muted-foreground">{t("projBilingual.preview.screens")}</span>
      {tabDefs.map((tabDef) => (
        <Button key={tabDef.key} asChild size="xs" variant={tabDef.key === tab ? "primary" : "ghost"} className="transition-colors" data-testid={`project-preview-tab-${tabDef.key}`}>
          <a href={href({ tab: tabDef.key, sub: undefined })}>{tabDef.label}</a>
        </Button>
      ))}
      <Button asChild size="xs" variant={orgDisabled ? "primary" : "ghost"} className="ml-2 transition-colors" data-testid="project-preview-orgdisabled">
        <a href={toggleOrgHref}>{t("projBilingual.preview.orgDisabled")}</a>
      </Button>
      <span className="font-mono text-9 text-muted-foreground">{t("projBilingual.preview.currentRole", { view })}</span>
    </div>
  );
}
