/**
 * WorkspaceX Unified Notification Strategy Engine (Refs #8889)
 *
 * Synthesizes Slack Activity (unified triage, active-context suppression, smart offline email
 * fallback, 30s burst coalescing) and Zoom Workplace Notification Center (4-tier priority focus
 * lane, presence-aware routing, overnight quiet hours with urgent breakthrough, digest batching).
 */
import type {
  NotificationKind,
  NotificationPreferences,
  NotificationPriorityTier,
} from "@repo/contracts/notifications";

export const BURST_COALESCE_WINDOW_MS = 30_000;
export const EMAIL_ESCALATION_COOLDOWN_MS = 5 * 60_000;

export type NotificationRecipientPresence =
  | "online"
  | "away"
  | "busy"
  | "dnd"
  | "in_huddle"
  | "reconnecting"
  | "offline";

export type NotificationSuppressionReason =
  | "kind_muted"
  | "dnd_active"
  | "quiet_hours"
  | "active_room_focused"
  | "burst_coalesced"
  | "passive_receipt"
  | "online_in_app"
  | "email_cooldown"
  | "email_disabled"
  | "email_kind_excluded"
  | "already_email_receipt"
  | "daily_digest_batched";

export interface NotificationStrategyEvent {
  readonly kind: NotificationKind;
  readonly title: string;
  readonly body: string;
  readonly actionable?: boolean;
  readonly threadId?: string | null;
  readonly roomId?: string | null;
  readonly huddleId?: string | null;
  readonly sourceKey?: string | null;
}

export interface NotificationStrategyContext {
  readonly prefs: NotificationPreferences;
  readonly isConnected: boolean;
  readonly presence: NotificationRecipientPresence;
  readonly activeRoomId?: string | null;
  /** Count of prior notifications in the same burst bucket within `BURST_COALESCE_WINDOW_MS`. */
  readonly recentBurstCount?: number;
  /** Timestamp (ms) of last email escalation sent to this user for the same bucket. */
  readonly lastEmailSentAtMs?: number | null;
  readonly now?: Date;
  /** Optional explicit local hour (0..23) override; defaults to `now.getHours()`. */
  readonly localHour?: number;
}

export interface NotificationStrategyDecision {
  readonly priority: NotificationPriorityTier;
  readonly isFailedTask: boolean;
  readonly deliverRealtimePush: boolean;
  readonly deliverToast: boolean;
  readonly playSound: boolean;
  readonly escalateToEmail: boolean;
  readonly queueForDigest: boolean;
  readonly realtimeSuppressionReason?: NotificationSuppressionReason;
  readonly emailSuppressionReason?: NotificationSuppressionReason;
}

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

const EXPLICIT_FAILED_TASK_MARKERS = ["执行失败", "异常停止", "运行失败", "Failed"] as const;

export function isFailedTaskNotice(
  input: Pick<NotificationStrategyEvent, "kind" | "title" | "actionable">,
): boolean {
  if (input.kind !== "task" || input.actionable === true) return false;
  if (NON_FAILED_TASK_SUFFIXES.some((suffix) => input.title.endsWith(suffix))) {
    return false;
  }
  if (FAILED_TASK_SUFFIXES.some((suffix) => input.title.endsWith(suffix))) {
    return true;
  }
  return EXPLICIT_FAILED_TASK_MARKERS.some((marker) => input.title.includes(marker));
}

/**
 * 4-tier Priority Matrix:
 * - `critical` (P0): Huddle/meeting rings & actionable blockers awaiting human decision/approval.
 * - `high` (P1): Direct @mentions, friend requests, and failed agent runs/tasks.
 * - `standard` (P2): Direct/room workspace messages and transactional email/invitation notices.
 * - `passive` (P3): Routine task completion/paused receipts and informational system notices.
 */
export function classifyNotificationPriority(
  event: Pick<NotificationStrategyEvent, "kind" | "title" | "actionable">,
): NotificationPriorityTier {
  if (event.kind === "huddle" || event.actionable === true) {
    return "critical";
  }
  if (
    event.kind === "mention" ||
    event.kind === "friend_request" ||
    isFailedTaskNotice(event)
  ) {
    return "high";
  }
  if (event.kind === "message" || event.kind === "email") {
    return "standard";
  }
  return "passive";
}

export function isWithinQuietHours(hour: number, startHour: number, endHour: number): boolean {
  const normalized = ((Math.floor(hour) % 24) + 24) % 24;
  if (startHour === endHour) return false;
  if (startHour < endHour) {
    return normalized >= startHour && normalized < endHour;
  }
  // Overnight wraparound (e.g. 22:00 -> 08:00)
  return normalized >= startHour || normalized < endHour;
}

export function isDndWindowActive(prefs: NotificationPreferences, now = new Date()): boolean {
  if (!prefs.dndEnabled) return false;
  if (!prefs.dndUntil) return true;
  return new Date(prefs.dndUntil).getTime() > now.getTime();
}

export function evaluateNotificationStrategy(
  event: NotificationStrategyEvent,
  context: NotificationStrategyContext,
): NotificationStrategyDecision {
  const now = context.now ?? new Date();
  const nowMs = now.getTime();
  const localHour = context.localHour ?? now.getHours();
  const { prefs } = context;
  const priority = classifyNotificationPriority(event);
  const failedTask = isFailedTaskNotice(event);
  const burstCount = Math.max(0, context.recentBurstCount ?? 0);

  const kindMuted = prefs.mutedKinds.includes(event.kind);
  const dndActive = isDndWindowActive(prefs, now) || context.presence === "dnd";
  const quietActive =
    prefs.quietHoursEnabled &&
    isWithinQuietHours(localHour, prefs.quietHoursStart, prefs.quietHoursEnd);
  const urgentBreakthrough = priority === "critical" && prefs.allowUrgentBreakthrough;

  // 1. Realtime WebSocket / Desktop / Sound / Toast routing
  let deliverRealtimePush = true;
  let realtimeSuppressionReason: NotificationSuppressionReason | undefined;

  if (kindMuted && !urgentBreakthrough) {
    deliverRealtimePush = false;
    realtimeSuppressionReason = "kind_muted";
  } else if ((dndActive || quietActive) && !urgentBreakthrough) {
    deliverRealtimePush = false;
    realtimeSuppressionReason = dndActive ? "dnd_active" : "quiet_hours";
  } else if (
    context.isConnected &&
    context.presence === "online" &&
    event.roomId &&
    context.activeRoomId === event.roomId &&
    priority !== "critical"
  ) {
    // Slack/Zoom active-room focus rule: don't ring/toast when already looking at the room.
    deliverRealtimePush = false;
    realtimeSuppressionReason = "active_room_focused";
  }

  const playSound =
    deliverRealtimePush &&
    prefs.soundEnabled &&
    burstCount === 0 &&
    priority !== "passive";
  const deliverToast =
    deliverRealtimePush && (priority === "critical" || priority === "high");
  if (deliverRealtimePush && burstCount > 0 && !playSound) {
    realtimeSuppressionReason = "burst_coalesced";
  }

  // 2. Email Escalation Strategy (via Aliyun DirectMail / active transactional provider)
  let escalateToEmail = false;
  let queueForDigest = false;
  let emailSuppressionReason: NotificationSuppressionReason | undefined;

  const cooldownActive =
    context.lastEmailSentAtMs !== undefined &&
    context.lastEmailSentAtMs !== null &&
    nowMs - context.lastEmailSentAtMs >= 0 &&
    nowMs - context.lastEmailSentAtMs < EMAIL_ESCALATION_COOLDOWN_MS;

  if (event.kind === "email") {
    // Already an email delivery receipt — never re-send as email (loop guard).
    emailSuppressionReason = "already_email_receipt";
  } else if (prefs.emailMode === "off") {
    emailSuppressionReason = "email_disabled";
  } else if (kindMuted && !urgentBreakthrough) {
    emailSuppressionReason = "kind_muted";
  } else if (!prefs.emailKinds.includes(event.kind)) {
    emailSuppressionReason = "email_kind_excluded";
  } else if (priority === "passive") {
    // Routine "新对话 · 已完成" passive receipts stay in-app so we never flood user inboxes.
    emailSuppressionReason = "passive_receipt";
  } else if ((dndActive || quietActive) && !urgentBreakthrough) {
    queueForDigest = prefs.emailMode === "daily_digest";
    emailSuppressionReason = dndActive ? "dnd_active" : "quiet_hours";
  } else if (prefs.emailMode === "daily_digest") {
    queueForDigest = true;
    emailSuppressionReason = "daily_digest_batched";
  } else if (prefs.emailMode === "instant_urgent") {
    if (priority !== "critical" && priority !== "high") {
      emailSuppressionReason = "passive_receipt";
    } else if (cooldownActive && priority !== "critical") {
      emailSuppressionReason = "email_cooldown";
    } else {
      escalateToEmail = true;
    }
  } else {
    // `smart_offline` (Slack/Zoom recommended default):
    // When user is actively connected & online in WorkspaceX, realtime push handles it without
    // redundant email noise; when offline or away, escalate critical/high/opted-in standard items!
    const userActivelyOnline =
      context.isConnected &&
      (context.presence === "online" ||
        context.presence === "busy" ||
        context.presence === "in_huddle");
    if (userActivelyOnline) {
      emailSuppressionReason = "online_in_app";
    } else if (cooldownActive && priority !== "critical") {
      emailSuppressionReason = "email_cooldown";
    } else {
      escalateToEmail = true;
    }
  }

  return {
    priority,
    isFailedTask: failedTask,
    deliverRealtimePush,
    deliverToast,
    playSound,
    escalateToEmail,
    queueForDigest,
    ...(realtimeSuppressionReason ? { realtimeSuppressionReason } : {}),
    ...(emailSuppressionReason ? { emailSuppressionReason } : {}),
  };
}

export interface NotificationEmailPayload {
  readonly subject: string;
  readonly text: string;
  readonly preheader: string;
  readonly cta: { readonly label: string; readonly url: string };
  readonly tagName: string;
}

function normalizePublicBaseUrl(raw?: string): string {
  const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return "https://app.boardx.com.cn";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
    }
  } catch {
    // fall back to default public origin
  }
  return "https://app.boardx.com.cn";
}

export function buildNotificationEmailPayload(
  event: NotificationStrategyEvent,
  appPublicUrl?: string,
): NotificationEmailPayload {
  const base = normalizePublicBaseUrl(appPublicUrl);
  const priority = classifyNotificationPriority(event);
  const failed = isFailedTaskNotice(event);

  let path = "/inbox";
  let ctaLabel = "打开 WorkspaceX 查看";
  let tagName = "wsx-notify";

  if (event.kind === "huddle" && event.roomId) {
    const query = new URLSearchParams({ room: event.roomId });
    if (event.huddleId) query.set("meeting", event.huddleId);
    path = `/workspace/messages?${query.toString()}`;
    ctaLabel = "立即加入会议";
    tagName = "wsx-huddle";
  } else if (event.kind === "mention" || event.kind === "message") {
    path = event.roomId
      ? `/workspace/messages?room=${encodeURIComponent(event.roomId)}`
      : "/workspace/messages";
    ctaLabel = event.kind === "mention" ? "查看 @提及并回复" : "打开消息会话";
    tagName = event.kind === "mention" ? "wsx-mention" : "wsx-message";
  } else if (event.kind === "friend_request") {
    path = "/workspace/messages?tab=friends";
    ctaLabel = "处理协作申请";
    tagName = "wsx-friend";
  } else if (event.threadId) {
    path = `/chat/${encodeURIComponent(event.threadId)}`;
    ctaLabel = event.actionable ? "前往确认并继续任务" : failed ? "查看失败详情并重试" : "打开对话查看结果";
    tagName = event.actionable ? "wsx-action" : failed ? "wsx-task-failed" : "wsx-task";
  }

  const prefix =
    priority === "critical"
      ? "[WorkspaceX 待办提醒]"
      : failed
        ? "[WorkspaceX 任务异常]"
        : event.kind === "mention"
          ? "[WorkspaceX @提及]"
          : "[WorkspaceX 通知]";

  const cleanTitle = event.title.trim() || "你有新的工作区提醒";
  const cleanBody = event.body.trim() || "你在离线或忙碌期间收到了一条需要关注的提醒，点击下方按钮直达处理。";
  const subject = `${prefix} ${cleanTitle}`.slice(0, 200);
  const preheader = `${cleanTitle} — ${cleanBody}`.slice(0, 140);
  const text = [
    cleanTitle,
    cleanBody,
    `直达链接：${base}${path}`,
    "提示：你可在 WorkspaceX 左下角「通知 → 偏好设置」中调整免打扰时段与邮件推送策略。",
  ].join("\n\n");

  return {
    subject,
    text,
    preheader,
    cta: { label: ctaLabel, url: `${base}${path}` },
    tagName,
  };
}
