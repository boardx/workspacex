import type {
  Notification,
  NotificationPreferences,
  NotificationPriorityTier,
} from "@repo/contracts/notifications";
import type { Locale } from "@/lib/i18n/locale";

export type SnoozePreset = "30m" | "2h" | "tomorrow9";

const NON_FAILED_TASK_SUFFIXES = [
  " · 已完成",
  " · Completed",
  " · 已暂停",
  " · Paused",
  " · 等待你确认计划",
  " · Waiting for plan confirmation",
  " · 等待你授权工具",
  " · Waiting for tool authorization",
] as const;

const FAILED_TASK_SUFFIXES = [
  " · 执行失败",
  " · Failed",
  " · 异常停止",
] as const;

const EXPLICIT_FAILED_MARKERS = ["执行失败", "异常停止", "运行失败", "Failed"] as const;

const SYSTEM_TASK_BOILERPLATE_RE = /^任务.+，点开(?:查看结果|去处理)。$/;
const SYSTEM_TASK_BOILERPLATE_EN = new Set([
  "Open the task to view the result.",
  "Open the task to respond.",
]);

export function isFailedTaskNotification(
  item: Pick<Notification, "kind" | "title"> & { readonly actionable?: boolean },
): boolean {
  if (item.kind !== "task" || item.actionable === true) return false;
  if (NON_FAILED_TASK_SUFFIXES.some((suffix) => item.title.endsWith(suffix))) {
    return false;
  }
  if (FAILED_TASK_SUFFIXES.some((suffix) => item.title.endsWith(suffix))) {
    return true;
  }
  return EXPLICIT_FAILED_MARKERS.some((marker) => item.title.includes(marker));
}

/**
 * Omit zero-information boilerplate generated for standard run status notices in compact rows,
 * while preserving genuine message snippets, email previews, and diagnostic error details.
 */
export function getCompactNotificationBody(
  item: Pick<Notification, "kind">,
  localizedBody: string,
): string {
  const trimmed = localizedBody.trim();
  if (!trimmed) return "";
  if (item.kind === "task") {
    if (SYSTEM_TASK_BOILERPLATE_RE.test(trimmed) || SYSTEM_TASK_BOILERPLATE_EN.has(trimmed)) {
      return "";
    }
  }
  return trimmed;
}

export function classifyClientNotificationPriority(
  item: Pick<Notification, "kind" | "title" | "actionable">,
): NotificationPriorityTier {
  if (item.kind === "huddle" || item.actionable) return "critical";
  if (item.kind === "mention" || item.kind === "friend_request" || isFailedTaskNotification(item)) {
    return "high";
  }
  if (item.kind === "message" || item.kind === "email") return "standard";
  return "passive";
}

export function priorityRank(tier: NotificationPriorityTier): number {
  switch (tier) {
    case "critical":
      return 0;
    case "high":
      return 1;
    case "standard":
      return 2;
    case "passive":
      return 3;
  }
}

export function isFocusNotification(item: Pick<Notification, "kind" | "title" | "actionable">): boolean {
  const tier = classifyClientNotificationPriority(item);
  return tier === "critical" || tier === "high";
}

export function getSnoozedUntil(
  ids: readonly string[],
  snoozedUntilById: Record<string, string> | undefined,
  nowMs = Date.now(),
): string | null {
  if (!snoozedUntilById) return null;
  let latest: string | null = null;
  for (const id of ids) {
    const raw = snoozedUntilById[id];
    if (!raw) continue;
    const ts = new Date(raw).getTime();
    if (Number.isFinite(ts) && ts > nowMs) {
      if (!latest || ts > new Date(latest).getTime()) latest = raw;
    }
  }
  return latest;
}

export function isSavedGroup(ids: readonly string[], savedIds: readonly string[] | undefined): boolean {
  if (!savedIds || savedIds.length === 0) return false;
  const set = new Set(savedIds);
  return ids.some((id) => set.has(id));
}

export function computeSnoozeUntilIso(preset: SnoozePreset, now = new Date()): string {
  if (preset === "30m") {
    return new Date(now.getTime() + 30 * 60_000).toISOString();
  }
  if (preset === "2h") {
    return new Date(now.getTime() + 2 * 60 * 60_000).toISOString();
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  return tomorrow.toISOString();
}

export function isClientRealtimeSuppressed(
  prefs: NotificationPreferences,
  kind: Notification["kind"],
  actionable = false,
  now = new Date(),
): boolean {
  const urgentBreakthrough = (kind === "huddle" || actionable) && prefs.allowUrgentBreakthrough;
  if (prefs.mutedKinds.includes(kind) && !urgentBreakthrough) return true;

  const dndActive =
    prefs.dndEnabled && (!prefs.dndUntil || new Date(prefs.dndUntil).getTime() > now.getTime());
  if (dndActive && !urgentBreakthrough) return true;

  if (prefs.quietHoursEnabled && !urgentBreakthrough) {
    const h = now.getHours();
    const start = prefs.quietHoursStart;
    const end = prefs.quietHoursEnd;
    const inQuiet = start === end ? false : start < end ? h >= start && h < end : h >= start || h < end;
    if (inQuiet) return true;
  }
  return false;
}

export type RelativeNotificationTimeKey =
  | "notifications.time.justNow"
  | "notifications.time.minutesAgo"
  | "notifications.time.hoursAgo"
  | "notifications.time.daysAgo";

export function formatRelativeNotificationTime(
  iso: string,
  locale: Locale,
  t: (key: RelativeNotificationTimeKey, params?: Record<string, string | number>) => string,
  now = new Date(),
): string {
  const target = new Date(iso);
  const ts = target.getTime();
  if (!Number.isFinite(ts)) return "";
  const diffMs = Math.max(0, now.getTime() - ts);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return t("notifications.time.justNow");
  if (diffMin < 60) return t("notifications.time.minutesAgo", { count: diffMin });
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return t("notifications.time.hoursAgo", { count: diffHours });
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays <= 7) return t("notifications.time.daysAgo", { count: diffDays });
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(target);
}

export interface UnreadTriageSummary<T extends { readonly head: Notification; readonly ids: readonly string[] }> {
  readonly actionCount: number;
  readonly failedCount: number;
  readonly socialCount: number;
  readonly passiveReceiptCount: number;
  readonly passiveReceiptIds: string[];
  readonly topPriority: T | null;
}

export function summarizeUnreadTriage<
  T extends { readonly head: Notification; readonly ids: readonly string[] },
>(groups: readonly T[]): UnreadTriageSummary<T> {
  let actionCount = 0;
  let failedCount = 0;
  let socialCount = 0;
  let passiveReceiptCount = 0;
  const passiveReceiptIds: string[] = [];
  let topPriority: T | null = null;
  let bestRank = Infinity;

  for (const group of groups) {
    const { head, ids } = group;
    const tier = classifyClientNotificationPriority(head);
    const rank = priorityRank(tier);
    if (rank < bestRank) {
      bestRank = rank;
      topPriority = group;
    }
    if (head.actionable || head.kind === "huddle") {
      actionCount++;
    } else if (isFailedTaskNotification(head)) {
      failedCount++;
    } else if (head.kind === "mention" || head.kind === "friend_request" || head.kind === "message") {
      socialCount++;
    } else if (tier === "passive") {
      passiveReceiptCount++;
      passiveReceiptIds.push(...ids);
    }
  }

  return {
    actionCount,
    failedCount,
    socialCount,
    passiveReceiptCount,
    passiveReceiptIds,
    topPriority,
  };
}
