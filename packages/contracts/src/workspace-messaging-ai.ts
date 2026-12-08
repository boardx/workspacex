import { z } from "zod";

const memberId = z.string().min(1).max(200);
const resourceId = z.string().uuid();
const timestamp = z.string().datetime({ offset: true });

export const AiRewriteTone = z.enum(["professional", "concise", "friendly", "bilingual", "bullets"]);
export type AiRewriteTone = z.infer<typeof AiRewriteTone>;

export const ActionItemStatus = z.enum(["open", "done"]);
export type ActionItemStatus = z.infer<typeof ActionItemStatus>;

export const WorkspaceActionItem = z.object({
  actionId: resourceId,
  roomId: resourceId,
  title: z.string().min(1).max(500),
  assigneeUserId: memberId.nullable(),
  assigneeDisplayName: z.string().nullable().optional(),
  dueDate: z.string().max(40).nullable(),
  status: ActionItemStatus,
  sourceMessageId: resourceId.nullable(),
  createdByUserId: memberId,
  aiGenerated: z.boolean(),
  createdAt: timestamp,
}).strict();
export type WorkspaceActionItem = z.infer<typeof WorkspaceActionItem>;

export const WorkspaceAiDigest = z.object({
  digestId: resourceId,
  roomId: resourceId,
  kind: z.enum(["catchup", "meeting_recap"]),
  summary: z.string(),
  decisions: z.array(z.string()),
  highlights: z.array(z.string()),
  suggestedActions: z.array(z.object({
    title: z.string(),
    assigneeHint: z.string().nullable().optional(),
    dueHint: z.string().nullable().optional(),
  }).strict()),
  messageCount: z.number().int().nonnegative(),
  createdAt: timestamp,
}).strict();
export type WorkspaceAiDigest = z.infer<typeof WorkspaceAiDigest>;

export const WorkspaceScheduledMessage = z.object({
  scheduledId: resourceId,
  roomId: resourceId,
  authorUserId: memberId,
  text: z.string().min(1).max(10000),
  sendAt: timestamp,
  status: z.enum(["pending", "sent", "cancelled"]),
  createdAt: timestamp,
}).strict();
export type WorkspaceScheduledMessage = z.infer<typeof WorkspaceScheduledMessage>;

export const PollOption = z.object({
  optionId: z.string().min(1).max(64),
  label: z.string().min(1).max(160),
  votes: z.number().int().nonnegative(),
  voterUserIds: z.array(memberId),
}).strict();
export type PollOption = z.infer<typeof PollOption>;

export const WorkspacePoll = z.object({
  pollId: resourceId,
  roomId: resourceId,
  question: z.string().min(1).max(300),
  options: z.array(PollOption).min(2).max(10),
  createdByUserId: memberId,
  closed: z.boolean(),
  totalVotes: z.number().int().nonnegative(),
  createdAt: timestamp,
}).strict();
export type WorkspacePoll = z.infer<typeof WorkspacePoll>;

export const SmartReplyOption = z.object({
  label: z.string().min(1).max(60),
  text: z.string().min(1).max(400),
  intent: z.enum(["ack", "clarify", "action", "huddle"]),
}).strict();
export type SmartReplyOption = z.infer<typeof SmartReplyOption>;

export const aiOperations = {
  summarizeRoom: {
    method: "POST", path: "/messaging/rooms/:roomId/ai/summarize",
    in: z.object({
      roomId: resourceId,
      kind: z.enum(["catchup", "meeting_recap"]).default("catchup"),
      notesText: z.string().max(20000).optional(),
      limit: z.coerce.number().int().min(5).max(200).optional(),
    }).strict(),
    out: WorkspaceAiDigest,
  },
  extractActions: {
    method: "POST", path: "/messaging/rooms/:roomId/ai/extract-actions",
    in: z.object({
      roomId: resourceId,
      notesText: z.string().max(20000).optional(),
      persist: z.boolean().default(true),
    }).strict(),
    out: z.object({ items: z.array(WorkspaceActionItem) }).strict(),
  },
  suggestReplies: {
    method: "POST", path: "/messaging/rooms/:roomId/ai/suggest-replies",
    in: z.object({ roomId: resourceId, latestText: z.string().max(4000).optional() }).strict(),
    out: z.object({ suggestions: z.array(SmartReplyOption) }).strict(),
  },
  rewriteDraft: {
    method: "POST", path: "/messaging/ai/rewrite",
    in: z.object({ text: z.string().trim().min(1).max(10000), tone: AiRewriteTone }).strict(),
    out: z.object({ rewritten: z.string(), tone: AiRewriteTone }).strict(),
  },
  translateText: {
    method: "POST", path: "/messaging/ai/translate",
    in: z.object({ text: z.string().trim().min(1).max(10000), targetLang: z.enum(["zh", "en"]) }).strict(),
    out: z.object({ translated: z.string(), targetLang: z.enum(["zh", "en"]) }).strict(),
  },
  askRoomAgent: {
    method: "POST", path: "/messaging/rooms/:roomId/ai/ask",
    in: z.object({ roomId: resourceId, prompt: z.string().trim().min(1).max(4000) }).strict(),
    out: z.object({ answer: z.string(), messageId: resourceId }).strict(),
  },
  listActionItems: {
    method: "GET", path: "/messaging/rooms/:roomId/action-items",
    in: z.object({ roomId: resourceId }).strict(),
    out: z.object({ items: z.array(WorkspaceActionItem) }).strict(),
  },
  createActionItem: {
    method: "POST", path: "/messaging/rooms/:roomId/action-items",
    in: z.object({
      roomId: resourceId,
      title: z.string().trim().min(1).max(500),
      assigneeUserId: memberId.nullable().optional(),
      dueDate: z.string().max(40).nullable().optional(),
      sourceMessageId: resourceId.nullable().optional(),
    }).strict(),
    out: WorkspaceActionItem,
  },
  updateActionItem: {
    method: "PATCH", path: "/messaging/rooms/:roomId/action-items/:actionId",
    in: z.object({
      roomId: resourceId,
      actionId: resourceId,
      status: ActionItemStatus.optional(),
      title: z.string().trim().min(1).max(500).optional(),
      assigneeUserId: memberId.nullable().optional(),
      dueDate: z.string().max(40).nullable().optional(),
    }).strict(),
    out: WorkspaceActionItem,
  },
  listScheduledMessages: {
    method: "GET", path: "/messaging/rooms/:roomId/scheduled",
    in: z.object({ roomId: resourceId }).strict(),
    out: z.object({ items: z.array(WorkspaceScheduledMessage) }).strict(),
  },
  scheduleMessage: {
    method: "POST", path: "/messaging/rooms/:roomId/scheduled",
    in: z.object({ roomId: resourceId, text: z.string().trim().min(1).max(10000), sendAt: timestamp }).strict(),
    out: WorkspaceScheduledMessage,
  },
  cancelScheduledMessage: {
    method: "DELETE", path: "/messaging/rooms/:roomId/scheduled/:scheduledId",
    in: z.object({ roomId: resourceId, scheduledId: resourceId }).strict(),
    out: z.object({ ok: z.literal(true) }).strict(),
  },
  listPolls: {
    method: "GET", path: "/messaging/rooms/:roomId/polls",
    in: z.object({ roomId: resourceId }).strict(),
    out: z.object({ items: z.array(WorkspacePoll) }).strict(),
  },
  createPoll: {
    method: "POST", path: "/messaging/rooms/:roomId/polls",
    in: z.object({
      roomId: resourceId,
      question: z.string().trim().min(1).max(300),
      options: z.array(z.string().trim().min(1).max(160)).min(2).max(10),
    }).strict(),
    out: WorkspacePoll,
  },
  votePoll: {
    method: "POST", path: "/messaging/rooms/:roomId/polls/:pollId/vote",
    in: z.object({ roomId: resourceId, pollId: resourceId, optionId: z.string().min(1).max(64) }).strict(),
    out: WorkspacePoll,
  },
} as const;
