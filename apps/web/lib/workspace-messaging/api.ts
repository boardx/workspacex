import { workspaceMessaging as C } from "@repo/contracts";
import { operations as notifOps, type NotificationPreferences } from "@repo/contracts/notifications";
import type { z } from "zod";
import { apiRequest } from "@/lib/api-client";

const ops = C.operations;

export type DirectRoomSummary = z.infer<typeof ops.listDirectRooms.out>["items"][number];
export type ChannelSummary = z.infer<typeof C.ChannelSummary>;
export type ChannelMember = z.infer<typeof C.ChannelMember>;
export type WorkspaceMessage = z.infer<typeof C.WorkspaceMessage>;
export type HuddleSession = z.infer<typeof C.HuddleSession>;
export type HuddleParticipant = z.infer<typeof C.HuddleParticipant>;
export type HuddleTheme = z.infer<typeof C.HuddleTheme>;
export type RoomNotificationMode = z.infer<typeof C.RoomNotificationMode>;
export type MessageAttachmentCard = z.infer<typeof C.MessageAttachmentCard>;

function roomPath(template: string, roomId: string, messageId?: string): string {
  let out = template.replace(":roomId", encodeURIComponent(roomId));
  if (messageId) out = out.replace(":messageId", encodeURIComponent(messageId));
  return out;
}

export async function listDirectRooms(sessionToken: string, signal?: AbortSignal) {
  const res = await apiRequest<unknown>(ops.listDirectRooms.path, { sessionToken, query: { limit: "100" }, signal });
  return ops.listDirectRooms.out.parse(res);
}

export async function openDirectRoom(sessionToken: string, peerUserId: string) {
  const res = await apiRequest<unknown>(ops.openDirectRoom.path, {
    method: "POST",
    sessionToken,
    body: ops.openDirectRoom.in.parse({ peerUserId }),
  });
  return ops.openDirectRoom.out.parse(res);
}

export async function listChannels(sessionToken: string, options?: { includeAllPublic?: boolean; includeArchived?: boolean }, signal?: AbortSignal) {
  const res = await apiRequest<unknown>(ops.listChannels.path, {
    sessionToken,
    query: {
      includeAllPublic: options?.includeAllPublic ? "true" : undefined,
      includeArchived: options?.includeArchived ? "true" : undefined,
    },
    signal,
  });
  return ops.listChannels.out.parse(res);
}

export async function createChannel(
  sessionToken: string,
  input: z.input<typeof ops.createChannel.in>,
) {
  const res = await apiRequest<unknown>(ops.createChannel.path, {
    method: "POST",
    sessionToken,
    body: ops.createChannel.in.parse(input),
  });
  return ops.createChannel.out.parse(res);
}

export async function updateChannel(
  sessionToken: string,
  roomId: string,
  patch: { name?: string; topic?: string; description?: string; archived?: boolean },
) {
  const res = await apiRequest<unknown>(roomPath(ops.updateChannel.path, roomId), {
    method: "PATCH",
    sessionToken,
    body: patch,
  });
  return ops.updateChannel.out.parse(res);
}

export async function joinChannel(sessionToken: string, roomId: string) {
  const res = await apiRequest<unknown>(roomPath(ops.joinChannel.path, roomId), { method: "POST", sessionToken, body: {} });
  return ops.joinChannel.out.parse(res);
}

export async function leaveChannel(sessionToken: string, roomId: string) {
  const res = await apiRequest<unknown>(roomPath(ops.leaveChannel.path, roomId), { method: "POST", sessionToken, body: {} });
  return ops.leaveChannel.out.parse(res);
}

export async function listChannelMembers(sessionToken: string, roomId: string, signal?: AbortSignal) {
  const res = await apiRequest<unknown>(roomPath(ops.listChannelMembers.path, roomId), { sessionToken, signal });
  return ops.listChannelMembers.out.parse(res);
}

export async function inviteChannelMember(sessionToken: string, roomId: string, userId: string) {
  const res = await apiRequest<unknown>(roomPath(ops.inviteChannelMember.path, roomId), {
    method: "POST",
    sessionToken,
    body: { userId },
  });
  return ops.inviteChannelMember.out.parse(res);
}

export async function setRoomNotificationMode(sessionToken: string, roomId: string, mode: RoomNotificationMode) {
  const res = await apiRequest<unknown>(roomPath(ops.setRoomNotificationMode.path, roomId), {
    method: "POST",
    sessionToken,
    body: { mode },
  });
  return ops.setRoomNotificationMode.out.parse(res);
}

export async function listRoomMessages(
  sessionToken: string,
  roomId: string,
  options?: { limit?: number; beforeSequence?: number; afterSequence?: number; parentMessageId?: string; pinnedOnly?: boolean },
  signal?: AbortSignal,
) {
  const query: Record<string, string | undefined> = {
    limit: options?.limit ? String(options.limit) : undefined,
    beforeSequence: options?.beforeSequence ? String(options.beforeSequence) : undefined,
    afterSequence: options?.afterSequence !== undefined ? String(options.afterSequence) : undefined,
    parentMessageId: options?.parentMessageId,
    pinnedOnly: options?.pinnedOnly ? "true" : undefined,
  };
  const res = await apiRequest<unknown>(roomPath(ops.listMessages.path, roomId), { sessionToken, query, signal });
  return ops.listMessages.out.parse(res);
}

export async function sendRoomMessage(
  sessionToken: string,
  roomId: string,
  input: { clientMessageId: string; text: string; parentMessageId?: string; mentionedUserIds?: string[]; attachments?: MessageAttachmentCard[] },
) {
  const res = await apiRequest<unknown>(roomPath(ops.sendMessage.path, roomId), {
    method: "POST",
    sessionToken,
    body: input,
  });
  return ops.sendMessage.out.parse(res);
}

export async function editRoomMessage(sessionToken: string, roomId: string, messageId: string, text: string) {
  const res = await apiRequest<unknown>(roomPath(ops.editMessage.path, roomId, messageId), {
    method: "PATCH",
    sessionToken,
    body: { text },
  });
  return ops.editMessage.out.parse(res);
}

export async function deleteRoomMessage(sessionToken: string, roomId: string, messageId: string) {
  const res = await apiRequest<unknown>(roomPath(ops.deleteMessage.path, roomId, messageId), {
    method: "DELETE",
    sessionToken,
  });
  return ops.deleteMessage.out.parse(res);
}

export async function toggleMessageReaction(sessionToken: string, roomId: string, messageId: string, emoji: string) {
  const res = await apiRequest<unknown>(roomPath(ops.toggleReaction.path, roomId, messageId), {
    method: "POST",
    sessionToken,
    body: { emoji },
  });
  return ops.toggleReaction.out.parse(res);
}

export async function pinRoomMessage(sessionToken: string, roomId: string, messageId: string, pinned: boolean) {
  const res = await apiRequest<unknown>(roomPath(ops.pinMessage.path, roomId, messageId), {
    method: "POST",
    sessionToken,
    body: { pinned },
  });
  return ops.pinMessage.out.parse(res);
}

export async function toggleSaveRoomMessage(sessionToken: string, roomId: string, messageId: string, saved: boolean) {
  const res = await apiRequest<unknown>(roomPath(ops.toggleSaveMessage.path, roomId, messageId), {
    method: "POST",
    sessionToken,
    body: { saved },
  });
  return ops.toggleSaveMessage.out.parse(res);
}

export async function listSavedMessages(sessionToken: string, signal?: AbortSignal) {
  const res = await apiRequest<unknown>(ops.listSavedMessages.path, { sessionToken, signal });
  return ops.listSavedMessages.out.parse(res);
}

export async function searchWorkspaceMessages(sessionToken: string, query: string, roomId?: string, signal?: AbortSignal) {
  const res = await apiRequest<unknown>(ops.searchMessages.path, {
    sessionToken,
    query: { query, roomId },
    signal,
  });
  return ops.searchMessages.out.parse(res);
}

export async function markRoomRead(sessionToken: string, roomId: string, throughSequence: number) {
  const res = await apiRequest<unknown>(roomPath(ops.markRead.path, roomId), {
    method: "POST",
    sessionToken,
    body: { throughSequence },
  });
  return ops.markRead.out.parse(res);
}

export async function startOrJoinHuddle(
  sessionToken: string,
  roomId: string,
  options?: { title?: string; mode?: "audio" | "video" | "3d"; theme?: HuddleTheme; seatIndex?: number },
) {
  const res = await apiRequest<unknown>(roomPath(ops.startOrJoinHuddle.path, roomId), {
    method: "POST",
    sessionToken,
    body: options ?? {},
  });
  return ops.startOrJoinHuddle.out.parse(res);
}

export async function updateHuddleParticipant(
  sessionToken: string,
  roomId: string,
  patch: {
    muted?: boolean;
    cameraOn?: boolean;
    screenSharing?: boolean;
    handRaised?: boolean;
    speaking?: boolean;
    seatIndex?: number;
    mode?: "audio" | "video" | "3d";
    theme?: HuddleTheme;
  },
) {
  const res = await apiRequest<unknown>(roomPath(ops.updateHuddleParticipant.path, roomId), {
    method: "PATCH",
    sessionToken,
    body: patch,
  });
  return ops.updateHuddleParticipant.out.parse(res);
}

export async function leaveHuddle(sessionToken: string, roomId: string) {
  const res = await apiRequest<unknown>(roomPath(ops.leaveHuddle.path, roomId), {
    method: "POST",
    sessionToken,
    body: {},
  });
  return ops.leaveHuddle.out.parse(res);
}

export async function listActiveHuddles(sessionToken: string, signal?: AbortSignal) {
  const res = await apiRequest<unknown>(ops.listActiveHuddles.path, { sessionToken, signal });
  return ops.listActiveHuddles.out.parse(res);
}

export async function readNotificationPreferences(sessionToken: string, signal?: AbortSignal): Promise<NotificationPreferences> {
  const trimmed = sessionToken?.trim() ?? "";
  if (!trimmed || trimmed === "guest-local-offline" || trimmed === "preview-token") {
    return notifOps.getPreferences.out.parse({});
  }
  const res = await apiRequest<unknown>(notifOps.getPreferences.path, { sessionToken, signal });
  return notifOps.getPreferences.out.parse(res);
}

export async function saveNotificationPreferences(sessionToken: string, prefs: NotificationPreferences): Promise<NotificationPreferences> {
  const validated = notifOps.updatePreferences.in.parse(prefs);
  const trimmed = sessionToken?.trim() ?? "";
  if (!trimmed || trimmed === "guest-local-offline" || trimmed === "preview-token") {
    return notifOps.updatePreferences.out.parse(validated);
  }
  const res = await apiRequest<unknown>(notifOps.updatePreferences.path, {
    method: "PUT",
    sessionToken,
    body: validated,
  });
  return notifOps.updatePreferences.out.parse(res);
}
