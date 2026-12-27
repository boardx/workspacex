"use client";

import Link from "next/link";
import { Bot, Boxes, Cpu, Plug, Shapes, LayoutTemplate, LayoutDashboard, Users, UserCog, Mail, Lock, Globe, Settings, Activity, FileEdit, Inbox, PencilRuler, Send, Home, KeyRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import * as React from "react";
import { ADMIN_NAV, ADMIN_MODULE_SCOPE, adminNavForViewer, type AdminModuleKey, type AdminScope } from "@/lib/admin-nav-metadata";
import { useOptionalSession } from "@/components/session/session-provider";
import { useLiveAdminNavCounts } from "@/lib/live-admin-nav-counts";
import { ADMIN_NAV_TESTID } from "./asset-kind-nav";
import { resolveAdminNavCounts, type AdminNavCountSource } from "@/lib/admin-nav-counts";
import { ADMIN_SECOND_LEVEL } from "@/lib/navigation";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n/provider";
import { navigationLabel } from "@/lib/i18n/navigation";
import { adminNavigationGroupKeys } from "@/lib/i18n/namespaces/admin-navigation";
import { cn } from "@/lib/utils";

/** 后台二级模块（从 navigation.ts 的「后台」children 取）的稳定 testid —— 供 e2e 锚定。 */
export const adminSubNavTestId = (key: string) => `admin-sub-${key}`;

export const ADMIN_MODULE_ICONS: Record<AdminModuleKey, LucideIcon> = {
  agent: Bot,
  "org-agent": Bot,
  "org-skill": Boxes,
  "org-tools": Plug,
  skill: Boxes,
  model: Cpu,
  mcp: Plug,
  // 画布模板与项目蓝本：与全局左栏「画布」「蓝本」用同一个符号——同一件事在两处要看起来是同一件事
  canvasadmin: Shapes,
  blueprint: LayoutTemplate,
  overview: LayoutDashboard,
  // issue #2615：原「组织管理」单一入口拆平为三项，各自换一个更贴切的符号——
  // 「成员」用 UserCog（同 `org-admin-screen.tsx` 里"成员"标签页此前用的图标），
  // 「邀请」用 Mail（同该标签页此前用的图标）。
  "org-members": UserCog,
  "org-invites": Mail,
  // 与左上角组织菜单「组织管理」入口（`org-menu.tsx`）同一个符号——同一件事在两处
  // 要看起来是同一件事。
  "org-profile": Settings,
  // 与左侧一级导航「首页」入口（`lib/navigation.ts` 的 `key: "home"`）同一个符号——
  // 这里配的正是那个页面。
  "home-config": Home,
  "workflow-grants": KeyRound,
  members: Users,
  // 心跳/活跃度符号——「运营状态」是运维自查这个部署本身是否健康的工具。
  "ops-status": Activity,
  // 向外发送的箭头：本实例向外上报运行信号。
  telemetry: Send,
  // 锁形图标，与顶栏切到本地组织时的那把锁是同一个符号——同一件事在两处要看起来是同一件事
  local: Lock,
  // 地球：跨组织的全平台视角，与「组织」组的 Users（一个组织里的人）刻意不同符号。
  platform: Globe,
  organizations: Globe,
  "model-tests": Cpu,
  // UC-17.8 研发闭环三面。
  "feedback-drafts": FileEdit,
  inbox: Inbox,
  "design-workbench": PencilRuler,
  configuration: Settings,
};

/**
 * 后台左栏 —— 两组（AI 能力 / 组织）。纯展示 + Link，靠 active 高亮。
 *
 * ⚠ 「AI 能力」组的**项集合**不是随手写的：它必须与契约 `AssetKind` 的取值集合
 * **双向相等**（asset-governance I-2），门控在 `./asset-kind-nav.ts` + `tests/ui/
 * admin-nav-asset-kinds-bijective.test.tsx`。删一项 / 多一项 / 契约加值没跟，都会红。
 *
 * ⚠ **每一项后面带一个数字（F133 / I-24）**：数字来自 `resolveAdminNavCounts`，
 * 逐项独立求值——某一类计数查询挂了，只有那一项显示「—」，其余项照常显示数字，
 * 左栏不会整个空掉。「—」与 `0` 在界面上是两件事，详见 `lib/admin-nav-counts.ts`
 * 顶部的长注：`0` 是「这类资产一个都没有」，「—」是「这个数现在取不到」。
 *
 * ## #593 —— 第三组「能力域 · 全生命周期」（2026-08-11 起：真合并后基本已清空）
 *
 * 原型（`phases/requirements/WorkspaceX Standalone.html`）的一级导航「治理」只有「后台」
 * 一项；蓝本 / 技能 / 智能体 / 成员 / 资产在原型里是**后台模块**（COLUMN 2）。
 * 2026-07-30 的接线修正为了让十一束现行屏可达，把它们直接塞进了一级——可达性修好了，
 * 信息架构被压平了。这里把它们作为后台的**二级**渲染出来：**入口只此一处**，
 * 一级导航里已经没有了，不是「界面上没有但 DOM 里还在」的僵尸。
 * 清单的唯一事实源是 `lib/navigation.ts` 的 `ADMIN_SECOND_LEVEL`，这里不抄第二份。
 *
 * ⚠ 2026-08-11 人类直接裁决（原话：「这些都是重复的目录，要把它整合在一起，不要有
 *   重复的」）：#700/#928/#929 那几轮只是改措辞、加徽标、加跳转链接，从未真的合并。
 *   这次是**真合并**——蓝本 / Skill 库与市场 / 智能体运行时 / 资产 / 画布五项已经
 *   在 `MERGED_SECOND_LEVEL_KEYS` 里被摘出渲染，各自新落点见 `lib/navigation.ts`
 *   `ADMIN_SECOND_LEVEL` 里每一项的注释。
 *   ⚠ 2026-08-14（#1168）：最后剩下的「组织成员」也被人类点名合并，这一组因此
 *   **一项都不再渲染**——但数组本身仍在，见下方 `MERGED_SECOND_LEVEL_KEYS` 的长注。
 *
 * `countSources` 默认取生产数据源（`ADMIN_NAV_COUNT_SOURCES`）；测试用它注入
 * 会抛错的来源做反证（见 `tests/ui/admin-nav-count-unavailable.test.tsx`），
 * 不需要 mock 整个模块。
 */
/** 左栏全部项的 key，顺序与 `ADMIN_NAV` 一致。 */
const ALL_NAV_KEYS: AdminModuleKey[] = ADMIN_NAV.flatMap((g) => g.items.map((i) => i.key));

/**
 * 2026-08-11（人类直接裁决，真合并）：这五个键已经找到各自的真实新落点
 * （见 `lib/navigation.ts` 的 `ADMIN_SECOND_LEVEL` 里每一项各自的注释），
 * 不再在「能力域 · 全生命周期」这个第二组里渲染出第二个入口。
 *
 * ⚠ 它们仍然**留在** `ADMIN_SECOND_LEVEL`（`lib/navigation.ts`）数组里——那个数组是
 * `lint-nav-reachability.mjs` 判定「束的现行路由是否可达」时唯一会扫描到的文本来源，
 * 删掉数组项会让门控把 `/tpl` `/skill` `/preview/agent-runtime` `/asset-governance`
 * `/canvas` 判成不可达（即使它们其实从别处能点到）。这里只过滤**渲染**，不改数据源，
 * 「数组仍声明 href、但不再画出第二个菜单项」是刻意的两件事分开做。
 */
/*
 * 2026-08-14（#1168，人类截图实测后直接裁决）：`org-admin`（「组织成员」）加入本集合。
 *
 * ⚠ 这个键此前被明确排除在外，理由写在本文件与 `lib/navigation.ts` 两处：
 *   「人类本轮原话没有点名『组织』这一项……不在本轮改动」。那句话记录的是
 *   **当时人类没点名**，不是「这件事不该做」——现在点名了，条件变了。
 *   （把它当成「已裁决为不做」而不再复查，正是 AGENTS.md 那条「静态痕迹 ≠ 动态事实」：
 *   一句写下来就不会再变的注释，读起来像一条永久裁决。）
 *
 * 新落点：「成员配额」屏内的 `[打开组织成员管理]` 链接（`admin-members-open-org-admin`）
 * —— 与上面五项同一形态：入口只留一个，且留在与它语义最近的那块屏里。
 */
/*
 * 2026-08-26：`agent-interrupts` / `plan-control` 加入本集合——但理由与上面六项**不同**，
 * 不要误读成「又发现两个重复入口」：
 *
 * 这两个键**不是**「能力域·全生命周期」组的重复项，它们是签核用的 v2 静态原型屏
 * （`/preview/agent-interrupts`、`/preview/plan-control`，ADR-023 第①件材料），本轮
 * 只出契约（`packages/contracts/src/{agent-interrupts,plan-control}.ts`），未接实现——
 * 落地后会挂进 `/chat`，不属于后台「治理」范畴，从一开始就不该在这里画出一个菜单项。
 * 留在 `ADMIN_SECOND_LEVEL` 数组里的理由与上面六项一样：`lint-nav-reachability.mjs`
 * 判「束的现行路由是否可达」唯一会扫描的文本来源在那个数组，删掉会让门控把这两个
 * 预览屏判成不可达。见 `lib/navigation.ts` 里这两项各自的注释。
 */
const MERGED_SECOND_LEVEL_KEYS = new Set<string>([
  "templates", "skills", "agent-runtime", "asset-governance", "canvas", "org-admin",
  "agent-interrupts", "plan-control", "agent-kernel", "chat-knowledge-graph",
  "billing-preview",
]);

/** 详情从当前模块推断范围，模块首页没有选中项，须显式指定范围。 */
export function AdminNav({
  active,
  scope,
  countSources,
}: {
  /** 覆盖实时计数来源，供测试验证单项取数失败等情况。 */
  countSources?: Record<AdminModuleKey, AdminNavCountSource>;
} & ({ active: AdminModuleKey; scope?: AdminScope } | { active: null; scope: AdminScope })) {
  // ⚠ `useOptionalSession` 而不是 `useSession`：本组件在若干测试里被裸渲染（无 Provider），
  //   `useSession` 会直接抛。没有会话 ⇒ 拿不到 orgId ⇒ 计数「—」，这本身就是诚实的答案。
  const { t } = useI18n();
  const session = useOptionalSession();
  const resolvedScope: AdminScope = active === null ? scope : scope ?? ADMIN_MODULE_SCOPE[active];
  // Only the platform feedback badge has a visible live count. Do not fetch
  // unrelated organization capabilities when opening a management page.
  const liveSources = useLiveAdminNavCounts(
    resolvedScope === "platform" && !countSources ? session?.session?.currentOrgId ?? null : null,
    ALL_NAV_KEYS,
  );
  const counts = { ...resolveAdminNavCounts(countSources ?? liveSources), ...(resolvedScope === "platform" && !countSources ? { agent: "—" as const, skill: "—" as const } : {}) };
  const scopeTitle = t(resolvedScope === "org" ? "navigation.admin" : "navigation.platform-admin");
  // 「能力域 · 全生命周期」二级组是组织后台的东西（束的现行屏全部是组织级），平台面不画。
  const secondLevelVisible = resolvedScope === "org" && (!session || session.identity?.orgRole === "admin")
    ? ADMIN_SECOND_LEVEL.filter((item) => !MERGED_SECOND_LEVEL_KEYS.has(item.key))
    : [];
  const navRef = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: "nearest" });
  }, [active]);
  return (
    <nav
      ref={navRef}
      onKeyDown={event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
            !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        const links = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>("a[href]"));
        const index = links.findIndex(link => link === event.target);
        if (index < 0) return;
        event.preventDefault();
        const next = event.key === "Home" ? 0 : event.key === "End" ? links.length - 1 :
          (index + (event.key === "ArrowDown" ? 1 : -1) + links.length) % links.length;
        links[next]?.focus();
      }}
      aria-label={t("adminNavigation.modules", { title: scopeTitle })}
      data-testid="admin-nav"
      data-admin-scope={resolvedScope}
      className="flex min-h-0 flex-1 flex-col [@media(max-width:767px)_and_(max-height:540px)]:flex-none"
    >
      <div className="sr-only shrink-0 md:not-sr-only md:px-4 md:pt-4">
        <div className="pr-6 text-13 font-semibold" data-testid="admin-nav-title">{scopeTitle}</div>
        <p className="mt-1 text-11 leading-4 text-muted-foreground">{t(`adminNavigation.scope.${resolvedScope}.intro`)}</p>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-3 py-3 md:gap-3.5 md:py-3.5 [@media(max-width:767px)_and_(max-height:540px)]:flex-none [@media(max-width:767px)_and_(max-height:540px)]:overflow-visible">
        {adminNavForViewer(resolvedScope, session ? session.identity?.orgRole ?? null : undefined).map((group) => (
          <div key={group.group} className="flex shrink-0 flex-col gap-0.5">
            <span className="select-none px-1 pb-0.5 text-11 font-medium text-muted-foreground">
              {adminNavigationGroupKeys[group.group] ? t(adminNavigationGroupKeys[group.group]!) : group.group}
            </span>
            {group.items.map((item) => {
              const label = t(`adminNavigation.item.${item.key}`);
              const Icon = ADMIN_MODULE_ICONS[item.key];
              const isActive = item.key === active;
              const count = counts[item.key];
              const countUnavailable = count === "—";
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  title={label}
                  data-testid={ADMIN_NAV_TESTID[item.key]}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-2.5 rounded-control px-3 py-2 text-14 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:min-h-8 md:gap-2 md:px-2 md:py-1 md:text-13",
                    isActive
                      ? "bg-card font-semibold text-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted hover:text-background-foreground",
                  )}
                >
                  <Icon aria-hidden className="h-4 w-4 shrink-0" />
                  <span className="flex-1 truncate">{label}</span>
                  <span
                    data-testid={`${ADMIN_NAV_TESTID[item.key]}-count`}
                    aria-hidden={countUnavailable && !countSources && item.key !== "feedback-drafts" ? true : undefined}
                    aria-label={countUnavailable ? t("adminNavigation.count.unavailable", { label }) : t("adminNavigation.count.available", { label, count })}
                    title={countUnavailable ? t("adminNavigation.count.description", { label }) : undefined}
                    className={cn("shrink-0 text-11 tabular-nums text-muted-foreground", countUnavailable && "opacity-60")}
                  >
                    {count}
                  </span>
                </Link>
              );
            })}
          </div>
        ))}

        {/* #593 后台二级模块 —— 说明见本文件头注「#593」一节。2026-08-11：五个真合并的重复项
            已从这里过滤掉（`MERGED_SECOND_LEVEL_KEYS`），这一组现在只剩「组织成员」一项。 */}
        {secondLevelVisible.length > 0 && (
          <div className="flex shrink-0 flex-col gap-0.5">
            <span className="select-none px-2 pb-1 text-11 font-medium text-muted-foreground">
              {t("adminNavigation.secondary.title")}
            </span>
            {secondLevelVisible.map((item) => {
              const label = navigationLabel(item.key, item.label, t);
              const Icon = item.icon;
              return (
                <div key={item.key} className="flex flex-col gap-0.5">
                  <Link
                    href={item.href}
                    data-testid={adminSubNavTestId(item.key)}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-12 text-muted-foreground transition-all duration-200 hover:bg-muted hover:text-background-foreground"
                  >
                    <Icon aria-hidden className="h-4 w-4 shrink-0" />
                    <span className="flex-1 truncate">{label}</span>
                    {item.isPrototype && (
                      <Badge
                        tone="warning"
                        data-testid={`${adminSubNavTestId(item.key)}-prototype-badge`}
                        aria-label={t("adminNavigation.secondary.previewDescription", { label })}
                        className="shrink-0"
                      >
                        {t("adminNavigation.secondary.preview")}
                      </Badge>
                    )}
                  </Link>
                  {/* #700 后续修法：不再用一句模糊的「待归并」打发——每个原型项在标签下方
                      显式说清楚它和「AI 能力/组织」组哪一项对应、差异是什么（见 navigation.ts
                      的 prototypeNote 长注）。看得见，不需要 hover。 */}
                  {item.isPrototype && item.prototypeNote && (
                    <p
                      data-testid={`${adminSubNavTestId(item.key)}-prototype-note`}
                      className="px-2 text-10 leading-snug text-muted-foreground/80"
                    >
                      {item.prototypeNote}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </nav>
  );
}
