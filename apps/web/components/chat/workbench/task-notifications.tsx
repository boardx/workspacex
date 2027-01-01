"use client";
import { taskNoticeCopy } from "@/lib/i18n/task-notice";
import * as React from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n/provider";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { orgAdmin } from "@repo/contracts";
import {
  AlertTriangle,
  ArrowUpRight,
  AtSign,
  Bell,
  BellOff,
  Bookmark,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Info,
  Mail,
  MessageSquare,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  UserPlus,
  Video,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useIntervalFocusRefresh } from "@/lib/chat-workbench/use-interval-focus-refresh";
import { useNotificationCenter } from "@/lib/notifications/use-notification-center";
import { useHomeNotificationRail, useReportHomeNotifications } from "@/lib/notifications/home-notifications";
import { useScheduleNotifications } from "@/lib/chat-workbench/use-schedule-notifications";
import {
  classifyClientNotificationPriority,
  formatRelativeNotificationTime,
  getCompactNotificationBody,
  getSnoozedUntil,
  isFailedTaskNotification,
  isFocusNotification,
  isSavedGroup,
  priorityRank,
  summarizeUnreadTriage,
  type SnoozePreset,
} from "@/lib/notifications/notification-triage";
import {
  AiTriageDigestCard,
  NotificationStrategyPanel,
} from "./notification-strategy-panel";
import type { Notification } from "@repo/contracts/notifications";

export interface TaskNotificationsProps {
  sessionToken?: string;
  /** 通知带 threadId 时点开跳去那个对话。 */
  onOpenThread: (threadId: string) => void;
  onOpenMessage?: (messageId: string) => void;
  /** 工作区消息 / @提及 / 好友申请 / Huddle 通知直跳 `/workspace/messages`。 */
  onOpenWorkspaceMessaging?: (roomId?: string, kind?: Notification["kind"], huddleId?: string) => void;
  /** 顺带保鲜对话列表（状态点/排序），与通知同一节奏轮询；失败静默，下一轮再试。 */
  onRefresh?: () => void | Promise<void>;
  variant?: "sidebar" | "rail";
}

export const NOTIFICATIONS_TRIGGER_CLASS = {
  rail: "mt-1 flex h-9 w-14 items-center justify-center rounded-md text-muted-foreground",
  sidebar: "h-8 w-8 p-0",
} as const;
export const NOTIFICATIONS_POPOVER_BASE_CLASS =
  "absolute z-50 space-y-2.5 overflow-y-auto rounded-card border border-border bg-popover/95 p-3 shadow-lg backdrop-blur-md";
export const NOTIFICATIONS_POPOVER_CLASS = {
  rail: "bottom-0 left-full ml-2 max-h-[min(72vh,26rem)] w-96 max-w-[calc(100vw-5rem)]",
  sidebar: "left-3 right-3 mt-1 max-h-96",
} as const;

export interface MergedNotice {
  readonly head: Notification;
  readonly ids: readonly string[];
}

export function mergeNotifications(items: readonly Notification[]): MergedNotice[] {
  const order: (MergedNotice & { ids: string[] })[] = [];
  const index = new Map<string, MergedNotice & { ids: string[] }>();
  for (const item of items) {
    const key = JSON.stringify([item.kind, item.threadId, item.title, item.inboxInviteId ?? (item.threadId ? null : item.body)]);
    const seen = index.get(key);
    if (seen) {
      seen.ids.push(item.id);
      continue;
    }
    const fresh = { head: item, ids: [item.id] };
    index.set(key, fresh);
    order.push(fresh);
  }
  return order;
}

type FilterTab = "all" | "actionable" | "messaging" | "task" | "saved";

function renderKindIcon(item: Pick<Notification, "kind" | "title" | "actionable">) {
  if (item.kind === "huddle") return <Video className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />;
  if (item.actionable) return <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />;
  if (isFailedTaskNotification(item)) return <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-destructive" aria-hidden="true" />;
  switch (item.kind) {
    case "mention":
      return <AtSign className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />;
    case "friend_request":
      return <UserPlus className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />;
    case "message":
      return <MessageSquare className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
    case "email":
      return <Mail className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
    case "system":
      return <Info className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
    case "task":
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
  }
}

export function TaskNotifications(props: TaskNotificationsProps) {
  const home = useHomeNotificationRail();
  if (home && !home.accepts(props.sessionToken)) return null;
  return <TaskNotificationsPanel key={home?.key} {...props} />;
}

function TaskNotificationsPanel({
  sessionToken,
  onOpenThread,
  onOpenMessage,
  onOpenWorkspaceMessaging,
  onRefresh,
  variant = "sidebar",
}: TaskNotificationsProps) {
  const { t, locale } = useI18n();
  const center = useNotificationCenter(sessionToken);
  useReportHomeNotifications(center, sessionToken);
  const scheduled = useScheduleNotifications("global", sessionToken);
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState<FilterTab>("all");
  const [query, setQuery] = React.useState("");
  const [showSearch, setShowSearch] = React.useState(false);
  const [showPrefs, setShowPrefs] = React.useState(false);
  const [showAiDigest, setShowAiDigest] = React.useState(false);
  const [snoozeMenuId, setSnoozeMenuId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<Pick<Notification, "title" | "body" | "inboxInviteId"> | null>(null);

  React.useEffect(() => {
    setDetail(null);
    setQuery("");
    setShowSearch(false);
    setSnoozeMenuId(null);
  }, [sessionToken]);

  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const popoverRef = React.useRef<HTMLDivElement | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);
  useIntervalFocusRefresh(onRefresh);

  React.useEffect(() => {
    if (open) popoverRef.current?.focus();
  }, [open]);

  React.useEffect(() => {
    if (showSearch) searchInputRef.current?.focus();
  }, [showSearch]);

  const close = React.useCallback(() => {
    setOpen(false);
    setSnoozeMenuId(null);
    triggerRef.current?.focus();
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (popoverRef.current?.contains(target ?? null) || triggerRef.current?.contains(target ?? null)) return;
      setOpen(false);
      setSnoozeMenuId(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const normalizedQuery = query.trim().toLowerCase();

  const matchesSearch = React.useCallback(
    (item: Notification) => {
      if (!normalizedQuery) return true;
      const copy = taskNoticeCopy(item, locale);
      const kindLabel = t(`notifications.kind.${item.kind}`).toLowerCase();
      return (
        copy.title.toLowerCase().includes(normalizedQuery) ||
        copy.body.toLowerCase().includes(normalizedQuery) ||
        kindLabel.includes(normalizedQuery)
      );
    },
    [locale, normalizedQuery, t],
  );

  const matchesTab = React.useCallback(
    (item: Notification) => {
      if (tab === "all") return true;
      if (tab === "actionable") return isFocusNotification(item);
      if (tab === "saved") return center.preferences.savedIds.includes(item.id);
      if (tab === "messaging") {
        return (
          item.kind === "message" ||
          item.kind === "mention" ||
          item.kind === "friend_request" ||
          item.kind === "huddle"
        );
      }
      return item.kind === "task" || item.kind === "email" || item.kind === "system";
    },
    [center.preferences.savedIds, tab],
  );

  const allUnreadMerged = React.useMemo(
    () => mergeNotifications(center.items.filter((item) => item.readAt === null)),
    [center.items],
  );

  const triageSummary = React.useMemo(
    () => summarizeUnreadTriage(allUnreadMerged),
    [allUnreadMerged],
  );

  const { activeUnread, focusUnread, routineUnread, snoozedGroups } = React.useMemo(() => {
    const matching = mergeNotifications(
      center.items.filter((item) => item.readAt === null && matchesTab(item) && matchesSearch(item)),
    );
    const active: MergedNotice[] = [];
    const snoozed: { group: MergedNotice; until: string }[] = [];
    for (const group of matching) {
      const until = getSnoozedUntil(group.ids, center.preferences.snoozedUntilById, center.nowMs);
      if (until) snoozed.push({ group, until });
      else active.push(group);
    }
    // Sort Focus lane (P0 critical -> P1 high -> P2 standard -> P3 passive), newest-first within each tier
    active.sort((a, b) => {
      const diff =
        priorityRank(classifyClientNotificationPriority(a.head)) -
        priorityRank(classifyClientNotificationPriority(b.head));
      if (diff !== 0) return diff;
      return b.head.createdAt.localeCompare(a.head.createdAt);
    });
    const focus = active.filter((g) => isFocusNotification(g.head));
    const routine = active.filter((g) => !isFocusNotification(g.head));
    return { activeUnread: active, focusUnread: focus, routineUnread: routine, snoozedGroups: snoozed };
  }, [center.items, center.nowMs, center.preferences.snoozedUntilById, matchesSearch, matchesTab]);

  const readGroups = React.useMemo(
    () =>
      mergeNotifications(
        center.items.filter(
          (item) =>
            (tab === "saved" ? true : item.readAt !== null) &&
            matchesTab(item) &&
            matchesSearch(item),
        ),
      )
        .filter((g) => tab !== "saved" || g.head.readAt !== null)
        .slice(0, 10),
    [center.items, matchesSearch, matchesTab, tab],
  );

  const actionableCount = React.useMemo(
    () => allUnreadMerged.filter((g) => isFocusNotification(g.head)).length,
    [allUnreadMerged],
  );

  const total = center.unreadCount + scheduled.notices.length;
  const rail = variant === "rail";
  const searchVisible = showSearch || normalizedQuery.length > 0;
  const showTwoSections = tab === "all" && !normalizedQuery && focusUnread.length > 0 && routineUnread.length > 0;

  const trigger = (
    <Button
      ref={triggerRef}
      variant="ghost"
      size="sm"
      className={NOTIFICATIONS_TRIGGER_CLASS[variant]}
      data-testid="task-notifications-trigger"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? "task-notifications-popover" : undefined}
      aria-label={t("notifications.triggerUnread", { count: total })}
      onClick={() => {
        if (open) close();
        else setOpen(true);
      }}
    >
      <span className="relative flex items-center justify-center">
        {center.preferences.dndEnabled ? (
          <BellOff className="h-4 w-4 text-warning" />
        ) : (
          <Bell className="h-4 w-4" />
        )}
        {total > 0 && (
          <span
            data-testid="task-notifications-badge"
            aria-hidden="true"
            className="absolute -right-2 -top-1.5 min-w-4 rounded-full bg-destructive px-1 text-10 leading-4 text-destructive-foreground"
          >
            {total > 99 ? "99+" : total}
          </span>
        )}
      </span>
    </Button>
  );

  const openNotice = (head: Notification, ids: readonly string[]) => {
    const isWorkspaceNotice =
      head.kind === "message" ||
      head.kind === "mention" ||
      head.kind === "friend_request" ||
      head.kind === "huddle";
    if ((!onOpenMessage || head.threadId || isWorkspaceNotice) && head.readAt === null && !head.actionable) {
      void center.markRead([...ids]);
    }
    close();
    if (isWorkspaceNotice && onOpenWorkspaceMessaging) {
      onOpenWorkspaceMessaging(head.roomId, head.kind, head.huddleId);
    } else if (head.threadId) {
      onOpenThread(head.threadId);
    } else if (onOpenMessage) {
      onOpenMessage(head.id);
    } else {
      setDetail({ ...head, ...taskNoticeCopy(head, locale) });
    }
  };

  const applySnooze = (ids: readonly string[], preset: SnoozePreset) => {
    setSnoozeMenuId(null);
    void center.snooze(ids, preset);
  };

  const renderNoticeCard = ({ head, ids }: MergedNotice) => {
    const copy = taskNoticeCopy(head, locale);
    const compactBody = getCompactNotificationBody(head, copy.body);
    const priority = classifyClientNotificationPriority(head);
    const failed = isFailedTaskNotification(head);
    const saved = isSavedGroup(ids, center.preferences.savedIds);
    const relTime = formatRelativeNotificationTime(head.createdAt, locale, t, new Date(center.nowMs));
    const pinActionsVisible = saved || snoozeMenuId === head.id;
    const isWorkspaceNotice =
      head.kind === "message" ||
      head.kind === "mention" ||
      head.kind === "friend_request" ||
      head.kind === "huddle";
    const destination = isWorkspaceNotice
      ? "workspace"
      : head.threadId
        ? "thread"
        : onOpenMessage
          ? "inbox"
          : "detail";

    return (
      <div
        key={head.id}
        data-testid="notification-item"
        data-kind={head.kind}
        data-priority={priority}
        data-occurrences={ids.length}
        data-actionable={head.actionable ? "true" : "false"}
        data-destination={destination}
        onClick={() => openNotice(head, ids)}
        className={cn(
          "group relative flex w-full cursor-pointer flex-col gap-1 rounded-card border border-border/70 bg-card px-2.5 py-2 text-left transition-colors duration-base hover:bg-muted/60",
          priority === "critical" && "border-l-2 border-l-primary",
          failed && !head.actionable && "border-l-2 border-l-destructive",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-auto min-w-0 flex-1 flex-col items-start justify-start gap-1 whitespace-normal p-0 text-left transition-colors duration-base hover:bg-transparent"
            onClick={(event) => {
              event.stopPropagation();
              openNotice(head, ids);
            }}
          >
            {/* Quiet Metadata Line: Icon + Category + Single Semantic Status + Timestamp */}
            <span className="flex w-full flex-wrap items-center gap-1.5">
              {renderKindIcon(head)}
              <span className="shrink-0 whitespace-nowrap text-10 font-medium text-muted-foreground">
                [{t(`notifications.kind.${head.kind}`)}]
              </span>
              {head.actionable && (
                <Badge tone="attention">{t("notifications.priority.critical")}</Badge>
              )}
              {failed && !head.actionable && (
                <Badge tone="danger">{t("notifications.priority.failed")}</Badge>
              )}
              {ids.length > 1 && (
                <Badge tone="neutral">×{ids.length}</Badge>
              )}
              {saved && (
                <Badge tone="ai">{t("notifications.savedBadge")}</Badge>
              )}
              {relTime && !pinActionsVisible && (
                <time
                  dateTime={head.createdAt}
                  className="ml-auto shrink-0 whitespace-nowrap text-10 text-muted-foreground transition-colors duration-base group-focus-within:hidden group-hover:hidden"
                >
                  {relTime}
                </time>
              )}
            </span>

            {/* Crisp Subject Title */}
            <span className="block w-full break-words text-13 font-medium leading-snug text-popover-foreground">
              {copy.title}
            </span>

            {/* Body Preview — only shown when carrying distinct information (no boilerplate repetition) */}
            {compactBody.length > 0 && (
              <span className="line-clamp-1 block w-full break-words text-11 text-muted-foreground">
                {compactBody}
              </span>
            )}
          </Button>

          {/* Hover / Focus Revealed Quick Triage Toolbar (zero visual noise at rest) */}
          <div
            className={cn(
              "flex shrink-0 items-center gap-0.5 transition-colors duration-base",
              !pinActionsVisible && "sr-only group-focus-within:not-sr-only group-hover:not-sr-only",
            )}
            onClick={(event) => event.stopPropagation()}
          >
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid="notification-item-mark-read"
              aria-label={t("notifications.markItemReadAria")}
              title={t("notifications.markRead")}
              className="h-6 w-6 text-muted-foreground"
              disabled={center.busy}
              onClick={() => void center.markRead([...ids])}
            >
              <Check className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant={snoozeMenuId === head.id ? "secondary" : "ghost"}
              size="icon"
              data-testid="notification-item-snooze"
              aria-label={t("notifications.snoozeAria")}
              title={t("notifications.snoozeAria")}
              className="h-6 w-6 text-muted-foreground"
              onClick={() =>
                setSnoozeMenuId((prev) => (prev === head.id ? null : head.id))
              }
            >
              <Clock className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant={saved ? "secondary" : "ghost"}
              size="icon"
              data-testid="notification-item-save"
              aria-label={
                saved ? t("notifications.unsaveAria") : t("notifications.saveAria")
              }
              title={saved ? t("notifications.unsaveAria") : t("notifications.saveAria")}
              className={cn("h-6 w-6", saved ? "text-primary" : "text-muted-foreground")}
              onClick={() => void center.toggleSaved(ids)}
            >
              <Bookmark className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {/* Inline Snooze Duration Picker */}
        {snoozeMenuId === head.id && (
          <div
            data-testid="notification-snooze-options"
            className="flex flex-wrap items-center gap-1 border-t border-border/60 pt-1.5"
            onClick={(event) => event.stopPropagation()}
          >
            <span className="mr-1 text-10 text-muted-foreground">
              {t("notifications.snoozeAria")}:
            </span>
            {(["30m", "2h", "tomorrow9"] as const).map((preset) => (
              <Button
                key={preset}
                type="button"
                size="sm"
                variant="outline"
                data-testid={`notification-snooze-${preset}`}
                className="h-6 px-2 text-10"
                onClick={() => applySnooze(ids, preset)}
              >
                {t(
                  preset === "30m"
                    ? "notifications.snooze30m"
                    : preset === "2h"
                      ? "notifications.snooze2h"
                      : "notifications.snoozeTomorrow",
                )}
              </Button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className={rail ? "relative flex w-full flex-col items-center" : "relative px-3"}
      data-testid="task-notifications"
      data-variant={variant}
    >
      {rail ? (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>{trigger}</TooltipTrigger>
            <TooltipContent side="right">{t("notifications.triggerUnread", { count: total })}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      ) : (
        trigger
      )}

      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {t("notifications.unread", { count: total })}
      </span>

      {/* Live Toast Banner for high-priority @mentions / Huddle invites */}
      {center.toast && !open && (
        <div
          role="status"
          data-testid="notification-live-toast"
          className="fixed bottom-4 right-4 z-50 flex max-w-sm items-center gap-2.5 rounded-card border border-border bg-popover px-3.5 py-2.5 text-12 shadow-lg"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-popover-foreground">{center.toast.title}</p>
            {onOpenWorkspaceMessaging && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mt-0.5 h-auto p-0 text-11 font-medium text-primary"
                onClick={() => {
                  onOpenWorkspaceMessaging(
                    center.toast?.roomId ?? undefined,
                    center.toast?.kind as Notification["kind"],
                    center.toast?.huddleId,
                  );
                  center.dismissToast();
                }}
              >
                {t("bilingualR13R14.notifications.viewNow")}
              </Button>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("bilingualR13R14.notifications.dismissToastAria")}
            onClick={center.dismissToast}
            className="h-6 w-6 text-muted-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {open && (
        <div
          ref={popoverRef}
          id="task-notifications-popover"
          data-testid="task-notifications-popover"
          role="dialog"
          aria-label={t("notifications.title")}
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              close();
            }
          }}
          className={cn(NOTIFICATIONS_POPOVER_BASE_CLASS, NOTIFICATIONS_POPOVER_CLASS[variant])}
        >
          {/* Clear Dialog Identity Header: "通知" noun title + prominent direct /inbox entry */}
          <div className="flex items-center justify-between gap-1 border-b border-border/60 pb-2">
            <div className="flex items-center gap-1.5 px-1">
              <span className="text-14 font-semibold text-popover-foreground">
                {t("notifications.title")}
              </span>
              {total > 0 && (
                <Badge tone="neutral" className="px-1.5 py-0">
                  {total > 99 ? "99+" : total}
                </Badge>
              )}
              {rail && (
                <Link
                  href="/inbox"
                  data-testid="notifications-open-inbox-header"
                  onClick={close}
                  className="ml-1 inline-flex items-center gap-0.5 rounded-pill border border-border-subtle bg-muted/60 px-2 py-0.5 text-11 font-medium text-popover-foreground transition-colors duration-fast hover:border-control-outline hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>{t("notifications.inbox")}</span>
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              )}
            </div>

            <div className="flex items-center gap-0.5">
              {(center.unreadCount > 0 || activeUnread.length > 0) && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-1.5 text-11 text-muted-foreground"
                  data-testid="notifications-mark-all-read-header"
                  disabled={center.busy}
                  title={t("notifications.markAllRead")}
                  onClick={() => void center.markRead()}
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>{t("notifications.markAllRead")}</span>
                </Button>
              )}
              <Button
                type="button"
                size="icon"
                variant={searchVisible ? "secondary" : "ghost"}
                className="h-7 w-7"
                data-testid="notifications-search-toggle"
                aria-label={t("notifications.searchToggleAria")}
                title={t("notifications.searchToggleAria")}
                onClick={() => {
                  if (showSearch && query.length > 0) setQuery("");
                  setShowSearch((v) => !v);
                }}
              >
                <Search className="h-3.5 w-3.5" />
              </Button>
              {allUnreadMerged.length > 0 && (
                <Button
                  type="button"
                  size="icon"
                  variant={showAiDigest ? "secondary" : "ghost"}
                  className="h-7 w-7"
                  data-testid="notifications-ai-toggle"
                  aria-label={t("bilingualR13R14.notifications.aiDigestAria")}
                  title={t("bilingualR13R14.notifications.aiDigestTitle")}
                  onClick={() => setShowAiDigest((v) => !v)}
                >
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                </Button>
              )}
              <Button
                type="button"
                size="icon"
                variant={showPrefs ? "secondary" : "ghost"}
                className="h-7 w-7"
                data-testid="notifications-prefs-toggle"
                aria-label={t("bilingualR13R14.notifications.prefsAria")}
                title={t("bilingualR13R14.notifications.prefsTitle")}
                onClick={() => setShowPrefs((v) => !v)}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {/* On-Demand Instant Search Bar (only shown when toggled or actively searching) */}
          {searchVisible && (
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                ref={searchInputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("notifications.searchPlaceholder")}
                aria-label={t("notifications.searchPlaceholder")}
                data-testid="notifications-search-input"
                className="h-8 pl-8 pr-7 text-12"
              />
              {query.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  data-testid="notifications-search-clear"
                  aria-label={t("notifications.searchClearAria")}
                  className="absolute right-1 h-6 w-6 text-muted-foreground"
                  onClick={() => setQuery("")}
                >
                  <X className="h-3 w-3" />
                </Button>
              )}
            </div>
          )}

          {/* AI Structured Catch-Up Digest */}
          {showAiDigest && allUnreadMerged.length > 0 && (
            <AiTriageDigestCard
              unreadGroupCount={allUnreadMerged.length}
              summary={triageSummary}
              busy={center.busy}
              onOpenGroup={(group) => openNotice(group.head, group.ids)}
              onSweepPassiveReceipts={(ids) => void center.markRead(ids)}
            />
          )}

          {/* Notification Strategy & Aliyun DirectMail Control Panel */}
          {showPrefs && (
            <NotificationStrategyPanel
              preferences={center.preferences}
              onUpdatePreferences={center.updatePreferences}
              onToggleMutedKind={center.toggleMutedKind}
              onToggleEmailKind={center.toggleEmailKind}
              onSetEmailMode={center.setEmailMode}
            />
          )}

          {/* Clean 4-Tab Non-Overlapping Filter Bar (+ Saved when non-empty) */}
          <div className="flex flex-wrap gap-1" data-testid="notifications-filter-pills">
            {(
              [
                { id: "all", label: t("bilingualR13R14.notifications.filterAll"), count: 0 },
                { id: "actionable", label: t("notifications.filter.actionable"), count: actionableCount },
                { id: "messaging", label: t("notifications.filter.comms"), count: 0 },
                { id: "task", label: t("notifications.filter.tasks"), count: 0 },
                ...(center.preferences.savedIds.length > 0 || tab === "saved"
                  ? [{ id: "saved" as const, label: t("notifications.filter.saved"), count: center.preferences.savedIds.length }]
                  : []),
              ] as const
            ).map((item) => (
              <Button
                key={item.id}
                type="button"
                size="sm"
                variant={tab === item.id ? "primary" : "ghost"}
                data-testid={`notifications-filter-${item.id}`}
                onClick={() => setTab(item.id)}
                className={cn(
                  "h-6 gap-1 rounded-full px-2.5 py-0 text-11",
                  tab !== item.id && "bg-muted text-muted-foreground",
                )}
              >
                <span>{item.label}</span>
                {item.count > 0 && <span className="text-10">({item.count})</span>}
              </Button>
            ))}
          </div>

          {/* Loading / Dependency Failure States */}
          {center.loading && center.items.length === 0 && (
            <div data-testid="loading" className="flex flex-col gap-2 py-2 animate-pulse">
              <div className="h-12 rounded-control bg-muted" />
              <div className="h-12 rounded-control bg-muted" />
            </div>
          )}

          {center.failed && (
            <div
              role="status"
              data-testid="err-notifications-refresh"
              className="flex items-center justify-between gap-2 rounded-control border border-border bg-muted/40 px-2.5 py-1.5 text-11 text-muted-foreground"
            >
              <span>{t("notifications.refreshFailed")}</span>
              <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-11" onClick={() => void center.refresh()}>
                {t("bilingualR13R14.common.retry")}
              </Button>
            </div>
          )}
          {scheduled.failed && (
            <p role="status" className="text-11 text-muted-foreground">
              {t("notifications.scheduleSyncFailed")}
            </p>
          )}

          {/* Scheduled Run Notices */}
          {scheduled.notices.map((notice) => (
            <div
              key={notice.factId}
              className="flex items-center justify-between gap-2 rounded-control border border-border bg-card p-2"
              data-testid="schedule-notification"
            >
              <Button
                variant="ghost"
                size="sm"
                className="h-auto min-w-0 justify-start whitespace-normal p-1 text-left text-12"
                onClick={() => {
                  const title = t(
                    notice.code === "authorization_revoked"
                      ? "notifications.scheduleRevoked"
                      : "notifications.scheduleFailed",
                  );
                  close();
                  setDetail({ title, body: "" });
                }}
              >
                {t(
                  notice.code === "authorization_revoked"
                    ? "notifications.scheduleRevoked"
                    : "notifications.scheduleFailed",
                )}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 shrink-0 px-2 text-11"
                disabled={scheduled.busy}
                onClick={() => void scheduled.markRead(notice.factId)}
              >
                {t("notifications.markRead")}
              </Button>
            </div>
          ))}
          {scheduled.cursor && (
            <Button variant="ghost" size="sm" onClick={() => void scheduled.refresh(scheduled.cursor)}>
              {t("notifications.nextScheduled")}
            </Button>
          )}

          {/* Empty State */}
          {!center.loading && total === 0 && readGroups.length === 0 && (
            <div
              data-testid="empty"
              className="flex flex-col items-center gap-1.5 rounded-card border border-dashed border-border px-3 py-6 text-center"
            >
              <Bell className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <p className="text-12 font-medium text-popover-foreground">{t("notifications.empty")}</p>
              <p className="text-11 text-muted-foreground">{t("notifications.emptyHint")}</p>
            </div>
          )}

          {!center.loading &&
            (total > 0 || center.items.length > 0) &&
            activeUnread.length === 0 &&
            snoozedGroups.length === 0 &&
            readGroups.length === 0 && (
              <div
                data-testid="notifications-filtered-empty"
                className="flex flex-col items-center gap-2 rounded-card border border-dashed border-border px-3 py-5 text-center"
              >
                <p className="text-12 text-muted-foreground">
                  {total === 0 ? t("notifications.empty") : t("notifications.filteredEmpty")}
                </p>
                {(tab !== "all" || normalizedQuery.length > 0) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-11"
                    onClick={() => {
                      setTab("all");
                      setQuery("");
                    }}
                  >
                    {t("notifications.resetFilter")}
                  </Button>
                )}
              </div>
            )}

          {/* Structured Notification Feed: Two Explicit Sections when both Focus & Updates exist */}
          {showTwoSections ? (
            <div className="space-y-3">
              <div className="space-y-1.5" data-testid="notifications-focus-group">
                <div className="flex items-center justify-between px-1 text-11 font-medium text-muted-foreground">
                  <span>
                    {t("notifications.focusSection")} · {focusUnread.length}
                  </span>
                </div>
                <div className="space-y-1.5">{focusUnread.map(renderNoticeCard)}</div>
              </div>

              <div className="space-y-1.5" data-testid="notifications-updates-group">
                <div className="flex items-center justify-between px-1 text-11 font-medium text-muted-foreground">
                  <span>
                    {t("notifications.updatesSection")} · {routineUnread.length}
                  </span>
                  {triageSummary.passiveReceiptIds.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      data-testid="notifications-inline-sweep-receipts"
                      disabled={center.busy}
                      title={t("notifications.sweepReceiptsHint")}
                      className="h-5 px-1.5 text-11 text-primary"
                      onClick={() => void center.markRead(triageSummary.passiveReceiptIds)}
                    >
                      {t("notifications.sweepReceipts")}
                    </Button>
                  )}
                </div>
                <div className="space-y-1.5">{routineUnread.map(renderNoticeCard)}</div>
              </div>
            </div>
          ) : (
            activeUnread.length > 0 && (
              <div className="space-y-1.5">
                {triageSummary.passiveReceiptIds.length >= 2 && tab === "all" && !normalizedQuery && (
                  <div className="flex items-center justify-between px-1 text-11 text-muted-foreground">
                    <span>
                      {t("notifications.updatesSection")} · {routineUnread.length}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      data-testid="notifications-inline-sweep-receipts"
                      disabled={center.busy}
                      title={t("notifications.sweepReceiptsHint")}
                      className="h-5 px-1.5 text-11 text-primary"
                      onClick={() => void center.markRead(triageSummary.passiveReceiptIds)}
                    >
                      {t("notifications.sweepReceipts")}
                    </Button>
                  </div>
                )}
                {activeUnread.map(renderNoticeCard)}
              </div>
            )
          )}

          {/* Snoozed Notifications Drawer */}
          {snoozedGroups.length > 0 && (
            <details data-testid="notifications-snoozed-section" className="rounded-control border border-border/60 bg-muted/30 p-2 text-11">
              <summary className="cursor-pointer font-medium text-muted-foreground">
                {t("notifications.snoozedSection", { count: snoozedGroups.length })}
              </summary>
              <div className="mt-1.5 space-y-1">
                {snoozedGroups.map(({ group, until }) => (
                  <div
                    key={group.head.id}
                    data-testid="snoozed-notification-item"
                    className="flex items-center justify-between gap-2 rounded-control bg-card px-2 py-1.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-12 font-medium text-popover-foreground">
                        {taskNoticeCopy(group.head, locale).title}
                      </p>
                      <p className="text-10 text-muted-foreground">
                        {t("notifications.snoozedUntil", {
                          time: new Intl.DateTimeFormat(locale, {
                            hour: "2-digit",
                            minute: "2-digit",
                          }).format(new Date(until)),
                        })}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid="notification-unsnooze"
                      className="h-6 shrink-0 px-2 text-10"
                      onClick={() => void center.unsnooze(group.ids)}
                    >
                      {t("notifications.unsnooze")}
                    </Button>
                  </div>
                ))}
              </div>
            </details>
          )}

          {readGroups.length > 0 && (
            <details className="rounded-control border border-border/50 bg-muted/20 p-2 text-11 text-muted-foreground">
              <summary className="cursor-pointer font-medium">{t("notifications.recentRead")}</summary>
              <div className="mt-1.5 space-y-1">
                {readGroups.map(({ head, ids }) => (
                  <Button
                    key={head.id}
                    variant="ghost"
                    size="sm"
                    className="h-auto w-full justify-start whitespace-normal px-2 py-1 text-left text-12"
                    onClick={() => openNotice(head, ids)}
                  >
                    [{t(`notifications.kind.${head.kind}`)}] {taskNoticeCopy(head, locale).title}
                    {ids.length > 1 ? ` ×${ids.length}` : ""}
                  </Button>
                ))}
              </div>
            </details>
          )}

          {/* Dedicated Footer Navigation to Full-Page Inbox (clean separation from dialog heading) */}
          {rail && (
            <div className="border-t border-border/60 pt-2">
              <Link
                href="/inbox"
                data-testid="notifications-open-inbox-footer"
                className="flex w-full items-center justify-between rounded-control border border-border-subtle bg-muted/50 px-2.5 py-1.5 text-12 font-medium text-popover-foreground transition-colors duration-base hover:border-control-outline hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={close}
              >
                <span>{t("notifications.viewAllInbox")}</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>
      )}

      <Dialog
        open={detail !== null}
        onOpenChange={(next) => {
          if (!next) setDetail(null);
        }}
      >
        {detail && (
          <DialogContent
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              triggerRef.current?.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle className="break-words">{detail.title}</DialogTitle>
              <DialogDescription className="whitespace-pre-wrap break-words">
                {detail.body || t("notifications.title")}
              </DialogDescription>
            </DialogHeader>
            {detail.inboxInviteId && (
              <Button asChild variant="primary">
                <a
                  href={`${orgAdmin.INVITATION_ACTIVATION_PATH}?${orgAdmin.INBOX_INVITE_PARAM}=${encodeURIComponent(detail.inboxInviteId)}`}
                >
                  {t("notifications.openInvitation")}
                </a>
              </Button>
            )}
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
