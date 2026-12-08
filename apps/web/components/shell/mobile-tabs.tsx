"use client";
import { useI18n } from "@/lib/i18n/provider";
import { navigationLabel } from "@/lib/i18n/navigation";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessagesSquare, FolderKanban, ListTodo, User } from "lucide-react";
import { PERSONAL_BILLING_ENTRY, TOP_LEVEL_NAV_ITEMS } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { NavigationUnreadBadge, usePreviewNavigation } from "./preview-navigation";

/**
 * 移动端一级 tab —— 实测原型「同一信息架构，三栏折叠为三层」：
 *   一级 tab（对话 / 项目 / 智能体 / 任务 / 我）＋ 二级列表 ＋ 全屏推入 ＋ 抽屉
 * 只在 <md 显示；≥md 由 IconRail 承担导航。
 */
const TABS = [
  { key: "chat", label: "对话", href: "/chat", icon: MessagesSquare },
  ...TOP_LEVEL_NAV_ITEMS.filter((item) => item.key === "aidt"),
  { key: "projects", label: "项目", href: "/projects", icon: FolderKanban },
  ...TOP_LEVEL_NAV_ITEMS.filter((item) => item.key === "agents"),
  { key: "tasks", label: "任务", href: "/tasks", icon: ListTodo },
  { key: "me", label: "我", href: "/profile", icon: User },
];

export function MobileTabs({ organization, account, feedback }: {
  organization?: React.ReactNode;
  account?: React.ReactNode;
  feedback?: React.ReactNode;
}) {
  const { t: translate } = useI18n();
  const pathname = usePathname();
  const previewNavigation = usePreviewNavigation();
  const tabs = previewNavigation
    ? TABS.flatMap((item) => item.key === previewNavigation.afterKey ? [item, previewNavigation.item] : [item])
    : TABS;
  return (
    <nav
      data-testid="shell-mobile-tabs"
      aria-label={translate("ui.mainNavigationMobile")}
      className="flex h-14 shrink-0 items-stretch border-t border-border bg-card md:hidden"
    >
      {organization && <div className="flex flex-1 items-center justify-center">{organization}</div>}
      {tabs.filter((tab) => !previewNavigation?.visibleKeys || previewNavigation.visibleKeys.includes(tab.key)).map((t) => {
        const destination = previewNavigation?.destinations?.[t.key];
        const active = destination?.active ?? (pathname === t.href || pathname.startsWith(t.href + "/")
          || (t.key === "me" && (pathname === PERSONAL_BILLING_ENTRY.href || pathname.startsWith(PERSONAL_BILLING_ENTRY.href + "/"))));
        const Icon = t.icon;
        const label = navigationLabel(t.key, t.label, translate);
        const previewUnread = previewNavigation?.item.key === t.key && previewNavigation.unread > 0
          ? previewNavigation
          : null;
        return (
          <Link
            key={t.key}
            href={destination?.href ?? t.href}
            onClick={destination ? (event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              destination.open();
            } : undefined}
            data-testid={`mobile-tab-${t.key}`}
            aria-current={active ? "page" : undefined}
            aria-label={previewUnread ? `${label}，${previewUnread.unreadLabel}` : undefined}
            className={cn(
              "relative flex flex-1 flex-col items-center justify-center gap-0.5 transition-all duration-base",
              active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-background-foreground",
            )}
          >
            <Icon aria-hidden className="h-5 w-5" />
            <span className="text-10">{label}</span>
            {previewUnread && <NavigationUnreadBadge count={previewUnread.unread} label={previewUnread.unreadLabel} />}
          </Link>
        );
      })}
      {account && <div className="flex flex-1 items-center justify-center">{account}</div>}
      {feedback && <div className="flex flex-1 items-center justify-center">{feedback}</div>}
    </nav>
  );
}
