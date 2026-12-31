import type { workspaceMessaging as C } from "@repo/contracts";
import type { z } from "zod";
import type { Principal } from "../../domain/principal";

export const WORKSPACE_MESSAGING = Symbol("WorkspaceMessaging");

export type WorkspaceMessagingErrorCode =
  | "NO_ORGANIZATION_ACCESS"
  | "COLLEAGUE_NOT_FOUND"
  | "SELF_TARGET"
  | "ROOM_NOT_FOUND"
  | "MEETING_LOOKUP_LIMIT"
  | "MEETING_PASSWORD_REQUIRED"
  | "MEETING_PASSWORD_INVALID"
  | "MEETING_PASSWORD_THROTTLED"
  | "MEETING_ALREADY_JOINED"
  | "MEETING_PLAN_PAST"
  | "MEETING_PLAN_CONFLICT"
  | "MESSAGE_NOT_FOUND"
  | "MESSAGE_ID_CONFLICT"
  | "SEQUENCE_OUT_OF_RANGE"
  | "CHANNEL_NAME_CONFLICT"
  | "FORBIDDEN";

export class WorkspaceMessagingError extends Error {
  constructor(readonly reasonCode: WorkspaceMessagingErrorCode) {
    super(reasonCode);
  }
}

export function slugifyChannelName(name: string): string {
  const normalized = name
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^\p{L}\p{N}-]+/gu, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return normalized.slice(0, 64) || "channel";
}

export interface WorkspaceMessaging {
  listDirectRooms(actor: Principal, query: z.infer<typeof C.operations.listDirectRooms.in>): Promise<z.infer<typeof C.operations.listDirectRooms.out>>;
  openDirectRoom(actor: Principal, peerUserId: string): Promise<z.infer<typeof C.operations.openDirectRoom.out>>;
  listChannels(actor: Principal, query: z.infer<typeof C.operations.listChannels.in>): Promise<z.infer<typeof C.operations.listChannels.out>>;
  createChannel(actor: Principal, input: z.infer<typeof C.operations.createChannel.in>): Promise<z.infer<typeof C.operations.createChannel.out>>;
  updateChannel(actor: Principal, input: z.infer<typeof C.operations.updateChannel.in>): Promise<z.infer<typeof C.operations.updateChannel.out>>;
  joinChannel(actor: Principal, roomId: string): Promise<z.infer<typeof C.operations.joinChannel.out>>;
  leaveChannel(actor: Principal, roomId: string): Promise<{ ok: true }>;
  listChannelMembers(actor: Principal, roomId: string): Promise<z.infer<typeof C.operations.listChannelMembers.out>>;
  inviteChannelMember(actor: Principal, input: z.infer<typeof C.operations.inviteChannelMember.in>): Promise<z.infer<typeof C.operations.inviteChannelMember.out>>;
  setRoomNotificationMode(actor: Principal, input: z.infer<typeof C.operations.setRoomNotificationMode.in>): Promise<z.infer<typeof C.operations.setRoomNotificationMode.out>>;
  listMessages(actor: Principal, query: z.infer<typeof C.operations.listMessages.in>): Promise<z.infer<typeof C.operations.listMessages.out>>;
  sendMessage(actor: Principal, input: z.infer<typeof C.operations.sendMessage.in>): Promise<z.infer<typeof C.operations.sendMessage.out>>;
  editMessage(actor: Principal, input: z.infer<typeof C.operations.editMessage.in>): Promise<z.infer<typeof C.operations.editMessage.out>>;
  deleteMessage(actor: Principal, input: z.infer<typeof C.operations.deleteMessage.in>): Promise<z.infer<typeof C.operations.deleteMessage.out>>;
  toggleReaction(actor: Principal, input: z.infer<typeof C.operations.toggleReaction.in>): Promise<z.infer<typeof C.operations.toggleReaction.out>>;
  pinMessage(actor: Principal, input: z.infer<typeof C.operations.pinMessage.in>): Promise<z.infer<typeof C.operations.pinMessage.out>>;
  toggleSaveMessage(actor: Principal, input: z.infer<typeof C.operations.toggleSaveMessage.in>): Promise<z.infer<typeof C.operations.toggleSaveMessage.out>>;
  listSavedMessages(actor: Principal, limit?: number): Promise<z.infer<typeof C.operations.listSavedMessages.out>>;
  searchMessages(actor: Principal, query: z.infer<typeof C.operations.searchMessages.in>): Promise<z.infer<typeof C.operations.searchMessages.out>>;
  markRead(actor: Principal, input: z.infer<typeof C.operations.markRead.in>): Promise<z.infer<typeof C.operations.markRead.out>>;
  startOrJoinHuddle(actor: Principal, input: z.infer<typeof C.operations.startOrJoinHuddle.in>): Promise<z.infer<typeof C.operations.startOrJoinHuddle.out>>;
  updateHuddleParticipant(actor: Principal, input: z.infer<typeof C.operations.updateHuddleParticipant.in>): Promise<z.infer<typeof C.operations.updateHuddleParticipant.out>>;
  leaveHuddle(actor: Principal, roomId: string, expectedId?: string, expectedJoinedAt?: string): Promise<z.infer<typeof C.operations.leaveHuddle.out>>;
  listActiveHuddles(actor: Principal): Promise<z.infer<typeof C.operations.listActiveHuddles.out>>;
  startInstantMeeting(actor: Principal, input: z.infer<typeof C.operations.startInstantMeeting.in>): Promise<C.HuddleSession>;
  createMeetingGuest(peer: string, input: z.infer<typeof C.operations.createMeetingGuest.in>): Promise<C.MeetingGuest>;
  resolveInstantMeeting(actor: Principal, code: string): Promise<C.HuddleSession>;
  previewInstantMeeting(actor: Principal, huddleId: string): Promise<C.HuddleSession>;
  renameMeeting(actor: Principal, input: z.infer<typeof C.operations.renameMeeting.in>): Promise<{ title: string }>;
  listMeetingPlans(actor: Principal): Promise<z.infer<typeof C.operations.listMeetingPlans.out>>;
  createMeetingPlan(actor: Principal, input: C.MeetingPlanInput): Promise<C.MeetingPlan>;
  updateMeetingPlan(actor: Principal, input: z.infer<typeof C.operations.updateMeetingPlan.in>): Promise<C.MeetingPlan>;
  cancelMeetingPlan(actor: Principal, planId: string): Promise<{ ok: true }>;
  listMeetings(actor: Principal, roomId?: string): Promise<z.infer<typeof C.operations.listMeetings.out>>;
  getMeeting(actor: Principal, huddleId: string, after?: number): Promise<C.MeetingDetail>;
  meetingIceServers(actor: Principal, input: z.infer<typeof C.operations.meetingIceServers.in>): Promise<C.MeetingIceServers>;
  appendMeetingSegment(actor: Principal, input: z.infer<typeof C.operations.appendMeetingSegment.in>): Promise<C.MeetingSegment>;
  endMeeting(actor: Principal, huddleId: string): Promise<C.MeetingDetail>;
  isRoomMember(actor: Principal, roomId: string): Promise<boolean>;
}
