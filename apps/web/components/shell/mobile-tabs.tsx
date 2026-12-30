"use client";
import { useI18n } from "@/lib/i18n/provider";
import { localizeNavigation, navigationLabel } from "@/lib/i18n/navigation";
import Link from "next/link";
import { openChatDraft } from "@/lib/chat-draft-navigation";
import { usePathname } from "next/navigation";
import { LayoutGrid, ListTodo, User } from "lucide-react";
import { isNavDestination, navSegmentsForViewer, PERSONAL_BILLING_ENTRY, PERSONAL_FEEDBACK_DRAFTS_ENTRY, TOP_LEVEL_NAV_ITEMS, type NavViewer } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { useOptionalSession } from "@/components/session/session-provider";
import { usePlatformAccess } from "@/lib/live-platform-access";
import { useEdition } from "@/lib/edition";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { NavigationUnreadBadge, usePreviewNavigation } from "./preview-navigation";
import { QuickLanguageToggle } from "./language-switcher";

const TABS = [
  ...TOP_LEVEL_NAV_ITEMS.filter((item) => ["chat", "aidt", "projects"].includes(item.key)),
  { key: "tasks", label: "Tasks", href: "/tasks", icon: ListTodo },
  { key: "me", label: "Me", href: "/profile", icon: User },
];

const TAB_CLASS = "relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 transition-colors duration-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const TAB_ACTIVE = "bg-accent font-semibold text-accent-foreground";
const TAB_IDLE = "text-muted-foreground hover:bg-muted hover:text-background-foreground";

function MobileAppDirectory({ viewer, pathname }: { viewer: NavViewer; pathname: string }) {
  const { t } = useI18n();
  const session = useOptionalSession();
  const access = usePlatformAccess(session?.session?.userId ?? null, session?.session?.sessionToken);
  const groups = localizeNavigation(navSegmentsForViewer({ ...viewer, platformOperator: access?.platformOperator }), t);

  return (
    <nav aria-label={t("ui.workspaceApps")} className="min-h-0 space-y-3 overflow-y-auto">
      {groups.map((group) => (
        <div key={group.key ?? "top"} role="group" aria-label={group.label ?? undefined}>
          {group.label && <p className="px-2 pb-1 text-11 font-semibold text-muted-foreground">{group.label}</p>}
          {group.items.map(({ key, label, href, icon: Icon }) => {
            const active = isNavDestination(pathname, href);
            return (
              <DialogClose asChild key={key}>
                <Link
                  href={href}
                  data-testid={`mobile-app-${key}`}
                  aria-current={active ? "page" : undefined}
                  className={cn("flex min-h-11 items-center gap-3 rounded-control px-2 text-13 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", active ? TAB_ACTIVE : TAB_IDLE)}
                >
                  <Icon aria-hidden className="size-4 shrink-0" />
                  {label}
                </Link>
              </DialogClose>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function MobileTabs({ organization, account, feedback, viewer }: {
  organization?: React.ReactNode;
  account?: React.ReactNode;
  feedback?: React.ReactNode;
  viewer?: NavViewer;
}) {
  const { t: translate } = useI18n();
  const pathname = usePathname();
  const previewNavigation = usePreviewNavigation();
  const workspaceMessaging = useEdition() === "cloud" && !previewNavigation;
  const messaging = navSegmentsForViewer({ orgName: viewer?.orgName ?? null, workspaceMessaging })
    .flatMap((segment) => segment.items)
    .find((item) => item.key === "workspace-messaging");
  const extraTab = previewNavigation?.item ?? messaging;
  const afterKey = previewNavigation?.afterKey ?? "chat";
  const tabs = extraTab ? TABS.flatMap((item) => item.key === afterKey ? [item, extraTab] : [item]) : TABS;
  const visibleTabs = tabs.filter((tab) => !previewNavigation?.visibleKeys || previewNavigation.visibleKeys.includes(tab.key));
  const activeTab = visibleTabs.find((tab) =>
    previewNavigation?.destinations?.[tab.key]?.active ?? (isNavDestination(pathname, tab.href)
      || (tab.key === "me" && [PERSONAL_BILLING_ENTRY, PERSONAL_FEEDBACK_DRAFTS_ENTRY]
        .some((entry) => isNavDestination(pathname, entry.href)))));
  const directoryViewer = previewNavigation?.visibleKeys || !viewer ? undefined : { ...viewer, workspaceMessaging };
  const compactChat = directoryViewer && isNavDestination(pathname, "/chat");
  const directoryActive = directoryViewer && !activeTab && navSegmentsForViewer(directoryViewer)
    .some((group) => group.items.some((item) => isNavDestination(pathname, item.href)));
  return (
    <nav
      data-testid="shell-mobile-tabs"
      aria-label={translate("ui.mainNavigationMobile")}
      className="flex h-14 shrink-0 items-stretch border-t border-border bg-card md:hidden"
    >
      {!compactChat && organization && <div className="flex flex-1 items-center justify-center">{organization}</div>}
      {visibleTabs.map((t) => {
        const destination = previewNavigation?.destinations?.[t.key];
        const active = activeTab?.key === t.key;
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
            } : t.href === "/chat" ? openChatDraft : undefined}
            data-testid={`mobile-tab-${t.key}`}
            aria-current={active ? "page" : undefined}
            aria-label={previewUnread ? translate("shell.nav.withUnread", { label, unread: previewUnread.unreadLabel }) : undefined}
            className={cn(
              TAB_CLASS,
              // Keep the fixed shortcut on roomy mobile screens, and keep the full directory available on phones.
              directoryViewer && t.key === "aidt" && "max-sm:hidden",
              active ? TAB_ACTIVE : TAB_IDLE,
            )}
          >
            <Icon aria-hidden className="h-5 w-5" />
            <span className="max-w-full truncate px-0.5 text-10">{label}</span>
            {previewUnread && <NavigationUnreadBadge count={previewUnread.unread} label={previewUnread.unreadLabel} />}
          </Link>
        );
      })}
      {directoryViewer && (
        <Dialog>
          <DialogTrigger asChild>
            <button type="button" data-testid="mobile-apps" className={cn(TAB_CLASS, directoryActive ? TAB_ACTIVE : cn(TAB_IDLE, activeTab?.key === "aidt" && "max-sm:bg-accent max-sm:font-semibold max-sm:text-accent-foreground"))}>
              <LayoutGrid aria-hidden className="size-5" />
              <span className="text-10">{translate("ui.workspaceAppsShort")}</span>
            </button>
          </DialogTrigger>
          <DialogContent data-testid="mobile-app-directory" aria-describedby={undefined}>
            <div className="flex items-center justify-between gap-2 pr-8">
              <DialogTitle>{translate("ui.workspaceApps")}</DialogTitle>
              <QuickLanguageToggle testId="mobile-language-toggle" className="min-h-9 px-3" />
            </div>
            {compactChat && (
              <div className="flex shrink-0 items-center justify-around border-b border-border-subtle pb-2 [&_button]:min-h-11 [&_button]:min-w-11">
                {organization}
                {account}
                {feedback}
              </div>
            )}
            <MobileAppDirectory viewer={directoryViewer} pathname={pathname} />
          </DialogContent>
        </Dialog>
      )}
      {!compactChat && account && <div className="flex flex-1 items-center justify-center">{account}</div>}
      {!compactChat && feedback && <div className="flex flex-1 items-center justify-center">{feedback}</div>}
    </nav>
  );
}
