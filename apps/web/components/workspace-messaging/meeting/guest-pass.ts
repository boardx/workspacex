import { operations, meetingDigits, type MeetingGuest } from "@repo/contracts/workspace-messaging";
import { apiRequest } from "@/lib/api-client";
import { joinMeeting } from "@/lib/workspace-messaging/meeting-api";
import { resolveInvitation } from "./center/invitation";
import { isMeetingPreview } from "./meeting-link";

const guest = operations.createMeetingGuest;
export type GuestPass = MeetingGuest;

export async function requestGuestPass(raw: string, signal: AbortSignal) {
  const input = resolveInvitation(raw, [], window.location.origin);
  if ("error" in input) return { error: input.error };
  if ("entry" in input) return { error: "请使用会议号或邀请链接。" };
  return previewGuest(input, signal);
}

export async function previewGuest(input: { previewId: string; digits?: string } | { digits: string }, signal?: AbortSignal) {
  const body = "previewId" in input ? { huddleId: input.previewId } : { code: input.digits };
  // Always omit workspace credentials, even if another tab logs in.
  const pass = guest.out.parse(await apiRequest<unknown>(guest.path, {
    sessionToken: null, method: guest.method, signal, body,
  }));
  const { meeting } = pass;
  if (!isMeetingPreview(meeting) || ("previewId" in input && input.previewId !== meeting.huddleId) ||
      (input.digits && meetingDigits(meeting.planId ?? meeting.huddleId) !== input.digits)) {
    return { error: "邀请与会议不匹配，请向发起人确认。" };
  }
  return { pass };
}

// Both the public lobby and the second-device fallback enter by live ID.
// Never carry over a conversation, membership or recording consent.
export async function joinGuestMeeting(pass: GuestPass, options: { meetingDisplayName?: string; password?: string; distributedVoice?: true }) {
  const { huddleId, mode } = pass.meeting;
  return joinMeeting(pass.token, huddleId, {
    expectedId: huddleId, mode: mode === "audio" ? "audio" : "video", record: false,
    ...(options.distributedVoice && { distributedVoice: true }),
    ...(pass.meeting.avatarV2 && { avatarV2: true }),
    meetingDisplayName: options.meetingDisplayName,
    ...(options.password && { password: options.password }),
  });
}
