"use client";
import { taskNoticeCopy } from "@/lib/i18n/task-notice";
import { useBrowserTitle } from "@/components/system/browser-title";
import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  AtSign,
  Bookmark,
  Check,
  CheckCircle2,
  Clock,
  Inbox,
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
import { NotificationId, operations, type Notification } from "@repo/contracts/notifications";
import { apiRequest } from "@/lib/api-client";
import { orgAdmin } from "@repo/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NotificationStrategyPanel } from "@/components/chat/workbench/notification-strategy-panel";
import { useOptionalSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import {
  classifyClientNotificationPriority,
  formatRelativeNotificationTime,
  getCompactNotificationBody,
  getSnoozedUntil,
  isFailedTaskNotification,
  isFocusNotification,
  type SnoozePreset,
} from "@/lib/notifications/notification-triage";
import { useNotificationCenter } from "@/lib/notifications/use-notification-center";
import { workbenchThreadPath } from "@/lib/chat-workbench/project-scope";
import { cn } from "@/lib/utils";

type InboxFilter = "all" | "unread" | "actionable" | "email" | "task" | "saved" | "snoozed";

function renderInboxKindIcon(item: Pick<Notification, "kind" | "title" | "actionable">) {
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

export function InboxScreen({ initialMessage }: { initialMessage?: string }) {
  const session = useOptionalSession()?.session;
  return (
    <InboxContent
      key={JSON.stringify([session?.userId, session?.currentOrgId, session?.sessionToken])}
      token={session?.sessionToken}
      initialMessage={initialMessage}
    />
  );
}

function InboxContent({ token, initialMessage }: { token?: string; initialMessage?: string }) {
  const { t, locale } = useI18n();
  const center = useNotificationCenter(token);
  const { items, unreadCount, failed, busy, loading, refresh, markRead } = center;
  const [selectedId, setSelectedId] = React.useState(initialMessage);
  const [reading, setReading] = React.useState(Boolean(initialMessage));
  const [filter, setFilter] = React.useState<InboxFilter>("all");
  const [query, setQuery] = React.useState("");
  const [strategyOpen, setStrategyOpen] = React.useState(false);
  const [snoozeOpen, setSnoozeOpen] = React.useState(false);
  const [savedMessage, setSavedMessage] = React.useState<Notification | null>(null);
  const [finishedLookupId, setFinishedLookupId] = React.useState<string | null>(null);

  const listed = items.find((item) => item.id === selectedId);
  const selected = listed ?? (savedMessage?.id === selectedId ? savedMessage : null);
  useBrowserTitle(selected?.title);

  React.useEffect(() => {
    if (listed) setSavedMessage(listed);
  }, [listed]);

  React.useEffect(() => {
    setSnoozeOpen(false);
  }, [selectedId]);

  React.useEffect(() => {
    if (loading || listed || !token || !selectedId || !NotificationId.safeParse(selectedId).success) return;
    const controller = new AbortController();
    void apiRequest<unknown>(operations.get.path.replace(":id", encodeURIComponent(selectedId)), {
      sessionToken: token,
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    })
      .then((raw) => {
        const item = operations.get.out.parse(raw);
        if (item.id !== selectedId) throw new Error("notification_id_mismatch");
        if (!controller.signal.aborted) {
          setSavedMessage(item);
          setFinishedLookupId(selectedId);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFinishedLookupId(selectedId);
      });
    return () => controller.abort();
  }, [loading, listed, token, selectedId]);

  const lookingUp =
    selectedId && NotificationId.safeParse(selectedId).success && finishedLookupId !== selectedId;
  const needsRead = selected?.readAt === null && !selected.actionable;
  React.useEffect(() => {
    if (reading && needsRead && selectedId) void markRead([selectedId]);
  }, [reading, needsRead, selectedId, markRead]);

  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const normalizedQuery = query.trim().toLowerCase();

  const focusUnreadItems = React.useMemo(
    () =>
      [...items]
        .filter((item) => item.readAt === null && isFocusNotification(item))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [items],
  );

  const snoozedCount = React.useMemo(
    () =>
      items.filter((item) =>
        Boolean(getSnoozedUntil([item.id], center.preferences.snoozedUntilById, center.nowMs)),
      ).length,
    [center.nowMs, center.preferences.snoozedUntilById, items],
  );

  const messages = React.useMemo(() => {
    const sorted = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return sorted.filter((item) => {
      const snoozeUntil = getSnoozedUntil([item.id], center.preferences.snoozedUntilById, center.nowMs);
      if (filter === "unread" && item.readAt !== null) return false;
      if (filter === "actionable" && !isFocusNotification(item)) return false;
      if (filter === "saved" && !center.preferences.savedIds.includes(item.id)) return false;
      if (filter === "snoozed" && !snoozeUntil) return false;
      if (filter === "email" && item.kind !== "email") return false;
      if (filter === "task" && item.kind !== "task") return false;
      if (normalizedQuery) {
        const copy = taskNoticeCopy(item, locale);
        const kindText = t(`notifications.kind.${item.kind}`).toLowerCase();
        if (
          !copy.title.toLowerCase().includes(normalizedQuery) &&
          !copy.body.toLowerCase().includes(normalizedQuery) &&
          !kindText.includes(normalizedQuery)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [center.nowMs, center.preferences.savedIds, center.preferences.snoozedUntilById, filter, items, locale, normalizedQuery, t]);

  const passiveReceiptIds = React.useMemo(
    () =>
      items
        .filter((item) => item.readAt === null && classifyClientNotificationPriority(item) === "passive")
        .map((item) => item.id),
    [items],
  );

  const selectedSaved = selected ? center.preferences.savedIds.includes(selected.id) : false;
  const selectedSnoozeUntil = selected
    ? getSnoozedUntil([selected.id], center.preferences.snoozedUntilById, center.nowMs)
    : null;

  return (
    <div className="flex min-h-full min-w-0 flex-col md:h-full">
      <header className="flex flex-col gap-3 border-b border-border bg-card/60 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Inbox aria-hidden className="h-5 w-5 text-primary" />
            <h1 className="text-20 font-semibold text-background-foreground">{t("notifications.inbox")}</h1>
            <Badge tone={unreadCount > 0 ? "primary" : "neutral"}>
              {t("notifications.unread", { count: unreadCount })}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {passiveReceiptIds.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                data-testid="inbox-sweep-receipts"
                title={t("notifications.sweepReceiptsHint")}
                disabled={busy}
                onClick={() => void markRead(passiveReceiptIds)}
              >
                {t("notifications.sweepReceipts")} ({passiveReceiptIds.length})
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="inbox-strategy-open"
              onClick={() => setStrategyOpen(true)}
            >
              <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />
              {t("notifications.strategy.openButton")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || unreadCount === 0}
              onClick={() => void markRead()}
            >
              {t("notifications.markAllRead")}
            </Button>
          </div>
        </div>

        {/* Clean Filter Tabs with Live Counts + Search Input */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1" data-testid="inbox-filter-tabs">
            {(
              [
                { id: "all", label: t("bilingualR13R14.notifications.filterAll"), count: 0 },
                { id: "unread", label: t("bilingualR13R14.notifications.filterUnread"), count: unreadCount },
                { id: "actionable", label: t("notifications.filter.actionable"), count: focusUnreadItems.length },
                { id: "email", label: t("notifications.filter.email"), count: 0 },
                { id: "task", label: t("bilingualR13R14.notifications.filterTask"), count: 0 },
                ...(center.preferences.savedIds.length > 0 || filter === "saved"
                  ? [{ id: "saved" as const, label: t("notifications.filter.saved"), count: center.preferences.savedIds.length }]
                  : []),
                ...(snoozedCount > 0 || filter === "snoozed"
                  ? [{ id: "snoozed" as const, label: t("notifications.filter.snoozed"), count: snoozedCount }]
                  : []),
              ] as const
            ).map((tabItem) => (
              <Button
                key={tabItem.id}
                type="button"
                size="sm"
                data-testid={`inbox-filter-${tabItem.id}`}
                variant={filter === tabItem.id ? "primary" : "ghost"}
                className={cn(
                  "h-7 gap-1 rounded-full px-3 text-12",
                  filter !== tabItem.id && "bg-muted text-muted-foreground",
                )}
                onClick={() => setFilter(tabItem.id)}
              >
                <span>{tabItem.label}</span>
                {tabItem.count > 0 && <span className="text-11">({tabItem.count})</span>}
              </Button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("notifications.searchPlaceholder")}
              aria-label={t("notifications.searchPlaceholder")}
              data-testid="inbox-search-input"
              className="h-8 pl-8 pr-7 text-12"
            />
            {query.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("notifications.searchClearAria")}
                className="absolute right-1 top-1 h-6 w-6 text-muted-foreground"
                onClick={() => setQuery("")}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </header>

      {failed && (
        <div
          role="status"
          data-testid="err-inbox-refresh"
          className="flex items-center gap-3 border-b border-border px-5 py-2 text-13"
        >
          {t("notifications.refreshFailed")}
          <Button size="sm" variant="ghost" onClick={() => void refresh()}>
            {t("state.retry")}
          </Button>
        </div>
      )}

      <div className="grid min-w-0 flex-1 md:min-h-0 md:grid-cols-[minmax(18rem,25rem)_minmax(0,1fr)]">
        <nav
          aria-label={t("notifications.inbox")}
          className={cn(
            "min-w-0 border-border md:block md:overflow-y-auto md:border-r",
            reading && "hidden",
          )}
        >
          {loading ? (
            <div data-testid="loading" className="space-y-3 p-5">
              <p role="status" className="text-13 text-muted-foreground">
                {t("notifications.loading")}
              </p>
              <div className="h-14 animate-pulse rounded-card bg-muted" />
              <div className="h-14 animate-pulse rounded-card bg-muted" />
            </div>
          ) : messages.length === 0 && !failed ? (
            <div data-testid="empty" className="p-6 text-center">
              <p className="text-13 text-muted-foreground">
                {items.length === 0 ? t("notifications.noMessages") : t("notifications.filteredEmpty")}
              </p>
              {items.length > 0 && (filter !== "all" || normalizedQuery.length > 0) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  onClick={() => {
                    setFilter("all");
                    setQuery("");
                  }}
                >
                  {t("notifications.resetFilter")}
                </Button>
              )}
            </div>
          ) : null}

          {messages.map((item) => {
            const copy = taskNoticeCopy(item, locale);
            const compactBody = getCompactNotificationBody(item, copy.body);
            const isUnread = item.readAt === null;
            const isFailed = isFailedTaskNotification(item);
            const isSaved = center.preferences.savedIds.includes(item.id);
            const snoozeUntil = getSnoozedUntil([item.id], center.preferences.snoozedUntilById, center.nowMs);
            const relTime = formatRelativeNotificationTime(item.createdAt, locale, t, new Date(center.nowMs));

            return (
              <button
                key={item.id}
                type="button"
                aria-current={item.id === selectedId ? "true" : undefined}
                onClick={() => {
                  setSelectedId(item.id);
                  setReading(true);
                }}
                className={cn(
                  "block w-full min-w-0 border-b border-border px-4 py-3 text-left transition-colors duration-base hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isUnread ? "bg-card" : "bg-muted/20",
                  isUnread && item.actionable && "border-l-2 border-l-primary",
                  isUnread && isFailed && !item.actionable && "border-l-2 border-l-destructive",
                  item.id === selectedId && "bg-muted",
                )}
              >
                <span className="flex flex-wrap items-center justify-between gap-2 text-11 text-muted-foreground">
                  <span className="flex flex-wrap items-center gap-1.5">
                    {isUnread && (
                      <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
                    )}
                    {renderInboxKindIcon(item)}
                    <span className="font-medium">{t(`notifications.kind.${item.kind}`)}</span>
                    {item.actionable && (
                      <Badge tone="attention">{t("notifications.priority.critical")}</Badge>
                    )}
                    {isFailed && !item.actionable && (
                      <Badge tone="danger">{t("notifications.priority.failed")}</Badge>
                    )}
                    {isSaved && <Badge tone="ai">{t("notifications.savedBadge")}</Badge>}
                    {snoozeUntil && <Badge tone="outline">{t("notifications.filter.snoozed")}</Badge>}
                  </span>
                  <time dateTime={item.createdAt} title={date.format(new Date(item.createdAt))}>
                    {relTime || date.format(new Date(item.createdAt))}
                  </time>
                </span>
                <span
                  className={cn(
                    "mt-1 block break-words text-13 leading-snug",
                    isUnread ? "font-semibold text-background-foreground" : "font-normal text-muted-foreground",
                  )}
                >
                  {isUnread && (
                    <span className="sr-only">{t("notifications.unread", { count: 1 })} </span>
                  )}
                  {copy.title}
                </span>
                {compactBody.length > 0 && (
                  <span className="mt-0.5 line-clamp-1 block break-words text-12 text-muted-foreground">
                    {compactBody}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <section
          aria-label={t("notifications.messageDetails")}
          className={cn(
            "min-w-0 px-5 py-6 md:block md:overflow-y-auto lg:px-10",
            !reading && "hidden",
          )}
        >
          <Button variant="ghost" size="sm" className="mb-4 md:hidden" onClick={() => setReading(false)}>
            <ArrowLeft aria-hidden className="h-4 w-4" />
            {t("notifications.backToMessages")}
          </Button>
          {selected ? (
            <article className="mx-auto max-w-3xl space-y-5">
              <div className="space-y-3 border-b border-border pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="neutral">{t(`notifications.kind.${selected.kind}`)}</Badge>
                  {selected.actionable && (
                    <Badge tone="attention">
                      <ShieldAlert className="h-3 w-3" />
                      {t("notifications.priority.critical")}
                    </Badge>
                  )}
                  {isFailedTaskNotification(selected) && !selected.actionable && (
                    <Badge tone="danger">
                      <AlertTriangle className="h-3 w-3" />
                      {t("notifications.priority.failed")}
                    </Badge>
                  )}
                  {selectedSaved && <Badge tone="ai">{t("notifications.savedBadge")}</Badge>}
                </div>

                <h2 className="break-words text-20 font-semibold text-background-foreground">
                  {taskNoticeCopy(selected, locale).title}
                </h2>
                <time className="block text-12 text-muted-foreground" dateTime={selected.createdAt}>
                  {date.format(new Date(selected.createdAt))}
                </time>

                {/* Primary Destination CTA + Clean Secondary Triage Toolbar */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {selected.inboxInviteId && (
                    <Button asChild size="sm" variant="primary">
                      <Link
                        href={`${orgAdmin.INVITATION_ACTIVATION_PATH}?${orgAdmin.INBOX_INVITE_PARAM}=${encodeURIComponent(selected.inboxInviteId)}`}
                      >
                        {t("notifications.openInvitation")}
                      </Link>
                    </Button>
                  )}
                  {selected.threadId && (
                    <Button asChild size="sm" variant="primary">
                      <Link href={workbenchThreadPath(selected.threadId, null)}>
                        {t("notifications.openConversation")}
                      </Link>
                    </Button>
                  )}
                  {selected.roomId && (
                    <Button asChild size="sm" variant="primary">
                      <Link
                        href={
                          selected.kind === "huddle" && selected.huddleId
                            ? `/workspace/messages?room=${encodeURIComponent(selected.roomId)}&meeting=${encodeURIComponent(selected.huddleId)}`
                            : `/workspace/messages?room=${encodeURIComponent(selected.roomId)}`
                        }
                      >
                        {selected.kind === "huddle"
                          ? t("notifications.joinHuddleNow")
                          : t("notifications.openWorkspaceRoom")}
                      </Link>
                    </Button>
                  )}

                  {selected.readAt === null && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid="inbox-detail-mark-read"
                      disabled={busy}
                      onClick={() => void markRead([selected.id])}
                    >
                      <Check className="mr-1 h-3.5 w-3.5" />
                      {t("notifications.markRead")}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant={selectedSaved ? "secondary" : "outline"}
                    data-testid="inbox-detail-save"
                    onClick={() => void center.toggleSaved([selected.id])}
                  >
                    <Bookmark className="mr-1 h-3.5 w-3.5" />
                    {selectedSaved ? t("notifications.unsaveAria") : t("notifications.saveAria")}
                  </Button>
                  {selectedSnoozeUntil ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid="inbox-detail-unsnooze"
                      onClick={() => void center.unsnooze([selected.id])}
                    >
                      <Clock className="mr-1 h-3.5 w-3.5" />
                      {t("notifications.unsnooze")}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant={snoozeOpen ? "secondary" : "outline"}
                      data-testid="inbox-detail-snooze-toggle"
                      onClick={() => setSnoozeOpen((v) => !v)}
                    >
                      <Clock className="mr-1 h-3.5 w-3.5" />
                      {t("notifications.snoozeAria")}
                    </Button>
                  )}
                </div>

                {snoozeOpen && !selectedSnoozeUntil && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {(["30m", "2h", "tomorrow9"] as readonly SnoozePreset[]).map((preset) => (
                      <Button
                        key={preset}
                        type="button"
                        size="sm"
                        variant="outline"
                        data-testid={`inbox-detail-snooze-${preset}`}
                        onClick={() => {
                          setSnoozeOpen(false);
                          void center.snooze([selected.id], preset);
                        }}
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

              <p className="whitespace-pre-wrap break-words text-14 leading-relaxed text-background-foreground">
                {taskNoticeCopy(selected, locale).body}
              </p>
            </article>
          ) : loading || lookingUp ? (
            <p className="text-14 text-muted-foreground">{t("notifications.loading")}</p>
          ) : selectedId && !failed ? (
            <p className="text-14 text-muted-foreground">{t("notifications.messageUnavailable")}</p>
          ) : (
            /* Executive Triage Overview Card in Resting Right Pane (eliminates confusing blank void) */
            <div
              data-testid="inbox-triage-overview"
              className="mx-auto max-w-2xl space-y-4 rounded-card border border-border bg-card p-6"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
                  <h2 className="text-16 font-semibold text-card-foreground">
                    {t("notifications.inboxOverviewTitle")}
                  </h2>
                </div>
                <p className="text-13 text-muted-foreground">
                  {t("notifications.inboxOverviewDesc")}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-control border border-border/70 bg-muted/30 p-3">
                  <span className="block text-11 text-muted-foreground">
                    {t("notifications.focusSection")}
                  </span>
                  <span className="mt-1 block text-20 font-semibold text-card-foreground">
                    {focusUnreadItems.length}
                  </span>
                </div>
                <div className="rounded-control border border-border/70 bg-muted/30 p-3">
                  <span className="block text-11 text-muted-foreground">
                    {t("notifications.updatesSection")}
                  </span>
                  <span className="mt-1 block text-20 font-semibold text-card-foreground">
                    {passiveReceiptIds.length}
                  </span>
                </div>
                <div className="rounded-control border border-border/70 bg-muted/30 p-3">
                  <span className="block text-11 text-muted-foreground">
                    {t("notifications.filter.email")}
                  </span>
                  <span className="mt-1 truncate block text-13 font-medium text-card-foreground">
                    {t(`notifications.strategy.emailMode.${center.preferences.emailMode}`)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {focusUnreadItems[0] && (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    data-testid="inbox-overview-open-top"
                    onClick={() => {
                      setSelectedId(focusUnreadItems[0]!.id);
                      setReading(true);
                    }}
                  >
                    {t("notifications.inboxOpenTopFocus")}
                  </Button>
                )}
                {passiveReceiptIds.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void markRead(passiveReceiptIds)}
                  >
                    {t("notifications.sweepReceipts")} ({passiveReceiptIds.length})
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setStrategyOpen(true)}
                >
                  <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />
                  {t("notifications.strategy.openButton")}
                </Button>
              </div>

              <p className="border-t border-border/60 pt-3 text-12 text-muted-foreground">
                {t("notifications.selectMessage")}
              </p>
            </div>
          )}
        </section>
      </div>

      <Dialog open={strategyOpen} onOpenChange={setStrategyOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("notifications.strategy.dialogTitle")}</DialogTitle>
            <DialogDescription>{t("notifications.strategy.dialogDesc")}</DialogDescription>
          </DialogHeader>
          <NotificationStrategyPanel
            preferences={center.preferences}
            onUpdatePreferences={center.updatePreferences}
            onToggleMutedKind={center.toggleMutedKind}
            onToggleEmailKind={center.toggleEmailKind}
            onSetEmailMode={center.setEmailMode}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
