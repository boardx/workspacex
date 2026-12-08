import { z } from "zod";
import { OrgInboxInviteId } from "./org-admin";

export const INBOX_INVITE_SOURCE_PREFIX = "org-invite:";
export const WORKSPACE_MESSAGE_SOURCE_PREFIX = "ws-msg:";
export const WORKSPACE_HUDDLE_SOURCE_PREFIX = "ws-huddle:";
export const WORKSPACE_FRIEND_SOURCE_PREFIX = "ws-friend:";

/**
 * 全局通知中心（2026-09-08 人类直接指令：「任务提醒不工作，做成一个 notification 简单服务，
 * 放在全局，有消息就可以往里面推，邮件的消息也往里面推送」）。
 *
 * 一条通知 = 一个已经发生的事实的**收据**：任务跑完/失败/暂停、给你发了一封邮件、系统消息、
 * 工作区消息/提及/好友申请/Huddle 会议邀请。
 * 服务端任何模块都可以 `publish`，前端只读 + 标已读。`kind` 是闭集，新来源加枚举值，
 * 不另起第二张表。
 */
export const NotificationId = z.string().uuid();
export const NotificationKind = z.enum(["task", "email", "system", "message", "mention", "friend_request", "huddle"]);
export const Notification = z.object({
  id: NotificationId,
  kind: NotificationKind,
  title: z.string(),
  body: z.string(),
  inboxInviteId: OrgInboxInviteId.optional(),
  /** 点开通知要跳去的对话；邮件/系统消息没有。 */
  threadId: z.string().nullable(),
  /** 工作区消息/Huddle 通知对应的房间 ID（可选，用于直跳 `/workspace/messages?room=...`）。 */
  roomId: z.string().uuid().optional(),
  /**
   * 这条通知是**待办**还是**收据**（issue #3311）。
   *
   * `true` = 事情还没办（等待你授权工具 / 等待你确认计划 / 好友申请 / Huddle 邀请）：点击只是把用户送到能办的
   * 地方，**不许**顺手标已读——否则用户被通知有事要办，点进去事没了，也没告诉他去哪办。
   * `false` = 已经发生的收据（已完成 / 执行失败 / 邮件 / 普通消息）：点开看结果，看了就读掉。
   *
   * 这是**服务端给的事实**，不许前端拿标题字符串反推（同一事实不得声明在两处）。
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
}).strict();
export type NotificationPreferences = z.infer<typeof NotificationPreferences>;

export const NOTIFICATION_PAGE_SIZE = 50;
export const NotificationListOutput = z.object({
  notifications: z.array(Notification).max(NOTIFICATION_PAGE_SIZE),
  unreadCount: z.number().int().min(0),
}).strict();
/** 空 `ids` = 全部标已读。 */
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
