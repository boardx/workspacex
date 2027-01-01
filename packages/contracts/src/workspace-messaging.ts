import { z } from "zod";
import { BoardId, BoardRole } from "./whiteboard";

const memberId = z.string().min(1).max(200);
const resourceId = z.string().uuid();
const sequence = z.number().int().positive();
const watermark = z.number().int().nonnegative();
const cursor = z.string().min(1).max(512);
const timestamp = z.string().datetime({ offset: true });
const pageQuery = z.object({ cursor: cursor.optional(), limit: z.coerce.number().int().min(1).max(100).optional() });

export const WorkspacePresence = z.enum(["online", "away", "busy", "dnd", "in_huddle", "offline", "reconnecting"]);
export type WorkspacePresence = z.infer<typeof WorkspacePresence>;

export const PresenceCustomStatus = z.object({
  emoji: z.string().max(16).optional(),
  text: z.string().max(120).optional(),
  expiresAt: timestamp.nullable().optional(),
}).strict();
export type PresenceCustomStatus = z.infer<typeof PresenceCustomStatus>;

export const Colleague = z.object({
  userId: memberId,
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  presence: WorkspacePresence,
  statusEmoji: z.string().max(16).nullable().optional(),
  statusText: z.string().max(120).nullable().optional(),
  lastActiveAt: timestamp.nullable().optional(),
}).strict();

export const MessageReactionSummary = z.object({
  emoji: z.string().min(1).max(32),
  count: z.number().int().positive(),
  userIds: z.array(memberId),
}).strict();
export type MessageReactionSummary = z.infer<typeof MessageReactionSummary>;

export const MessageAttachmentCard = z.object({
  kind: z.enum(["file", "link", "whiteboard", "huddle_note"]),
  title: z.string().min(1).max(240),
  url: z.string().max(2048).optional(),
  subtitle: z.string().max(400).optional(),
  boardId: z.string().max(200).optional(),
}).strict();
export type MessageAttachmentCard = z.infer<typeof MessageAttachmentCard>;

export const WorkspaceMessage = z.object({
  messageId: resourceId,
  roomId: resourceId,
  authorUserId: memberId,
  authorDisplayName: z.string().optional(),
  authorAvatarUrl: z.string().nullable().optional(),
  sequence,
  text: z.string().min(1).max(10000),
  createdAt: timestamp,
  editedAt: timestamp.nullable().optional(),
  deletedAt: timestamp.nullable().optional(),
  parentMessageId: resourceId.nullable().optional(),
  replyCount: watermark.optional(),
  lastReplyAt: timestamp.nullable().optional(),
  pinnedAt: timestamp.nullable().optional(),
  pinnedByUserId: memberId.nullable().optional(),
  mentionedUserIds: z.array(memberId).optional(),
  reactions: z.array(MessageReactionSummary).optional(),
  attachments: z.array(MessageAttachmentCard).max(8).optional(),
  saved: z.boolean().optional(),
}).strict();
export type WorkspaceMessage = z.infer<typeof WorkspaceMessage>;

export const RoomKind = z.enum(["direct", "public_channel", "private_channel", "collaboration"]);
export type RoomKind = z.infer<typeof RoomKind>;

export const RoomNotificationMode = z.enum(["all", "mentions", "muted"]);
export type RoomNotificationMode = z.infer<typeof RoomNotificationMode>;

export const ChannelSummary = z.object({
  roomId: resourceId,
  kind: z.enum(["public_channel", "private_channel"]),
  slug: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  topic: z.string().max(500).default(""),
  description: z.string().max(1000).default(""),
  archived: z.boolean().default(false),
  memberCount: watermark,
  isMember: z.boolean(),
  notificationMode: RoomNotificationMode.default("all"),
  lastMessage: WorkspaceMessage.nullable(),
  unreadCount: watermark,
  activeHuddleCount: watermark.default(0),
  createdAt: timestamp,
}).strict();
export type ChannelSummary = z.infer<typeof ChannelSummary>;

export const ChannelMember = z.object({
  userId: memberId,
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  presence: WorkspacePresence,
  role: z.enum(["owner", "member"]),
  joinedAt: timestamp,
}).strict();
export type ChannelMember = z.infer<typeof ChannelMember>;

const directRoom = z.object({ roomId: resourceId, peer: Colleague }).strict();
const directRoomSummary = directRoom.extend({
  lastMessage: WorkspaceMessage.nullable(),
  unreadCount: watermark,
  notificationMode: RoomNotificationMode.optional(),
  activeHuddleCount: watermark.optional(),
}).strict();
export type DirectRoomSummary = z.infer<typeof directRoomSummary>;

export const FriendRelation = z.object({
  relationId: resourceId,
  peer: Colleague,
  direction: z.enum(["incoming", "outgoing"]),
  state: z.enum(["pending", "accepted", "declined", "withdrawn"]),
  version: sequence,
}).strict();

const readState = z.object({ throughSequence: watermark, unreadCount: watermark, totalUnread: watermark }).strict();
const collaborationRoom = z.object({ roomId: resourceId, boardId: BoardId }).strict();

export const HuddleTheme = z.enum(["warm_studio", "glass_office", "dark_lounge"]);
export type HuddleTheme = z.infer<typeof HuddleTheme>;

export const HuddleParticipant = z.object({
  userId: memberId,
  displayName: z.string(),
  avatarUrl: z.string().nullable().optional(),
  color: z.string().max(32),
  muted: z.boolean().default(true),
  cameraOn: z.boolean().default(false),
  // Per-seat stop counters. A later self-enable acknowledges the latest stop.
  micVersion: watermark.optional(),
  cameraVersion: watermark.optional(),
  screenSharing: z.boolean().default(false),
  handRaised: z.boolean().default(false),
  speaking: z.boolean().default(false),
  record: z.boolean().optional(),
  seatIndex: z.number().int().min(0).max(15).default(0),
  joinedAt: timestamp,
}).strict();
export type HuddleParticipant = z.infer<typeof HuddleParticipant>;

/** An optional meeting label, independent of the account or guest credential. */
export const MeetingDisplayName = z.string().trim().min(1).max(32)
  .regex(/^[^\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]+$/u)
  .regex(/[^\s\p{Cf}]/u);

/** Meeting-local seats that can never own a meeting or a WorkspaceX account. */
export const MEETING_GUEST_USER_PREFIX = "meeting-guest-";
export function isMeetingGuestUser(userId: string): boolean {
  return userId.startsWith(MEETING_GUEST_USER_PREFIX);
}

export const MeetingModeration = z.object({
  device: z.enum(["mic", "camera"]),
  hostJoinedAt: timestamp,
  targets: z.array(z.object({ userId: memberId, joinedAt: timestamp, version: watermark }).strict()).min(1).max(256),
}).strict();
export type MeetingModeration = z.infer<typeof MeetingModeration>;

// Among eligible seats the first current join breaks ties. The server and
// the confirmation dialog must agree on who can take over a meeting.
export function meetingSuccessor(people: readonly HuddleParticipant[], departing: string) {
  let successor: HuddleParticipant | undefined;
  for (const person of people) {
    if (person.userId === departing || isMeetingGuestUser(person.userId)) continue;
    if (!successor || person.seatIndex < successor.seatIndex) successor = person;
  }
  return successor;
}

export const HuddleSession = z.object({
  huddleId: resourceId,
  roomId: resourceId,
  roomName: z.string().max(120),
  title: z.string().max(160),
  mode: z.enum(["audio", "video", "3d"]),
  theme: HuddleTheme.default("warm_studio"),
  active: z.boolean(),
  startedByUserId: memberId,
  hostUserId: memberId.optional(),
  startedAt: timestamp,
  participants: z.array(HuddleParticipant),
  meeting: z.literal(true).optional(),
  /** A standalone meeting uses its UUID for signaling only. There is no chat room. */
  standalone: z.literal(true).optional(),
  /** Set only by an instant V2 meeting. Camera tracks stay on the participant's device. */
  avatarV2: z.literal(true).optional(),
  /** Device voice with optional direct visuals. The meeting mode is fixed at creation. */
  distributedVoice: z.literal(true).optional(),
  passwordRequired: z.boolean().optional(),
  planId: resourceId.optional(),
}).strict();
export type HuddleSession = z.infer<typeof HuddleSession>;

const meetingCode = z.string().regex(/^[1-9][0-9]{8}$/);
export const MeetingGuest = z.object({
  token: z.string().min(1),
  userId: memberId,
  displayName: z.string().min(1),
  // Public pre-join metadata only. Future participant fields stay private.
  meeting: HuddleSession.pick({
    huddleId: true, roomId: true, title: true, mode: true, active: true,
    standalone: true, meeting: true, avatarV2: true, distributedVoice: true, planId: true, startedAt: true, passwordRequired: true,
  }),
}).strict();
export type MeetingGuest = z.infer<typeof MeetingGuest>;

/** The remote ASR stop can take 20 seconds after receiving the end event. */
export const MEETING_FINALIZATION_MS = 30_000;
export const MEETING_ALREADY_JOINED = "MEETING_ALREADY_JOINED";
export const MEETING_PLAN_CONFLICT = "MEETING_PLAN_CONFLICT";
export const MEETING_PLAN_PAST = "MEETING_PLAN_PAST";
export const MEETING_PASSWORD_REQUIRED = "MEETING_PASSWORD_REQUIRED";
export const MEETING_PASSWORD_INVALID = "MEETING_PASSWORD_INVALID";
export const MEETING_PASSWORD_THROTTLED = "MEETING_PASSWORD_THROTTLED";

export const MeetingPassword = z.string().trim().min(4).max(32)
  .regex(/^[^\p{Cc}\p{Cs}\p{Cf}\p{Zl}\p{Zp}]+$/u);
export const MeetingPlanInput = z.object({
  roomId: resourceId.optional(),
  // On edit, omission keeps the current password and null removes it.
  password: MeetingPassword.nullable().optional(),
  title: HuddleSession.shape.title.trim().min(1),
  startsAt: timestamp,
  durationMinutes: z.number().int().min(1).max(1440),
  note: z.string().trim().max(500),
}).strict();
export type MeetingPlanInput = z.infer<typeof MeetingPlanInput>;
const planQuery = z.object({ planId: resourceId }).strict();
export const MeetingPlan = MeetingPlanInput.omit({ password: true }).extend({
  ...planQuery.shape,
  roomId: resourceId,
  standalone: z.literal(true).optional(),
  passwordRequired: z.boolean().optional(),
  createdByUserId: memberId,
  huddleId: resourceId.nullable().optional(),
});
export type MeetingPlan = z.infer<typeof MeetingPlan>;

/** Only final text from this caller's own opted-in microphone is accepted. */
export const MeetingSegmentInput = z.object({
  segmentId: z.string().trim().min(1).max(200),
  startMs: watermark.max(2147483647),
  endMs: watermark.max(2147483647),
  text: z.string().trim().min(1).max(8000),
}).strict();
export type MeetingSegmentInput = z.infer<typeof MeetingSegmentInput>;
const meetingSpeaker = z.object({ userId: memberId, displayName: z.string() }).strict();
export const MeetingSegment = MeetingSegmentInput.extend({ ...meetingSpeaker.shape, sequence });
export type MeetingSegment = z.infer<typeof MeetingSegment>;
export const MeetingSummary = z.object({
  planId: resourceId.optional(),
  standalone: HuddleSession.shape.standalone,
  huddleId: resourceId,
  roomId: resourceId,
  title: HuddleSession.shape.title,
  startedByUserId: memberId,
  startedAt: timestamp,
  endedAt: timestamp.nullable(),
  interrupted: z.literal(true).optional(),
  participants: z.array(meetingSpeaker),
}).strict();
export type MeetingSummary = z.infer<typeof MeetingSummary>;
export const MeetingDetail = MeetingSummary.extend({
  session: HuddleSession.nullable(),
  segments: z.array(MeetingSegment),
});
export type MeetingDetail = z.infer<typeof MeetingDetail>;
/** Stable nine-digit number. A linked session inherits the original plan number. */
export function meetingDigits(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (Math.imul(31, hash) + id.charCodeAt(i)) >>> 0;
  return String(100_000_000 + (hash % 900_000_000));
}

const meetingQuery = z.object({ huddleId: resourceId }).strict();

// Reject malformed relay settings before constructing an RTCPeerConnection.
// TURN URIs have no authority separator, embedded credentials or extra options.
export const MeetingTurnUrls = z.array(z.string().max(512).refine((value) => {
  const match = /^turns?:([\w.-]+|\[[\da-fA-F:.]+\])(?::(\d{1,5}))?(?:\?transport=(tcp|udp))?$/.exec(value);
  if (!match || (value.startsWith("turns:") && match[3] === "udp")) return false;
  if (match[2] && (Number(match[2]) < 1 || Number(match[2]) > 65535)) return false;
  try {
    return !!new URL(`https://${match[1]}`).hostname;
  } catch {
    return false;
  }
})).min(1).max(12);

export const MeetingIceServers = z.object({
  iceServers: z.array(z.object({
    urls: MeetingTurnUrls,
    username: z.string().min(1),
    credential: z.string().min(1),
  }).strict()),
  ttlSeconds: z.number().int().nonnegative(),
}).strict().refine(({ iceServers, ttlSeconds }) => (iceServers.length === 0) === (ttlSeconds === 0));
export type MeetingIceServers = z.infer<typeof MeetingIceServers>;

const historyQuery = z.union([
  z.object({
    roomId: resourceId,
    limit: pageQuery.shape.limit,
    beforeSequence: z.coerce.number().int().positive().optional(),
    parentMessageId: resourceId.optional(),
    pinnedOnly: z.coerce.boolean().optional(),
  }).strict(),
  z.object({
    roomId: resourceId,
    limit: pageQuery.shape.limit,
    afterSequence: z.coerce.number().int().nonnegative(),
    parentMessageId: resourceId.optional(),
  }).strict(),
]);

const messageInput = z.object({
  roomId: resourceId,
  clientMessageId: resourceId,
  text: z.string().trim().min(1).max(10000),
  parentMessageId: resourceId.optional(),
  mentionedUserIds: z.array(memberId).max(32).optional(),
  attachments: z.array(MessageAttachmentCard).max(8).optional(),
}).strict();

const messageHistory = z.object({ items: z.array(WorkspaceMessage), hasMore: z.boolean() }).strict();
const roomReadErrors = ["UNAUTHENTICATED", "ROOM_NOT_FOUND"] as const;
const roomSendErrors = [...roomReadErrors, "MESSAGE_ID_CONFLICT"] as const;

export const WORKSPACE_MESSAGING_YJS_SYNC = {
  path: "/messaging/yjs",
  protocol: "workspacex.messaging.yjs.v1",
  bearerSubprotocolPrefix: "workspacex.bearer.",
  inboundFrameBytes: 256 * 1024,
  presenceTtlMs: 35_000,
  typingTtlMs: 6_000,
} as const;

export const WorkspaceYjsClientFrame = z.discriminatedUnion("type", [
  z.object({ type: z.literal("subscribe"), roomIds: z.array(resourceId).max(100) }).strict(),
  z.object({ type: z.literal("unsubscribe"), roomIds: z.array(resourceId).max(100) }).strict(),
  z.object({ type: z.literal("yjs-update"), scope: z.string().min(1).max(160), updateBase64: z.string().min(1).max(196_000) }).strict(),
  z.object({
    type: z.literal("presence-update"),
    presence: z.enum(["online", "away", "busy", "dnd", "in_huddle"]),
    statusEmoji: z.string().max(16).nullable().optional(),
    statusText: z.string().max(120).nullable().optional(),
    activeRoomId: resourceId.nullable().optional(),
  }).strict(),
  z.object({ type: z.literal("typing"), roomId: resourceId, isTyping: z.boolean() }).strict(),
  z.object({
    type: z.literal("meeting-attendance"),
    roomId: resourceId,
    huddleId: resourceId,
    joinedAt: timestamp,
    action: z.enum(["attach", "leave"]),
  }).strict(),
  z.object({
    type: z.literal("huddle-signal"),
    roomId: resourceId,
    targetUserId: memberId.optional(),
    signalType: z.enum(["offer", "answer", "ice", "reaction", "seat", "media"]),
    payload: z.record(z.string(), z.unknown()),
  }).strict(),
  z.object({ type: z.literal("ping"), ts: z.number().int().nonnegative() }).strict(),
]);
export type WorkspaceYjsClientFrame = z.infer<typeof WorkspaceYjsClientFrame>;

export const WorkspaceMessagingEvent = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("presence"),
    userId: memberId,
    presence: WorkspacePresence,
    statusEmoji: z.string().max(16).nullable().optional(),
    statusText: z.string().max(120).nullable().optional(),
  }).strict(),
  z.object({ type: z.literal("presence-snapshot"), users: z.array(z.object({
    userId: memberId,
    displayName: z.string(),
    presence: WorkspacePresence,
    statusEmoji: z.string().max(16).nullable().optional(),
    statusText: z.string().max(120).nullable().optional(),
    activeRoomId: resourceId.nullable().optional(),
  }).strict()) }).strict(),
  z.object({ type: z.literal("yjs-sync"), scope: z.string().min(1).max(160), updateBase64: z.string().min(1) }).strict(),
  z.object({ type: z.literal("message-committed"), roomId: resourceId, throughSequence: sequence }).strict(),
  z.object({ type: z.literal("message-updated"), roomId: resourceId, messageId: resourceId, action: z.enum(["edited", "deleted", "pinned", "unpinned", "reaction"]) }).strict(),
  z.object({ type: z.literal("collaboration-message-committed"), roomId: resourceId, throughSequence: sequence }).strict(),
  z.object({ type: z.literal("read-updated"), roomId: resourceId, state: readState }).strict(),
  z.object({ type: z.literal("friendship-updated"), relationId: resourceId, version: sequence }).strict(),
  z.object({ type: z.literal("typing"), roomId: resourceId, userId: memberId, displayName: z.string(), isTyping: z.boolean() }).strict(),
  z.object({ type: z.literal("huddle-updated"), roomId: resourceId, huddle: HuddleSession.nullable() }).strict(),
  z.object({
    type: z.literal("huddle-signal"),
    roomId: resourceId,
    fromUserId: memberId,
    signalType: z.enum(["offer", "answer", "ice", "reaction", "seat", "media"]),
    payload: z.record(z.string(), z.unknown()),
  }).strict(),
  z.object({
    type: z.literal("notification-pushed"),
    notificationId: resourceId.optional(),
    kind: z.string().max(40),
    title: z.string().max(500),
    roomId: resourceId.nullable().optional(),
    huddleId: resourceId.optional(),
  }).strict(),
  z.object({ type: z.literal("pong"), ts: z.number().int().nonnegative() }).strict(),
]);
export type WorkspaceMessagingEvent = z.infer<typeof WorkspaceMessagingEvent>;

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
  listChannels: {
    method: "GET", path: "/messaging/channels",
    in: z.object({ includeAllPublic: z.coerce.boolean().optional(), includeArchived: z.coerce.boolean().optional() }).strict(),
    out: z.object({ items: z.array(ChannelSummary), totalUnread: watermark }).strict(),
    err: ["UNAUTHENTICATED", "NO_ORGANIZATION_ACCESS"] as const,
  },
  createChannel: {
    method: "POST", path: "/messaging/channels",
    in: z.object({
      name: z.string().trim().min(1).max(80),
      kind: z.enum(["public_channel", "private_channel"]).default("public_channel"),
      topic: z.string().trim().max(500).optional(),
      description: z.string().trim().max(1000).optional(),
      memberUserIds: z.array(memberId).max(50).optional(),
    }).strict(),
    out: ChannelSummary,
    err: ["UNAUTHENTICATED", "NO_ORGANIZATION_ACCESS", "CHANNEL_NAME_CONFLICT"] as const,
  },
  updateChannel: {
    method: "PATCH", path: "/messaging/channels/:roomId",
    in: z.object({
      roomId: resourceId,
      name: z.string().trim().min(1).max(80).optional(),
      topic: z.string().trim().max(500).optional(),
      description: z.string().trim().max(1000).optional(),
      archived: z.boolean().optional(),
    }).strict(),
    out: ChannelSummary,
    err: ["UNAUTHENTICATED", "ROOM_NOT_FOUND", "FORBIDDEN"] as const,
  },
  joinChannel: {
    method: "POST", path: "/messaging/channels/:roomId/join",
    in: z.object({ roomId: resourceId }).strict(),
    out: ChannelSummary,
    err: ["UNAUTHENTICATED", "ROOM_NOT_FOUND", "FORBIDDEN"] as const,
  },
  leaveChannel: {
    method: "POST", path: "/messaging/channels/:roomId/leave",
    in: z.object({ roomId: resourceId }).strict(),
    out: z.object({ ok: z.literal(true) }).strict(),
    err: ["UNAUTHENTICATED", "ROOM_NOT_FOUND"] as const,
  },
  listChannelMembers: {
    method: "GET", path: "/messaging/channels/:roomId/members",
    in: z.object({ roomId: resourceId }).strict(),
    out: z.object({ items: z.array(ChannelMember) }).strict(),
    err: roomReadErrors,
  },
  inviteChannelMember: {
    method: "POST", path: "/messaging/channels/:roomId/members",
    in: z.object({ roomId: resourceId, userId: memberId }).strict(),
    out: ChannelMember,
    err: ["UNAUTHENTICATED", "ROOM_NOT_FOUND", "COLLEAGUE_NOT_FOUND", "FORBIDDEN"] as const,
  },
  setRoomNotificationMode: {
    method: "POST", path: "/messaging/rooms/:roomId/notification-mode",
    in: z.object({ roomId: resourceId, mode: RoomNotificationMode }).strict(),
    out: z.object({ roomId: resourceId, mode: RoomNotificationMode }).strict(),
    err: roomReadErrors,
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
  editMessage: {
    method: "PATCH", path: "/messaging/rooms/:roomId/messages/:messageId",
    in: z.object({ roomId: resourceId, messageId: resourceId, text: z.string().trim().min(1).max(10000) }).strict(),
    out: WorkspaceMessage,
    err: ["UNAUTHENTICATED", "ROOM_NOT_FOUND", "MESSAGE_NOT_FOUND", "FORBIDDEN"] as const,
  },
  deleteMessage: {
    method: "DELETE", path: "/messaging/rooms/:roomId/messages/:messageId",
    in: z.object({ roomId: resourceId, messageId: resourceId }).strict(),
    out: WorkspaceMessage,
    err: ["UNAUTHENTICATED", "ROOM_NOT_FOUND", "MESSAGE_NOT_FOUND", "FORBIDDEN"] as const,
  },
  toggleReaction: {
    method: "POST", path: "/messaging/rooms/:roomId/messages/:messageId/reactions",
    in: z.object({ roomId: resourceId, messageId: resourceId, emoji: z.string().trim().min(1).max(32) }).strict(),
    out: z.object({ messageId: resourceId, reactions: z.array(MessageReactionSummary) }).strict(),
    err: ["UNAUTHENTICATED", "ROOM_NOT_FOUND", "MESSAGE_NOT_FOUND"] as const,
  },
  pinMessage: {
    method: "POST", path: "/messaging/rooms/:roomId/messages/:messageId/pin",
    in: z.object({ roomId: resourceId, messageId: resourceId, pinned: z.boolean() }).strict(),
    out: WorkspaceMessage,
    err: ["UNAUTHENTICATED", "ROOM_NOT_FOUND", "MESSAGE_NOT_FOUND"] as const,
  },
  toggleSaveMessage: {
    method: "POST", path: "/messaging/rooms/:roomId/messages/:messageId/save",
    in: z.object({ roomId: resourceId, messageId: resourceId, saved: z.boolean() }).strict(),
    out: z.object({ messageId: resourceId, saved: z.boolean() }).strict(),
    err: ["UNAUTHENTICATED", "ROOM_NOT_FOUND", "MESSAGE_NOT_FOUND"] as const,
  },
  listSavedMessages: {
    method: "GET", path: "/messaging/saved-messages",
    in: z.object({ limit: pageQuery.shape.limit }).strict(),
    out: z.object({ items: z.array(WorkspaceMessage) }).strict(),
    err: ["UNAUTHENTICATED", "NO_ORGANIZATION_ACCESS"] as const,
  },
  searchMessages: {
    method: "GET", path: "/messaging/search",
    in: z.object({ query: z.string().trim().min(1).max(160), roomId: resourceId.optional(), limit: pageQuery.shape.limit }).strict(),
    out: z.object({ items: z.array(WorkspaceMessage.extend({ roomName: z.string().optional() })) }).strict(),
    err: ["UNAUTHENTICATED", "NO_ORGANIZATION_ACCESS"] as const,
  },
  markRead: {
    method: "POST", path: "/messaging/rooms/:roomId/read",
    in: z.object({ roomId: resourceId, throughSequence: watermark }).strict(),
    out: readState,
    err: ["UNAUTHENTICATED", "ROOM_NOT_FOUND", "SEQUENCE_OUT_OF_RANGE"] as const,
  },
  startOrJoinHuddle: {
    method: "POST", path: "/messaging/rooms/:roomId/huddle/join",
    in: z.object({
      roomId: resourceId,
      expectedId: resourceId.optional(),
      planId: resourceId.optional(),
      createOnly: z.boolean().optional(),
      avatarV2: z.literal(true).optional(),
      distributedVoice: z.literal(true).optional(),
      record: z.boolean().optional(),
      meetingDisplayName: MeetingDisplayName.optional(),
      password: MeetingPassword.optional(),
      title: z.string().trim().max(160).optional(),
      mode: z.enum(["audio", "video", "3d"]).optional(),
      theme: HuddleTheme.optional(),
      seatIndex: z.number().int().min(0).max(15).optional(),
    }).strict().refine((input) => !input.avatarV2 || (!!input.expectedId && input.mode === "video" && input.record !== undefined))
      .refine((input) => !input.distributedVoice || (!!input.expectedId && !input.avatarV2 && !input.planId &&
        (input.mode === "audio" || input.mode === "video") && input.record === false))
      .refine((input) => !(input.meetingDisplayName || input.password) || (
      input.record !== undefined && (input.mode === "audio" || input.mode === "video")
    )),
    out: HuddleSession,
    err: [...roomReadErrors, MEETING_ALREADY_JOINED, MEETING_PLAN_CONFLICT, MEETING_PLAN_PAST, "FORBIDDEN",
      MEETING_PASSWORD_REQUIRED, MEETING_PASSWORD_INVALID, MEETING_PASSWORD_THROTTLED] as const,
  },
  updateHuddleParticipant: {
    method: "PATCH", path: "/messaging/rooms/:roomId/huddle/me",
    in: z.object({
      roomId: resourceId,
      expectedId: resourceId.optional(),
      expectedJoinedAt: timestamp.optional(),
      moderate: MeetingModeration.optional(),
      micVersion: watermark.optional(),
      cameraVersion: watermark.optional(),
      record: z.boolean().optional(),
      muted: z.boolean().optional(),
      cameraOn: z.boolean().optional(),
      screenSharing: z.boolean().optional(),
      handRaised: z.boolean().optional(),
      speaking: z.boolean().optional(),
      seatIndex: z.number().int().min(0).max(15).optional(),
      mode: z.enum(["audio", "video", "3d"]).optional(),
      theme: HuddleTheme.optional(),
    }).strict().refine((input) => !input.moderate || (input.expectedId !== undefined &&
      Object.keys(input).every((key) => ["roomId", "expectedId", "moderate"].includes(key)))),
    out: HuddleSession,
    err: [...roomReadErrors, "FORBIDDEN"] as const,
  },
  leaveHuddle: {
    method: "POST", path: "/messaging/rooms/:roomId/huddle/leave",
    in: z.object({ roomId: resourceId, expectedId: resourceId.optional(), expectedJoinedAt: timestamp.optional() }).strict(),
    out: z.object({ roomId: resourceId, huddle: HuddleSession.nullable() }).strict(),
    err: roomReadErrors,
  },
  listActiveHuddles: {
    method: "GET", path: "/messaging/huddles",
    in: z.object({}).strict(),
    out: z.object({ items: z.array(HuddleSession) }).strict(),
    err: ["UNAUTHENTICATED", "NO_ORGANIZATION_ACCESS"] as const,
  },
  startInstantMeeting: {
    method: "POST", path: "/messaging/meetings/instant",
    in: z.object({
      mode: z.enum(["audio", "video"]),
      title: MeetingPlanInput.shape.title,
      record: z.boolean(),
      meetingDisplayName: MeetingDisplayName.optional(),
      planId: resourceId.optional(),
      password: MeetingPassword.optional(),
      avatarV2: z.literal(true).optional(),
      distributedVoice: z.literal(true).optional(),
    }).strict().refine((input) => !input.distributedVoice || (!input.planId && !input.avatarV2 && !input.record))
      .refine((input) => !(input.planId && (input.password || input.avatarV2)) &&
      (!input.avatarV2 || input.mode === "video")),
    out: HuddleSession,
    err: [...roomReadErrors, "NO_ORGANIZATION_ACCESS", "FORBIDDEN", MEETING_PLAN_CONFLICT, MEETING_PLAN_PAST] as const,
  },
  createMeetingGuest: {
    method: "POST", path: "/messaging/meetings/guest",
    in: z.union([meetingQuery, z.object({ code: meetingCode }).strict()]),
    out: MeetingGuest,
    err: ["ROOM_NOT_FOUND", "MEETING_LOOKUP_LIMIT", MEETING_PLAN_CONFLICT] as const,
  },
  resolveInstantMeeting: {
    method: "POST", path: "/messaging/meetings/resolve",
    in: z.object({ code: meetingCode }).strict(),
    out: HuddleSession,
    err: [...roomReadErrors, "MEETING_LOOKUP_LIMIT"] as const,
  },
  previewInstantMeeting: {
    method: "GET", path: "/messaging/meetings/:huddleId/preview",
    in: meetingQuery,
    out: HuddleSession,
    err: roomReadErrors,
  },
  renameMeeting: {
    method: "PATCH", path: "/messaging/meetings/:huddleId/title",
    in: meetingQuery.extend({ title: MeetingPlanInput.shape.title }),
    out: z.object({ title: HuddleSession.shape.title }).strict(),
    err: [...roomReadErrors, "FORBIDDEN"] as const,
  },
  listMeetingPlans: {
    method: "GET", path: "/messaging/meeting-plans",
    in: z.object({}).strict(),
    out: z.object({ items: z.array(MeetingPlan) }).strict(),
    err: ["UNAUTHENTICATED", "NO_ORGANIZATION_ACCESS"] as const,
  },
  createMeetingPlan: {
    method: "POST", path: "/messaging/meeting-plans",
    in: MeetingPlanInput,
    out: MeetingPlan,
    err: [...roomReadErrors, MEETING_PLAN_CONFLICT, MEETING_PLAN_PAST] as const,
  },
  updateMeetingPlan: {
    method: "PATCH", path: "/messaging/meeting-plans/:planId",
    in: MeetingPlanInput.extend(planQuery.shape),
    out: MeetingPlan,
    err: [...roomReadErrors, MEETING_PLAN_CONFLICT, MEETING_PLAN_PAST, "FORBIDDEN"] as const,
  },
  cancelMeetingPlan: {
    method: "DELETE", path: "/messaging/meeting-plans/:planId",
    in: planQuery,
    out: z.object({ ok: z.literal(true) }).strict(),
    err: [...roomReadErrors, "FORBIDDEN"] as const,
  },
  listMeetings: {
    method: "GET", path: "/messaging/meetings",
    in: z.object({ roomId: resourceId.optional() }).strict(),
    out: z.object({ items: z.array(MeetingSummary) }).strict(),
    err: roomReadErrors,
  },
  getMeeting: {
    method: "GET", path: "/messaging/meetings/:huddleId",
    in: meetingQuery.extend({ after: z.coerce.number().int().min(0).max(2147483647).optional() }),
    out: MeetingDetail,
    err: roomReadErrors,
  },
  meetingIceServers: {
    method: "POST", path: "/messaging/meetings/:huddleId/ice",
    in: meetingQuery.extend({ joinedAt: timestamp }),
    out: MeetingIceServers,
    err: roomReadErrors,
  },
  appendMeetingSegment: {
    method: "POST", path: "/messaging/meetings/:huddleId/segments",
    in: MeetingSegmentInput.extend(meetingQuery.shape).refine((s) => s.endMs >= s.startMs, { path: ["endMs"] }),
    out: MeetingSegment,
    err: [...roomSendErrors, "FORBIDDEN"] as const,
  },
  endMeeting: {
    method: "POST", path: "/messaging/meetings/:huddleId/end",
    in: meetingQuery,
    out: MeetingDetail,
    err: [...roomReadErrors, "FORBIDDEN"] as const,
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
