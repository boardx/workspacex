"use client";
import { useI18n } from "@/lib/i18n/provider";
import { localizeNavigation } from "@/lib/i18n/navigation";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { isNavDestination, navSegmentsForViewer } from "@/lib/navigation";
import { usePlatformAccess } from "@/lib/live-platform-access";
import { useEdition } from "@/lib/edition";
import { useOptionalSession } from "@/components/session/session-provider";
import type { Identity } from "@/lib/identity";
import { OrgMenu } from "./org-menu";
import { PersonalMenu } from "./personal-menu";
import { QuickLanguageToggle } from "./language-switcher";
import { cn } from "@/lib/utils";
import { FeedbackButton } from "@/components/feedback/feedback-button";
import { RailNotifications } from "./rail-notifications";
import { NavigationUnreadBadge, usePreviewNavigation } from "./preview-navigation";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * 桌面应用导航。一级入口来自共享导航树，应用内部的二级入口由各应用渲染。
 *
 * ⚠ 左上角（2026-08-11 信息架构调整，人类直接要求）：原黑底 `X` logo（点击直跳
 *   `/org-admin`）换成**组织菜单触发器**（`org-menu.tsx`）——组织头像/首字标识，
 *   点击弹菜单 = 切换组织 + 组织管理。`org-admin-entry` testid 挪到菜单里的
 *   「组织管理」项上，仍然是唯一的组织管理入口，只是从「点击直达」变成
 *   「点开菜单 → 点组织管理」；顶栏原独立组织切换器同轮删除（同一功能不许两个入口）。
 */
/**
 * nav / 底部段的盒模型只声明一次：`e2e/chat-rail-notifications-geometry.spec.ts`
 * 的夹具引用这两个常量量真几何，不另抄一份 class 串。
 */
export const RAIL_NAV_CLASS =
  "flex h-full min-h-0 w-rail min-w-rail shrink-0 flex-col items-center gap-1 border-r border-border bg-rail py-3.5";
export const RAIL_BOTTOM_CLASS = "flex w-full shrink-0 flex-col items-center border-t border-border pt-1";

/** Management knows the selected scope even on template routes outside /platform-admin. */
export interface ManagementRail {
  activeKey: "admin" | "platform-admin";
  destinations: { admin: string; "platform-admin": string };
  platformOperator: boolean;
}

export function IconRail({
  identity, organizations, onSwitchOrganization, switching, avatarInitial, onLogout, management,
}: {
  identity: Identity;
  organizations: ReadonlyArray<{ id: string; label: string }>;
  onSwitchOrganization: (orgId: string) => void;
  switching?: boolean;
  avatarInitial: string;
  onLogout?: () => void;
  management?: ManagementRail;
}) {
  const { t, locale } = useI18n();
  const pathname = usePathname();
  const scrollArea = useRef<HTMLDivElement>(null);
  const previewNavigation = usePreviewNavigation();
  const workspaceMessaging = !previewNavigation;
  // 一级入口按当前登录者过滤（「组织后台」只对组织管理员、「平台后台」只对平台运维，
  // 2026-09-20 人类要求）。
  // 判定不写在这里——`navSegmentsForViewer` 是单一事实源，见 `lib/navigation.ts`。
  // ⚠ 过滤是展示层的事，不是权限：服务端的 guard 一条都没有因此变松。
  const session = useOptionalSession();
  // Use the same access decision as the module menu. A second request could resolve differently.
  const access = usePlatformAccess(management ? null : session?.session?.userId ?? null, session?.session?.sessionToken);
  const platformOperator = management?.platformOperator ?? access?.platformOperator;
  // Immature beta modules (`workspace-messaging`, `messages`, `projects`) are tucked into the
  // Profile menu's "测试功能 / Beta Features" section rather than cluttering the primary left rail.
  const BETA_RAIL_HIDDEN_KEYS = new Set(["workspace-messaging", "messages", "projects"]);
  const segments = localizeNavigation(navSegmentsForViewer({
    orgName: identity.org.name,
    orgRole: identity.orgRole,
    platformOperator,
    workspaceMessaging,
  }), t)
    .map((segment) => ({
      ...segment,
      items: segment.items.filter((item) => !BETA_RAIL_HIDDEN_KEYS.has(item.key)),
    }))
    .filter((segment) => segment.items.length > 0);
  const activeKey = management?.activeKey;
  useEffect(() => {
    const viewport = scrollArea.current;
    const active = viewport?.querySelector('[aria-current="page"]');
    if (!viewport || !active) return;

    const reveal = () => {
      const viewportBounds = viewport.getBoundingClientRect();
      const group = activeKey && active.closest('[role="group"]')?.getBoundingClientRect();
      const activeBounds = group && group.height <= viewportBounds.height ? group : active.getBoundingClientRect();
      if (activeBounds.bottom > viewportBounds.bottom) {
        viewport.scrollTop += Math.ceil(activeBounds.bottom - viewportBounds.bottom);
      } else if (activeBounds.top < viewportBounds.top) {
        viewport.scrollTop -= Math.ceil(viewportBounds.top - activeBounds.top);
      }
    };
    reveal();
    if (!activeKey || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [pathname, activeKey, platformOperator, identity.orgRole, locale, previewNavigation, workspaceMessaging]);

  return (
    <TooltipProvider delayDuration={300}>
    <nav
      data-testid="shell-rail"
      aria-label={t("ui.mainNavigation")}
      /* ⚠ 这里绝不能是 `overflow-hidden`（#3246）：底部通知弹层向右展开在 nav 盒子
         外面，`overflow-hidden` 会把它整个裁掉。栏内的滚动由中段 `rail-scroll` 自己
         的 `overflow-y-auto` 承担，nav 本身从来不需要滚（`icon-rail-short-viewport`
         的「nav 自身不滚动」断言仍然成立）。 */
      className={RAIL_NAV_CLASS}
    >
      {/*
        2026-09-03 一度改成黑底 9 宫格图标（推翻同一天早些时候的「衬线体 W 字标」
        方案），2026-09-04 又被用户直接反馈（issue 2636 号：左上角组织头像显示错误）
        否掉——宫格图标不管组织有没有真实头像都画同一个符号，用户看不出「这是哪个
        组织」。三轮裁决的完整推导留在各自改动点的提交记录里，机械可查，这里不重复。
        现在回到 2026-08-11 最初那版信息架构裁决：`OrgMenu` 不传 `triggerVariant`，
        走它唯一的视觉——组织头像图 / 拿不到头像时回落组织名首字。
      */}
      {/*
        短视口策略（2026-09-02 人类直接反馈：窗口高度不够时菜单被挤出、左下角头像看不见）：
        rail 分三段——① 顶部组织菜单（shrink-0，永远可见）② 中段一级导航（min-h-0 +
        flex-1 + overflow-y-auto，高度不够时在段内滚动，滚动条隐藏、上下留渐隐提示）
        ③ 底部反馈 + 个人菜单（shrink-0，永远钉在左下角，rubric 硬性锚点）。
        一级入口显示图标及名称，完整名称可通过 tooltip 查阅。保持焦点环在滚动区内。
      */}
      <div className="mb-2 shrink-0" data-testid="rail-top">
        <OrgMenu
          identity={identity}
          organizations={organizations}
          onSelect={onSwitchOrganization}
          switching={switching}
          placement="right"
        />
      </div>

      <div
        data-testid="rail-scroll"
        ref={scrollArea}
        className="scrollbar-none flex min-h-0 w-full flex-1 flex-col items-center overflow-y-auto overscroll-contain px-1.5 pb-4 pt-1"
      >
      {segments.map((seg, i) => {
        const candidates = previewNavigation
          ? seg.items.flatMap((item) => item.key === previewNavigation.afterKey ? [item, previewNavigation.item] : [item])
          : seg.items;
        const items = candidates.filter((item) => !previewNavigation?.visibleKeys || previewNavigation.visibleKeys.includes(item.key));
        if (items.length === 0) return null;
        return (
          <div
            key={seg.key ?? "top"}
            role="group"
            aria-label={seg.label ?? undefined}
            data-segment={seg.label ?? "top"}
            className={cn(
              "flex w-full shrink-0 flex-col gap-0.5",
              i > 0 && "mt-2 border-t border-border-subtle pt-2",
            )}
          >
            {seg.label && <span aria-hidden title={seg.label} className="block w-full truncate px-0.5 text-center text-10 leading-tight font-medium text-muted-foreground">{seg.label}</span>}
            {items.map((item) => {
              const destination = previewNavigation?.destinations?.[item.key];
              const adminHref = item.key === "admin" || item.key === "platform-admin"
                ? management?.destinations[item.key] : undefined;
              const active = destination?.active ?? (management
                ? management.activeKey === item.key
                : isNavDestination(pathname, item.href));
              const Icon = item.icon;
              const previewUnread = previewNavigation?.item.key === item.key && previewNavigation.unread > 0
                ? previewNavigation
                : null;
              return (
                <Tooltip key={item.key}>
                  <TooltipTrigger asChild>
                    <Link
                      href={destination?.href ?? adminHref ?? item.href}
                      onClick={destination ? (event) => {
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                        event.preventDefault();
                        destination.open();
                      } : undefined}
                      data-testid={`rail-${item.key}`}
                      aria-current={active ? "page" : undefined}
                      aria-label={previewUnread ? t("shell.nav.withUnread", { label: item.label, unread: previewUnread.unreadLabel }) : item.label}
                      className={cn(
                        "relative flex min-h-11 w-full shrink-0 flex-col items-center justify-center gap-0.5 rounded-control px-1 py-1 transition-colors duration-base",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        active
                          ? "bg-accent font-semibold text-accent-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-background-foreground",
                      )}
                    >
                      <Icon aria-hidden className="size-4 shrink-0" />
                      <span aria-hidden className="block w-full truncate text-center text-10 leading-tight">{item.label}</span>
                      {previewUnread && <NavigationUnreadBadge count={previewUnread.unread} label={previewUnread.unreadLabel} />}
                    </Link>
                  </TooltipTrigger>
                  <TooltipContent side="right" data-testid={`rail-tooltip-${item.key}`}>
                    {previewUnread ? `${item.label} · ${previewUnread.unreadLabel}` : item.label}
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        );
      })}
      </div>

      {/*
        FB-2 反馈入口（D2，2026-08-15 人类裁决：图标栏常驻图标，不是顶栏下拉里的一项）。

        ⚠ 它「不是 `NAV_SEGMENTS` 的一项」，所以不在上面那个循环里——它是一个「动作」
          （打开弹层）而不是一个「目的地」（一条路由）。混进 NAV_SEGMENTS 会有两个后果：
          ① `lint-nav-reachability` 会要求它对应一个契约束的现行路由，而它没有路由；
          ② 它会拿到 `aria-current="page"` 的高亮逻辑，而一个动作永远不是当前页。

        ⚠ 位置在个人菜单「上方」、分组之外：反馈不属于「编排/STUDIO/能力/治理」任何一段，
          它是对整个产品说话。D2 的原话是「反馈这件事一旦要多点两下就没人提了」——
          所以它常驻，而不是折进某个菜单。
      */}
      {/*
        #3246 —— 通知铃铛（原在会话列表栏顶部）钉在这一段：导航栏底部、与目的地列表
        之间一条分隔线。理由与 `FeedbackButton` 同一条：通知不是一个「目的地页面」，
        是随时会变的瞬时面板。混进 `NAV_SEGMENTS` 会拿到 `aria-current="page"` 的高亮
        逻辑（一个动作永远不是当前页），还会随中段滚走——而未读提醒恰恰要随时可达。

        与 coordinator 给的取舍有一处偏离：弹层不与 trigger 顶端对齐，而是锚底边、
        向上生长。trigger 就钉在栏底，顶端对齐等于让面板向下长再夹逼回视口内；锚底边
        + `max-h` 上限在结构上就不可能被视口底边裁掉，少一层运行时计算。向右展开这一条
        照办（左栏很窄且贴屏幕最左）。
      */}
      <div className={RAIL_BOTTOM_CLASS} data-testid="rail-bottom">
        <RailNotifications />
        <FeedbackButton
          target={{ kind: "product" }}
          targetLabel={null}
          variant="rail"
        />
        <QuickLanguageToggle testId="rail-language-toggle" compact />

      {/*
        个人菜单入口（#638 delta 迭代 1 建、2026-08-09 改成下拉）—— 固定在左下角，
        rubric 硬性锚点。`data-testid="rail-profile-menu"`/`"rail-avatar"` 沿用旧名，
        既有测试可能锚定；下拉本体见 `personal-menu.tsx`。
      */}
        <PersonalMenu avatarInitial={avatarInitial} onLogout={onLogout} />
      </div>
    </nav>
    </TooltipProvider>
  );
}
