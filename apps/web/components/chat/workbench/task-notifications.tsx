"use client";
import { taskNoticeCopy } from "@/lib/i18n/task-notice";
import * as React from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n/provider";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { orgAdmin } from "@repo/contracts";
import { Bell, BellOff, CheckCheck, SlidersHorizontal, Sparkles, Volume2, VolumeX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useIntervalFocusRefresh } from "@/lib/chat-workbench/use-interval-focus-refresh";
import { useNotificationCenter } from "@/lib/notifications/use-notification-center";
import { useScheduleNotifications } from "@/lib/chat-workbench/use-schedule-notifications";
import { requestDesktopNotificationPermission } from "@/lib/workspace-messaging/audio-cues";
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
  "absolute z-50 space-y-2 overflow-y-auto rounded-control border border-border bg-popover p-2 shadow-md";
export const NOTIFICATIONS_POPOVER_CLASS = {
  rail: "bottom-0 left-full ml-2 max-h-[min(70vh,20rem)] w-72",
  sidebar: "left-3 right-3 mt-1 max-h-80",
} as const;

export interface MergedNotice { readonly head: Notification; readonly ids: readonly string[] }
export function mergeNotifications(items: readonly Notification[]): MergedNotice[] {
  const order: (MergedNotice & { ids: string[] })[] = [];
  const index = new Map<string, MergedNotice & { ids: string[] }>();
  for (const item of items) {
    const key = JSON.stringify([item.kind, item.threadId, item.title, item.inboxInviteId ?? (item.threadId ? null : item.body)]);
    const seen = index.get(key);
    if (seen) { seen.ids.push(item.id); continue; }
    const fresh = { head: item, ids: [item.id] };
    index.set(key, fresh);
    order.push(fresh);
  }
  return order;
}

type FilterTab = "all" | "unread" | "messaging" | "huddle" | "task";

export function TaskNotifications({
  sessionToken,
  onOpenThread,
  onOpenMessage,
  onOpenWorkspaceMessaging,
  onRefresh,
  variant = "sidebar",
}: TaskNotificationsProps) {
  const { t, locale } = useI18n();
  const center = useNotificationCenter(sessionToken);
  const scheduled = useScheduleNotifications("global", sessionToken);
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState<FilterTab>("all");
  const [showPrefs, setShowPrefs] = React.useState(false);
  const [showAiDigest, setShowAiDigest] = React.useState(false);
  const [detail, setDetail] = React.useState<Pick<Notification, "title" | "body" | "inboxInviteId"> | null>(null);
  React.useEffect(() => setDetail(null), [sessionToken]);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const popoverRef = React.useRef<HTMLDivElement | null>(null);
  useIntervalFocusRefresh(onRefresh);

  React.useEffect(() => { if (open) popoverRef.current?.focus(); }, [open]);
  const close = React.useCallback(() => { setOpen(false); triggerRef.current?.focus(); }, []);
  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (popoverRef.current?.contains(target ?? null) || triggerRef.current?.contains(target ?? null)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const matchesTab = React.useCallback((item: Notification) => {
    if (tab === "all") return true;
    if (tab === "unread") return item.readAt === null;
    if (tab === "messaging") return item.kind === "message" || item.kind === "mention" || item.kind === "friend_request";
    if (tab === "huddle") return item.kind === "huddle";
    return item.kind === "task" || item.kind === "email" || item.kind === "system";
  }, [tab]);

  const unread = React.useMemo(
    () => mergeNotifications(center.items.filter((item) => item.readAt === null && matchesTab(item))),
    [center.items, matchesTab],
  );
  const read = React.useMemo(
    () => mergeNotifications(center.items.filter((item) => item.readAt !== null && matchesTab(item))).slice(0, 10),
    [center.items, matchesTab],
  );
  const total = center.unreadCount + scheduled.notices.length;
  const rail = variant === "rail";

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
      onClick={() => { if (open) close(); else setOpen(true); }}
    >
      <span className="relative flex items-center justify-center">
        {center.preferences.dndEnabled ? <BellOff className="h-4 w-4 text-warning" /> : <Bell className="h-4 w-4" />}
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
      head.kind === "message" || head.kind === "mention" || head.kind === "friend_request" || head.kind === "huddle";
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
      ) : trigger}

      <span className="sr-only" aria-live="polite" aria-atomic="true">{t("notifications.unread", { count: total })}</span>

      {/* Live Toast Banner for high-priority @mentions / Huddle invites */}
      {center.toast && !open && (
        <div
          role="status"
          data-testid="notification-live-toast"
          className="fixed bottom-4 right-4 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-primary/30 bg-popover px-3.5 py-2.5 text-xs shadow-lg"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-foreground">{center.toast.title}</p>
            {onOpenWorkspaceMessaging && (
              <button
                type="button"
                className="mt-0.5 text-[11px] font-medium text-primary transition-colors hover:underline"
                onClick={() => {
                  onOpenWorkspaceMessaging(center.toast?.roomId ?? undefined, center.toast?.kind as Notification["kind"], center.toast?.huddleId);
                  center.dismissToast();
                }}
              >
                {t("bilingualR13R14.notifications.viewNow")}
              </button>
            )}
          </div>
          <button
            type="button"
            aria-label={t("bilingualR13R14.notifications.dismissToastAria")}
            onClick={center.dismissToast}
            className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted"
          >
            <X className="h-3.5 w-3.5" />
          </button>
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
          onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}
          className={cn(NOTIFICATIONS_POPOVER_BASE_CLASS, NOTIFICATIONS_POPOVER_CLASS[variant])}
        >
          {/* Header Row: Inbox link + Preferences gear */}
          <div className="flex items-center justify-between gap-1 border-b border-border/60 pb-1.5">
            {rail ? (
              <Link
                href="/inbox"
                className="block rounded-control px-2 py-1 text-13 font-medium transition-colors hover:bg-muted"
                onClick={close}
              >
                {t("notifications.openInbox")}
              </Link>
            ) : (
              <span className="px-1 text-xs font-semibold">{t("notifications.title")}</span>
            )}
            <div className="flex items-center gap-0.5">
              {(center.unreadCount > 0 || unread.length > 0) && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-1.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                  data-testid="notifications-mark-all-read-header"
                  disabled={center.busy}
                  title={t("notifications.markAllRead")}
                  onClick={() => void center.markRead()}
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>{t("bilingualR13R14.notifications.markAllReadShort")}</span>
                </Button>
              )}
              {unread.length > 0 && (
                <Button
                  type="button"
                  size="icon"
                  variant={showAiDigest ? "secondary" : "ghost"}
                  className="h-7 w-7"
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
                aria-label={t("bilingualR13R14.notifications.prefsAria")}
                title={t("bilingualR13R14.notifications.prefsTitle")}
                onClick={() => setShowPrefs((v) => !v)}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {/* Inline AI Notification Digest */}
          {showAiDigest && unread.length > 0 && (
            <div className="space-y-1 rounded-lg border border-primary/30 bg-primary/5 p-2 text-[11px]">
              <p className="font-semibold text-primary">
                {t("bilingualR13R14.notifications.aiDigestHeading", { count: unread.length })}
              </p>
              <p className="text-muted-foreground">
                {t("bilingualR13R14.notifications.aiDigestCounts", {
                  urgent: unread.filter((u) => u.head.kind === "mention" || u.head.kind === "huddle" || u.head.kind === "friend_request").length,
                  regular: unread.filter((u) => u.head.kind === "message" || u.head.kind === "task").length,
                })}
              </p>
            </div>
          )}

          {/* Inline Notification Preferences Panel */}
          {showPrefs && (
            <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-2 text-xs">
              <div className="flex items-center justify-between gap-1">
                <span>{t("bilingualR13R14.notifications.dndLabel")}</span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 px-1.5 text-[10px]"
                    onClick={() =>
                      void center.updatePreferences({
                        ...center.preferences,
                        dndEnabled: true,
                        dndUntil: new Date(Date.now() + 30 * 60_000).toISOString(),
                      })
                    }
                  >
                    30m
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={center.preferences.dndEnabled ? "primary" : "outline"}
                    className="h-6 px-2 text-[11px]"
                    onClick={() =>
                      void center.updatePreferences({
                        ...center.preferences,
                        dndEnabled: !center.preferences.dndEnabled,
                        dndUntil: null,
                      })
                    }
                  >
                    {center.preferences.dndEnabled
                      ? t("bilingualR13R14.notifications.dndOn")
                      : t("bilingualR13R14.notifications.dndOff")}
                  </Button>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1">
                  {center.preferences.soundEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
                  {t("bilingualR13R14.notifications.soundLabel")}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant={center.preferences.soundEnabled ? "secondary" : "outline"}
                  className="h-6 px-2 text-[11px]"
                  onClick={() =>
                    void center.updatePreferences({
                      ...center.preferences,
                      soundEnabled: !center.preferences.soundEnabled,
                    })
                  }
                >
                  {center.preferences.soundEnabled
                    ? t("bilingualR13R14.notifications.soundOn")
                    : t("bilingualR13R14.notifications.soundMuted")}
                </Button>
              </div>
              <div className="flex items-center justify-between">
                <span>{t("bilingualR13R14.notifications.desktopLabel")}</span>
                <Button
                  type="button"
                  size="sm"
                  variant={center.preferences.desktopEnabled ? "secondary" : "outline"}
                  className="h-6 px-2 text-[11px]"
                  onClick={() => {
                    void requestDesktopNotificationPermission().then((perm) => {
                      void center.updatePreferences({
                        ...center.preferences,
                        desktopEnabled: perm === "granted" ? !center.preferences.desktopEnabled : false,
                      });
                    });
                  }}
                >
                  {center.preferences.desktopEnabled
                    ? t("bilingualR13R14.notifications.desktopAuthorized")
                    : t("bilingualR13R14.notifications.desktopEnable")}
                </Button>
              </div>
            </div>
          )}

          {/* Category Filter Pills */}
          <div className="flex flex-wrap gap-1" data-testid="notifications-filter-pills">
            {([
              { id: "all", label: t("bilingualR13R14.notifications.filterAll") },
              { id: "unread", label: t("bilingualR13R14.notifications.filterUnread") },
              { id: "messaging", label: t("bilingualR13R14.notifications.filterMessaging") },
              { id: "huddle", label: t("bilingualR13R14.notifications.filterHuddle") },
              { id: "task", label: t("bilingualR13R14.notifications.filterTask") },
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`notifications-filter-${item.id}`}
                onClick={() => setTab(item.id)}
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] transition-colors",
                  tab === item.id
                    ? "bg-primary text-primary-foreground font-medium"
                    : "bg-muted text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          {center.failed && <p role="status" className="text-11 text-muted-foreground">{t("notifications.refreshFailed")}</p>}
          {scheduled.failed && <p role="status" className="text-11 text-muted-foreground">{t("notifications.scheduleSyncFailed")}</p>}

          {scheduled.notices.map((notice) => (
            <div key={notice.factId} className="flex items-center gap-2" data-testid="schedule-notification">
              <Button
                variant="ghost"
                size="sm"
                className="h-auto min-w-0 whitespace-normal text-left"
                onClick={() => {
                  const title = t(notice.code === "authorization_revoked" ? "notifications.scheduleRevoked" : "notifications.scheduleFailed");
                  close();
                  setDetail({ title, body: "" });
                }}
              >
                {t(notice.code === "authorization_revoked" ? "notifications.scheduleRevoked" : "notifications.scheduleFailed")}
              </Button>
              <Button variant="ghost" size="sm" disabled={scheduled.busy} onClick={() => void scheduled.markRead(notice.factId)}>
                {t("notifications.markRead")}
              </Button>
            </div>
          ))}
          {scheduled.cursor && (
            <Button variant="ghost" size="sm" onClick={() => void scheduled.refresh(scheduled.cursor)}>
              {t("notifications.nextScheduled")}
            </Button>
          )}
          {total === 0 && <p className="text-11 text-muted-foreground">{t("notifications.empty")}</p>}

          {unread.map(({ head, ids }) => {
            const label = (
              <>
                <span className="mr-1 text-11 text-muted-foreground">[{t(`notifications.kind.${head.kind}`)}]</span>
                {taskNoticeCopy(head, locale).title}
                {ids.length > 1 && <span className="ml-1 text-11 text-muted-foreground">×{ids.length}</span>}
              </>
            );
            if (!head.threadId) {
              return (
                <div
                  key={head.id}
                  data-testid="notification-item"
                  data-kind={head.kind}
                  data-occurrences={ids.length}
                  data-actionable={head.actionable ? "true" : "false"}
                  data-destination={onOpenMessage ? "inbox" : "detail"}
                  className="flex w-full items-center justify-between gap-2 py-1 text-left text-13"
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-auto min-w-0 justify-start whitespace-normal text-left"
                    onClick={() => openNotice(head, ids)}
                  >
                    {label}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="shrink-0"
                    disabled={center.busy}
                    onClick={() => void center.markRead([...ids])}
                  >
                    {t("notifications.markRead")}
                  </Button>
                </div>
              );
            }
            return (
              <Button
                key={head.id}
                variant="ghost"
                size="sm"
                data-testid="notification-item"
                data-kind={head.kind}
                data-occurrences={ids.length}
                data-actionable={head.actionable ? "true" : "false"}
                data-destination="thread"
                className="h-auto w-full justify-start whitespace-normal py-1 text-left"
                onClick={() => openNotice(head, ids)}
              >
                {label}
              </Button>
            );
          })}

          {unread.length > 0 && (
            <Button variant="ghost" size="sm" disabled={center.busy} onClick={() => void center.markRead()}>
              {t("notifications.markAllRead")}
            </Button>
          )}

          {read.length > 0 && (
            <details className="text-11 text-muted-foreground">
              <summary className="cursor-pointer">{t("notifications.recentRead")}</summary>
              {read.map(({ head, ids }) => (
                <Button
                  key={head.id}
                  variant="ghost"
                  size="sm"
                  className="h-auto w-full justify-start whitespace-normal text-left"
                  onClick={() => openNotice(head, ids)}
                >
                  [{t(`notifications.kind.${head.kind}`)}] {taskNoticeCopy(head, locale).title}
                  {ids.length > 1 ? ` ×${ids.length}` : ""}
                </Button>
              ))}
            </details>
          )}
        </div>
      )}

      <Dialog open={detail !== null} onOpenChange={(next) => { if (!next) setDetail(null); }}>
        {detail && (
          <DialogContent onCloseAutoFocus={(event) => { event.preventDefault(); triggerRef.current?.focus(); }}>
            <DialogHeader>
              <DialogTitle className="break-words">{detail.title}</DialogTitle>
              <DialogDescription className="whitespace-pre-wrap break-words">
                {detail.body || t("notifications.title")}
              </DialogDescription>
            </DialogHeader>
            {detail.inboxInviteId && (
              <Button asChild variant="primary">
                <a href={`${orgAdmin.INVITATION_ACTIVATION_PATH}?${orgAdmin.INBOX_INVITE_PARAM}=${encodeURIComponent(detail.inboxInviteId)}`}>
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
