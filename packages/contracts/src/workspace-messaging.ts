import { z } from "zod";
import { BoardId, BoardRole } from "./whiteboard";

const memberId = z.string().min(1).max(200);
const resourceId = z.string().uuid();
const sequence = z.number().int().positive();
const watermark = z.number().int().nonnegative();
const cursor = z.string().min(1).max(512);
const timestamp = z.string().datetime({ offset: true });
const pageQuery = z.object({ cursor: cursor.optional(), limit: z.coerce.number().int().min(1).max(100).optional() });

export const WorkspacePresence = z.enum(["online", "offline", "reconnecting"]);

export const Colleague = z.object({
  userId: memberId,
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  presence: WorkspacePresence,
}).strict();

export const WorkspaceMessage = z.object({
  messageId: resourceId,
  roomId: resourceId,
  authorUserId: memberId,
  sequence,
  text: z.string().min(1).max(10000),
  createdAt: timestamp,
}).strict();

const directRoom = z.object({ roomId: resourceId, peer: Colleague }).strict();
const directRoomSummary = directRoom.extend({
  lastMessage: WorkspaceMessage.nullable(),
  unreadCount: watermark,
}).strict();

export const FriendRelation = z.object({
  relationId: resourceId,
  peer: Colleague,
  direction: z.enum(["incoming", "outgoing"]),
  state: z.enum(["pending", "accepted", "declined", "withdrawn"]),
  version: sequence,
}).strict();

const readState = z.object({ throughSequence: watermark, unreadCount: watermark, totalUnread: watermark }).strict();
const collaborationRoom = z.object({ roomId: resourceId, boardId: BoardId }).strict();
const historyQuery = z.union([
  z.object({ roomId: resourceId, limit: pageQuery.shape.limit, beforeSequence: z.coerce.number().int().positive().optional() }).strict(),
  z.object({ roomId: resourceId, limit: pageQuery.shape.limit, afterSequence: z.coerce.number().int().nonnegative() }).strict(),
]);

const messageInput = z.object({
  roomId: resourceId,
  clientMessageId: resourceId,
  text: z.string().trim().min(1).max(10000),
}).strict();
const messageHistory = z.object({ items: z.array(WorkspaceMessage), hasMore: z.boolean() }).strict();
const roomReadErrors = ["UNAUTHENTICATED", "ROOM_NOT_FOUND"] as const;
const roomSendErrors = [...roomReadErrors, "MESSAGE_ID_CONFLICT"] as const;

export const WorkspaceMessagingEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("presence"), userId: memberId, presence: WorkspacePresence }).strict(),
  z.object({ type: z.literal("message-committed"), roomId: resourceId, throughSequence: sequence }).strict(),
  z.object({ type: z.literal("collaboration-message-committed"), roomId: resourceId, throughSequence: sequence }).strict(),
  z.object({ type: z.literal("read-updated"), roomId: resourceId, state: readState }).strict(),
  z.object({ type: z.literal("friendship-updated"), relationId: resourceId, version: sequence }).strict(),
]);

/** Organization and caller identity always come from the authenticated session. */
export const operations = {
  listColleagues: {
    method: "GET", path: "/messaging/colleagues",
    in: pageQuery.extend({ query: z.string().trim().max(160).optional() }).strict(),
    out: z.object({ items: z.array(Colleague), nextCursor: cursor.nullable() }).strict(),
    err: ["UNAUTHENTICATED", "NO_ORGANIZATION_ACCESS"] as const,
  },
  listDirectRooms: {
    method: "GET", path: "/messaging/rooms",
    in: pageQuery.strict(),
    out: z.object({ items: z.array(directRoomSummary), nextCursor: cursor.nullable(), totalUnread: watermark }).strict(),
    err: ["UNAUTHENTICATED", "NO_ORGANIZATION_ACCESS"] as const,
  },
  openDirectRoom: {
    method: "POST", path: "/messaging/direct-rooms",
    in: z.object({ peerUserId: memberId }).strict(),
    out: directRoom,
    err: ["UNAUTHENTICATED", "COLLEAGUE_NOT_FOUND", "SELF_TARGET"] as const,
  },
  listMessages: {
    method: "GET", path: "/messaging/rooms/:roomId/messages",
    in: historyQuery,
    out: messageHistory,
    err: roomReadErrors,
  },
  sendMessage: {
    method: "POST", path: "/messaging/rooms/:roomId/messages",
    in: messageInput,
    out: WorkspaceMessage,
    err: roomSendErrors,
  },
  markRead: {
    method: "POST", path: "/messaging/rooms/:roomId/read",
    in: z.object({ roomId: resourceId, throughSequence: watermark }).strict(),
    out: readState,
    err: ["UNAUTHENTICATED", "ROOM_NOT_FOUND", "SEQUENCE_OUT_OF_RANGE"] as const,
  },
  listFriends: {
    method: "GET", path: "/messaging/friends",
    in: pageQuery.strict(),
    out: z.object({ items: z.array(FriendRelation), nextCursor: cursor.nullable() }).strict(),
    err: ["UNAUTHENTICATED", "NO_ORGANIZATION_ACCESS"] as const,
  },
  requestFriend: {
    method: "POST", path: "/messaging/friend-requests",
    in: z.object({ peerUserId: memberId }).strict(),
    out: FriendRelation,
    err: ["UNAUTHENTICATED", "COLLEAGUE_NOT_FOUND", "SELF_TARGET"] as const,
  },
  resolveFriendRequest: {
    method: "POST", path: "/messaging/friend-requests/:relationId/resolve",
    in: z.object({
      relationId: resourceId, decision: z.enum(["accept", "decline", "withdraw"]), expectedVersion: sequence,
    }).strict(),
    out: FriendRelation,
    err: ["UNAUTHENTICATED", "RELATION_NOT_FOUND", "VERSION_CHANGED", "INVALID_TRANSITION"] as const,
  },
  createCollaborationRoom: {
    method: "POST", path: "/collaboration/rooms",
    in: z.union([
      z.object({ requestId: resourceId, projectId: z.string().min(1).max(200), boardId: BoardId }).strict(),
      z.object({ requestId: resourceId, directRoomId: resourceId }).strict(),
    ]),
    out: collaborationRoom,
    err: ["UNAUTHENTICATED", "RESOURCE_NOT_FOUND", "REQUEST_ID_CONFLICT"] as const,
  },
  listCollaborationMessages: {
    method: "GET", path: "/collaboration/rooms/:roomId/messages",
    in: historyQuery,
    out: messageHistory,
    err: roomReadErrors,
  },
  sendCollaborationMessage: {
    method: "POST", path: "/collaboration/rooms/:roomId/messages",
    in: messageInput,
    out: WorkspaceMessage,
    err: roomSendErrors,
  },
  joinCollaborationRoom: {
    method: "POST", path: "/collaboration/rooms/:roomId/join",
    in: z.object({ roomId: resourceId }).strict(),
    out: collaborationRoom.extend({
      boardRole: BoardRole,
      connectionToken: z.string().min(1),
      expiresAt: timestamp,
    }).strict(),
    err: ["UNAUTHENTICATED", "ROOM_NOT_FOUND"] as const,
  },
} as const;
