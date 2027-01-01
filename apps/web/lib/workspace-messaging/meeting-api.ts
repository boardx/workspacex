import { operations as ops, type HuddleParticipant, type HuddleSession, type MeetingDetail, type MeetingModeration, type MeetingPlan, type MeetingPlanInput, type MeetingSegment, type MeetingSegmentInput, type MeetingSummary } from "@repo/contracts/workspace-messaging";
import { apiRequest } from "@/lib/api-client";

export type { HuddleParticipant, HuddleSession, MeetingDetail, MeetingPlan, MeetingPlanInput, MeetingSegment, MeetingSegmentInput, MeetingSummary };
export { MEETING_FINALIZATION_MS, MEETING_PLAN_CONFLICT, MEETING_PLAN_PAST } from "@repo/contracts/workspace-messaging";

export interface JoinMeetingOptions {
  mode: "audio" | "video";
  title?: string;
  meetingDisplayName?: string;
  password?: string;
  record: boolean;
  expectedId?: string;
  planId?: string;
  createOnly?: boolean;
  avatarV2?: true;
  distributedVoice?: true;
}
export type MeetingParticipantPatch = Partial<Pick<HuddleParticipant, "muted" | "cameraOn" | "screenSharing" | "handRaised" | "speaking" | "micVersion" | "cameraVersion">> &
  { expectedJoinedAt?: string; moderate?: MeetingModeration };

function roomPath(path: string, roomId: string) {
  return path.replace(":roomId", encodeURIComponent(roomId));
}

function meetingPath(path: string, huddleId: string) {
  return path.replace(":huddleId", encodeURIComponent(huddleId));
}

export async function getMeetingIceServers(sessionToken: string, huddleId: string, joinedAt: string, signal: AbortSignal) {
  const op = ops.meetingIceServers;
  const res = await apiRequest<unknown>(meetingPath(op.path, huddleId), {
    sessionToken, method: op.method, body: { joinedAt }, signal,
  });
  return op.out.parse(res);
}

export async function joinMeeting(sessionToken: string, roomId: string, options: JoinMeetingOptions): Promise<HuddleSession> {
  // Independent meetings and personal reservations need no channel.
  if (!roomId && !options.expectedId) {
    const op = ops.startInstantMeeting;
    const { mode, title, record, meetingDisplayName, planId, password } = options;
    const body = op.in.parse({
      mode, title, record, meetingDisplayName,
      ...(options.distributedVoice && { distributedVoice: true }),
      ...(options.avatarV2 && { avatarV2: true }),
      ...(planId ? { planId } : password && { password }),
    });
    const res = await apiRequest<unknown>(op.path, { sessionToken, method: op.method, body });
    return op.out.parse(res);
  }
  const op = ops.startOrJoinHuddle;
  const res = await apiRequest<unknown>(roomPath(op.path, roomId), { sessionToken, method: op.method, body: options });
  return op.out.parse(res);
}

export async function resolveInstantMeeting(sessionToken: string, code: string, signal?: AbortSignal): Promise<HuddleSession> {
  const op = ops.resolveInstantMeeting;
  const res = await apiRequest<unknown>(op.path, { sessionToken, signal, method: op.method, body: { code } });
  return op.out.parse(res);
}

export async function previewInstantMeeting(sessionToken: string, huddleId: string, signal?: AbortSignal): Promise<HuddleSession> {
  const op = ops.previewInstantMeeting;
  const res = await apiRequest<unknown>(meetingPath(op.path, huddleId), { sessionToken, signal });
  return op.out.parse(res);
}

export async function renameMeeting(sessionToken: string, huddleId: string, title: string, signal?: AbortSignal): Promise<string> {
  const op = ops.renameMeeting;
  const res = await apiRequest<unknown>(meetingPath(op.path, huddleId), {
    sessionToken, signal, method: op.method, body: { title },
  });
  return op.out.parse(res).title;
}

async function updateSelf(sessionToken: string, roomId: string, huddleId: string, patch: MeetingParticipantPatch | { record: boolean }, signal?: AbortSignal) {
  const op = ops.updateHuddleParticipant;
  const res = await apiRequest<unknown>(roomPath(op.path, roomId), {
    sessionToken, signal, method: op.method, body: { ...patch, expectedId: huddleId },
  });
  return op.out.parse(res);
}

export function updateMeetingParticipant(sessionToken: string, roomId: string, huddleId: string, patch: MeetingParticipantPatch, signal?: AbortSignal) {
  return updateSelf(sessionToken, roomId, huddleId, patch, signal);
}

export function setMeetingRecording(sessionToken: string, roomId: string, huddleId: string, record: boolean, signal?: AbortSignal) {
  return updateSelf(sessionToken, roomId, huddleId, { record }, signal);
}

export async function leaveMeeting(sessionToken: string, roomId: string, huddleId: string, signal?: AbortSignal, expectedJoinedAt?: string): Promise<void> {
  const op = ops.leaveHuddle;
  const res = await apiRequest<unknown>(roomPath(op.path, roomId), {
    sessionToken, signal, keepalive: !signal, method: op.method, body: { expectedId: huddleId, expectedJoinedAt },
  });
  op.out.parse(res);
}

export async function listMeetingPlans(sessionToken: string, signal?: AbortSignal): Promise<MeetingPlan[]> {
  const op = ops.listMeetingPlans;
  const res = await apiRequest<unknown>(op.path, { sessionToken, signal });
  return op.out.parse(res).items;
}

export async function createMeetingPlan(sessionToken: string, input: MeetingPlanInput): Promise<MeetingPlan> {
  const op = ops.createMeetingPlan;
  const res = await apiRequest<unknown>(op.path, { sessionToken, method: op.method, body: input });
  return op.out.parse(res);
}

export async function updateMeetingPlan(sessionToken: string, planId: string, input: MeetingPlanInput): Promise<MeetingPlan> {
  const op = ops.updateMeetingPlan;
  const res = await apiRequest<unknown>(op.path.replace(":planId", encodeURIComponent(planId)), {
    sessionToken, method: op.method, body: input,
  });
  return op.out.parse(res);
}

export async function cancelMeetingPlan(sessionToken: string, planId: string): Promise<void> {
  const op = ops.cancelMeetingPlan;
  const res = await apiRequest<unknown>(op.path.replace(":planId", encodeURIComponent(planId)), {
    sessionToken, method: op.method,
  });
  op.out.parse(res);
}

export async function listMeetings(sessionToken: string, roomId?: string, signal?: AbortSignal): Promise<MeetingSummary[]> {
  const op = ops.listMeetings;
  const res = await apiRequest<unknown>(op.path, { sessionToken, query: { roomId }, signal });
  return op.out.parse(res).items;
}

export async function getMeeting(sessionToken: string, huddleId: string, signal?: AbortSignal, after?: number): Promise<MeetingDetail> {
  const op = ops.getMeeting;
  const res = await apiRequest<unknown>(meetingPath(op.path, huddleId), { sessionToken, signal, query: { after: after?.toString() } });
  return op.out.parse(res);
}

export async function appendMeetingSegment(sessionToken: string, huddleId: string, segment: MeetingSegmentInput, signal?: AbortSignal): Promise<MeetingSegment> {
  const op = ops.appendMeetingSegment;
  const res = await apiRequest<unknown>(meetingPath(op.path, huddleId), { sessionToken, signal, method: op.method, body: segment });
  return op.out.parse(res);
}

export async function endMeeting(sessionToken: string, huddleId: string, signal?: AbortSignal): Promise<MeetingDetail> {
  const op = ops.endMeeting;
  const res = await apiRequest<unknown>(meetingPath(op.path, huddleId), { sessionToken, signal, method: op.method, body: {} });
  return op.out.parse(res);
}
