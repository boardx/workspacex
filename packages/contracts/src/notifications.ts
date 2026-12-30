import { z } from "zod";
import { OrgInboxInviteId } from "./org-admin";

export const INBOX_INVITE_SOURCE_PREFIX = "org-invite:";
export const WORKSPACE_MESSAGE_SOURCE_PREFIX = "ws-msg:";
export const WORKSPACE_HUDDLE_SOURCE_PREFIX = "ws-huddle:";
export const WORKSPACE_FRIEND_SOURCE_PREFIX = "ws-friend:";

/**
 * Global notification center (2026-09-08 user directive: task reminders were not working; build a
 * simple global notification service that any source — including emails — can push into).
 *
 * A notification is a **receipt** of an event that occurred: task completed/failed/paused, an email
 * sent to you, system messages, workspace messages/mentions/friend requests/Huddle meeting invites.
 * Any server module can `publish`; the frontend only reads and marks read. `kind` is a closed set —
 * add a new enum value for new sources instead of creating a second table.
 */
export const NotificationId = z.string().uuid();
export const NotificationKind = z.enum(["task", "email", "system", "message", "mention", "friend_request", "huddle"]);
export const NotificationPriorityTier = z.enum(["critical", "high", "standard", "passive"]);
export const NotificationEmailMode = z.enum(["smart_offline", "instant_urgent", "daily_digest", "off"]);

export const DEFAULT_EMAIL_NOTIFICATION_KINDS = [
  "mention",
  "huddle",
  "friend_request",
  "task",
] as const satisfies readonly z.infer<typeof NotificationKind>[];

export const Notification = z.object({
  id: NotificationId,
  kind: NotificationKind,
  title: z.string(),
  body: z.string(),
  inboxInviteId: OrgInboxInviteId.optional(),
  /** Thread to navigate to when clicking the notification; null for email/system messages. */
  threadId: z.string().nullable(),
  /** Room ID for workspace message/Huddle notifications (optional, used to jump to `/workspace/messages?room=...`). */
  roomId: z.string().uuid().optional(),
  /** Bind an invitation to one session even if the room is reused later. */
  huddleId: z.string().uuid().optional(),
  /**
   * Whether this notification is an **action item** or a **receipt** (issue #3311).
   *
   * `true` = action still pending (awaiting tool approval, plan confirmation, friend request, or
   * Huddle invite): clicking navigates the user to the place to act and must **not** auto-mark as
   * read — otherwise the notification vanishes before the user finishes acting.
   * `false` = receipt of a completed event (completed, failed, email, regular message): clicking
   * views the result and marks it read.
   *
   * This is a **server-provided fact**; the frontend must not infer it from title strings (single
   * source of truth).
   */
  actionable: z.boolean(),
  createdAt: z.string().datetime(),
  readAt: z.string().datetime().nullable(),
}).strict();

export const NotificationPreferences = z.object({
  dndEnabled: z.boolean().default(false),
  dndUntil: z.string().datetime().nullable().default(null),
  desktopEnabled: z.boolean().default(false),
  soundEnabled: z.boolean().default(true),
  mutedKinds: z.array(NotificationKind).default([]),
  /** Scheduled Quiet Hours (Slack/Zoom focus boundary; supports overnight wraparound e.g. 22 -> 8). */
  quietHoursEnabled: z.boolean().default(false),
  quietHoursStart: z.number().int().min(0).max(23).default(22),
  quietHoursEnd: z.number().int().min(0).max(23).default(8),
  /** Allow P0 critical alerts (Huddle ring, awaiting approval/confirmation) to break through DND/Quiet Hours. */
  allowUrgentBreakthrough: z.boolean().default(true),
  /** Email escalation policy via Aliyun DirectMail / configured transactional provider. */
  emailMode: NotificationEmailMode.default("smart_offline"),
  emailKinds: z.array(NotificationKind).default([...DEFAULT_EMAIL_NOTIFICATION_KINDS]),
  /** Cross-device Snooze ("remind me later") map: notificationId -> wake ISO timestamp. */
  snoozedUntilById: z.record(NotificationId, z.string().datetime()).default({}),
  /** Cross-device bookmarked/saved notification IDs ("Save for later"). */
  savedIds: z.array(NotificationId).max(200).default([]),
}).strict();
export type NotificationPreferences = z.infer<typeof NotificationPreferences>;
export type NotificationEmailMode = z.infer<typeof NotificationEmailMode>;
export type NotificationPriorityTier = z.infer<typeof NotificationPriorityTier>;

export const NOTIFICATION_PAGE_SIZE = 50;
export const NotificationListOutput = z.object({
  notifications: z.array(Notification).max(NOTIFICATION_PAGE_SIZE),
  unreadCount: z.number().int().min(0),
}).strict();
/** Empty/omitted `ids` marks all notifications as read. */
export const NotificationReadInput = z.object({ ids: z.array(z.string().uuid()).max(NOTIFICATION_PAGE_SIZE).optional() }).strict();
export const NotificationReadOutput = z.object({ read: z.number().int().min(0) }).strict();
export const operations = {
  get: { method: "GET", path: "/notifications/:id", out: Notification },
  list: { method: "GET", path: "/notifications", out: NotificationListOutput },
  markRead: { method: "POST", path: "/notifications/read", in: NotificationReadInput, out: NotificationReadOutput },
  getPreferences: { method: "GET", path: "/notifications/preferences", out: NotificationPreferences },
  updatePreferences: { method: "PUT", path: "/notifications/preferences", in: NotificationPreferences, out: NotificationPreferences },
} as const;
export type Notification = z.infer<typeof Notification>;
export type NotificationKind = z.infer<typeof NotificationKind>;
