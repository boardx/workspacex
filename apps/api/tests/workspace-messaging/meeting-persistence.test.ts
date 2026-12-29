import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MeetingDetail } from "@repo/contracts/workspace-messaging";
import { WorkspacePresenceRegistry } from "../../src/application/workspace-messaging/presence-registry";
import { toOrgId } from "../../src/domain/org-id";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgWorkspaceMessaging } from "../../src/infrastructure/workspace-messaging/pg-workspace-messaging";
import { addOrgMember, migrateOnce, seedOrg } from "../support/db";

describe("meeting attendance, consent and transcript persistence", () => {
  const orgId = toOrgId("meeting-" + randomUUID());
  const host = { orgId, userId: "meeting-host" };
  const guest = { orgId, userId: "meeting-guest" };
  const observer = { orgId, userId: "meeting-observer" };
  const outsider = { orgId, userId: "meeting-outsider" };
  const db = new PgDatabase(appConfig());
  const presence = new WorkspacePresenceRegistry();
  const api = new PgWorkspaceMessaging(db, presence);
  const video = { mode: "video" as const, record: true };
  const utterance = { segmentId: "s1", text: "确认周五发布。", startMs: 20, endMs: 200 };
  const room = async () => (await api.createChannel(host, {
    name: randomUUID(), kind: "public_channel", memberUserIds: [guest.userId, observer.userId],
  })).roomId;

  beforeAll(async () => {
    await migrateOnce();
    await seedOrg({ orgId, projectId: orgId + "-project" });
    for (const person of [host, guest, observer, outsider]) await addOrgMember(orgId, person.userId, "consultant", null);
  });

  afterAll(async () => { await db.close(); });

  it("rejects a second device even during transport recovery and preserves the first device's consent", async () => {
    const roomId = await room();
    const { huddleId } = await api.startOrJoinHuddle(host, { ...video, roomId });
    presence.connect(orgId, guest.userId, "guest", "primary");
    const joins = await Promise.allSettled([
      api.startOrJoinHuddle(guest, { ...video, roomId, expectedId: huddleId, record: false }),
      api.startOrJoinHuddle(guest, { ...video, roomId, expectedId: huddleId }),
    ]);
    expect(joins[0]?.status).toBe("fulfilled");
    expect(joins[1]).toMatchObject({ status: "rejected", reason: { reasonCode: "MEETING_ALREADY_JOINED" } });
    presence.disconnect(orgId, guest.userId, "primary");
    await expect(api.startOrJoinHuddle(guest, { ...video, roomId })).rejects.toThrow("MEETING_ALREADY_JOINED");
    presence.connect(orgId, guest.userId, "guest", "reconnected");
    const detail = await api.getMeeting(guest, huddleId);
    expect(detail.session?.participants.filter((p) => p.userId === guest.userId)).toMatchObject([{ record: false }]);
    await expect(api.appendMeetingSegment(guest, { ...utterance, huddleId })).rejects.toThrow("FORBIDDEN");
    await api.endMeeting(host, huddleId);
    presence.disconnect(orgId, guest.userId, "reconnected");
  });

  it("hands control to the first remaining seat without rewriting the creator or restoring control on rejoin", async () => {
    const roomId = await room();
    const { huddleId } = await api.startOrJoinHuddle(host, { ...video, roomId });
    await api.startOrJoinHuddle(guest, { ...video, roomId, expectedId: huddleId, seatIndex: 4 });
    await api.startOrJoinHuddle(observer, { ...video, roomId, expectedId: huddleId, seatIndex: 1 });
    const { huddle } = await api.leaveHuddle(host, roomId, huddleId);
    expect(huddle).toMatchObject({ hostUserId: observer.userId, startedByUserId: host.userId });
    const rejoined = await api.startOrJoinHuddle(host, { ...video, roomId, expectedId: huddleId });
    expect(rejoined.hostUserId).toBe(observer.userId);
    await expect(api.endMeeting(host, huddleId)).rejects.toThrow("FORBIDDEN");
    await expect(api.endMeeting(guest, huddleId)).rejects.toThrow("FORBIDDEN");
    const ended = await api.endMeeting(observer, huddleId);
    expect(ended.startedByUserId).toBe(host.userId);
    expect(ended.endedAt).toBeTruthy();
    expect((await api.endMeeting(observer, huddleId)).endedAt).toBe(ended.endedAt);
  });

  it("serializes concurrent joins and limits history, events and writes to the right audience", async () => {
    const roomId = await room();
    const events: (readonly string[] | undefined)[] = [];
    const stop = presence.onEvent((org, event, targets) => {
      if (org === orgId && event.type === "huddle-updated" && event.roomId === roomId) events.push(targets);
    });
    const [first, joined] = await Promise.all([
      api.startOrJoinHuddle(host, { ...video, roomId, title: "规划会议" }),
      api.startOrJoinHuddle(guest, { mode: "audio", roomId, record: false }),
    ]);
    const { huddleId } = first;
    expect(joined).toMatchObject({ huddleId, meeting: true, title: "规划会议", mode: "video", startedByUserId: host.userId });
    expect(joined.participants).toHaveLength(2);
    expect(joined.participants[1]).toMatchObject({ userId: guest.userId, record: false });
    expect((await api.listActiveHuddles(outsider)).items).toEqual([]);
    await expect(api.startOrJoinHuddle(outsider, { ...video, roomId })).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.startOrJoinHuddle(observer, { mode: "3d", roomId })).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.getMeeting(observer, huddleId)).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.getMeeting({ ...host, orgId: toOrgId("other") }, huddleId)).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.appendMeetingSegment(observer, { ...utterance, huddleId })).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.appendMeetingSegment(guest, { ...utterance, huddleId })).rejects.toThrow("FORBIDDEN");
    await expect(api.endMeeting(guest, huddleId)).rejects.toThrow("FORBIDDEN");
    await expect(api.updateHuddleParticipant(guest, { roomId, record: true })).rejects.toThrow("ROOM_NOT_FOUND");

    await api.updateHuddleParticipant(guest, { roomId, expectedId: huddleId, record: true, cameraOn: true });
    const saved = await api.appendMeetingSegment(host, { ...utterance, huddleId });
    expect(saved).toMatchObject({ ...utterance, userId: host.userId, sequence: 1 });
    expect(await api.appendMeetingSegment(host, { ...utterance, huddleId })).toEqual(saved);
    await expect(api.appendMeetingSegment(host, { ...utterance, huddleId, text: "冲突" })).rejects.toThrow("MESSAGE_ID_CONFLICT");
    const earlier = await api.appendMeetingSegment(guest, { ...utterance, huddleId, startMs: 5, text: "请确认。" });
    expect(earlier).toMatchObject({ userId: guest.userId, sequence: 2 });
    expect((await api.getMeeting(host, huddleId, 1)).segments).toEqual([earlier]);
    expect((await api.getMeeting(host, huddleId)).segments).toEqual([earlier, saved]);

    const ended = MeetingDetail.parse(await api.endMeeting(host, huddleId));
    expect(ended.session).toBeNull();
    expect(ended.endedAt).toBeTruthy();
    expect(presence.getHuddle(orgId, roomId)).toBeNull();
    expect(ended.participants.map((p) => p.userId).sort()).toEqual([guest.userId, host.userId]);
    const final = await api.appendMeetingSegment(guest, { ...utterance, huddleId, segmentId: "final", startMs: 200 });
    expect((await api.endMeeting(host, huddleId)).endedAt).toBe(ended.endedAt);
    expect((await api.listMeetings(observer, roomId)).items).toEqual([]);
    expect((await api.listMeetings(guest, roomId)).items).toHaveLength(1);
    const fresh = new PgWorkspaceMessaging(db, new WorkspacePresenceRegistry());
    expect((await fresh.getMeeting(host, huddleId)).segments).toEqual([earlier, saved, final]);

    await db.withTenant(orgId, async (tx) => {
      await tx.query("UPDATE workspace_meetings SET ended_at = now() - interval '1 minute' WHERE huddle_id = $1", [huddleId]);
    });
    await expect(api.appendMeetingSegment(guest, { ...utterance, huddleId, segmentId: "too-late" })).rejects.toThrow("FORBIDDEN");
    await api.leaveChannel(guest, roomId);
    await expect(api.getMeeting(guest, huddleId)).rejects.toThrow("ROOM_NOT_FOUND");
    expect(events.length).toBeGreaterThanOrEqual(4);
    for (const targets of events) expect([...(targets ?? [])].sort()).toEqual([guest.userId, host.userId, observer.userId]);
    stop();
  });

  it("keeps different meetings in the same room separate, including stale updates, retries and legacy calls", async () => {
    const roomId = await room();
    const { huddleId } = await api.startOrJoinHuddle(host, { ...video, roomId });
    await api.startOrJoinHuddle(guest, { ...video, roomId, expectedId: huddleId });
    await api.updateHuddleParticipant(guest, { roomId, expectedId: huddleId, record: false });
    await expect(api.appendMeetingSegment(guest, { ...utterance, huddleId })).rejects.toThrow("FORBIDDEN");
    await api.leaveHuddle(host, roomId, huddleId);
    await expect(api.appendMeetingSegment(host, { ...utterance, huddleId })).rejects.toThrow("FORBIDDEN");
    await api.leaveHuddle(guest, roomId, huddleId);
    expect((await api.getMeeting(guest, huddleId)).endedAt).toBeTruthy();

    const next = await api.startOrJoinHuddle(host, { ...video, roomId });
    expect(next.huddleId).not.toBe(huddleId);
    await expect(api.leaveHuddle(host, roomId, huddleId)).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.updateHuddleParticipant(host, { roomId, expectedId: huddleId, muted: false })).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.startOrJoinHuddle(guest, { ...video, roomId, expectedId: huddleId })).rejects.toThrow("ROOM_NOT_FOUND");
    await api.endMeeting(host, huddleId);
    expect((await api.getMeeting(host, next.huddleId)).session?.huddleId).toBe(next.huddleId);
    await api.endMeeting(host, next.huddleId);
    const legacy = await api.startOrJoinHuddle(host, { mode: "3d", roomId });
    expect(legacy.meeting).toBeUndefined();
    await expect(api.startOrJoinHuddle(host, { ...video, roomId })).rejects.toThrow("ROOM_NOT_FOUND");
    await api.leaveHuddle(host, roomId);
    expect((await api.listMeetings(host, roomId)).items).toHaveLength(2);
  });

  it("persists simultaneous speakers with contiguous cursors under app_rw and enforces RLS on all meeting tables", async () => {
    const roomId = await room();
    const { huddleId } = await db.withTenant(orgId, async (tx) => {
      await tx.query("SET LOCAL ROLE app_rw");
      return api.startOrJoinHuddle(host, { ...video, roomId });
    });
    await api.startOrJoinHuddle(guest, { ...video, roomId, expectedId: huddleId });
    const pair = await Promise.all([host, guest].map((actor) => db.withTenant(orgId, async (tx) => {
      await tx.query("SET LOCAL ROLE app_rw");
      return api.appendMeetingSegment(actor, { ...utterance, huddleId });
    })));
    expect(pair.map((s) => s.sequence).sort()).toEqual([1, 2]);
    expect((await api.getMeeting(host, huddleId)).segments.map((s) => s.sequence)).toEqual([1, 2]);
    await db.withTenant(toOrgId("other"), async (tx) => {
      await tx.query("SET LOCAL ROLE app_rw");
      const { rows } = await tx.query(
        `SELECT 1 FROM workspace_meetings WHERE huddle_id = $1
         UNION ALL SELECT 1 FROM workspace_meeting_participants WHERE huddle_id = $1
         UNION ALL SELECT 1 FROM workspace_meeting_segments WHERE huddle_id = $1`, [huddleId],
      );
      expect(rows).toEqual([]);
    });
    await api.endMeeting(host, huddleId);
  });

  it("allows WS reconnects and ends the durable meeting despite an unrelated online tab", async () => {
    const roomId = await room();
    const { huddleId, participants } = await api.startOrJoinHuddle(host, { ...video, roomId });
    const attach = (id: string) => presence.meetingAttendance(orgId, host.userId, id, {
      type: "meeting-attendance", roomId, huddleId, joinedAt: participants[0]!.joinedAt, action: "attach",
    });
    presence.connect(orgId, host.userId, "host", "messages");
    presence.connect(orgId, host.userId, "host", "a");
    attach("a");
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      presence.disconnect(orgId, host.userId, "a");
      presence.connect(orgId, host.userId, "host", "b");
      attach("b");
      await vi.advanceTimersByTimeAsync(15_000);
      expect(presence.getHuddle(orgId, roomId)).toBeTruthy();
      presence.disconnect(orgId, host.userId, "b");
      await vi.advanceTimersByTimeAsync(15_000);
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(presence.getHuddle(orgId, roomId)).toBeNull(), { timeout: 5000 });
    expect((await api.getMeeting(host, huddleId)).endedAt).toBeTruthy();
    presence.disconnect(orgId, host.userId, "messages");
  });

  it("ignores a delayed pagehide POST after the same user has rejoined the same meeting", async () => {
    const roomId = await room();
    const { huddleId } = await api.startOrJoinHuddle(host, { ...video, roomId });
    const join = () => api.startOrJoinHuddle(guest, { ...video, roomId, expectedId: huddleId });
    const previous = (await join()).participants.find((p) => p.userId === guest.userId)!;
    await api.leaveHuddle(guest, roomId, huddleId, previous.joinedAt);
    const current = (await join()).participants.find((p) => p.userId === guest.userId)!;
    expect(current.joinedAt).not.toBe(previous.joinedAt);
    await api.leaveHuddle(guest, roomId, huddleId, previous.joinedAt);
    expect((await api.getMeeting(host, huddleId)).session?.participants).toContainEqual(current);
    await api.endMeeting(host, huddleId);
  });

  it("shows interrupted history without fabricating an end time or reopening writes after a restart", async () => {
    const roomId = await room();
    const { huddleId } = await api.startOrJoinHuddle(host, { ...video, roomId });
    const saved = await api.appendMeetingSegment(host, { ...utterance, huddleId });
    const fresh = new PgWorkspaceMessaging(db, new WorkspacePresenceRegistry());
    const interrupted = { huddleId, interrupted: true, endedAt: null };
    expect((await fresh.listMeetings(host, roomId)).items[0]).toMatchObject(interrupted);
    expect(MeetingDetail.parse(await fresh.getMeeting(host, huddleId))).toMatchObject({
      ...interrupted, session: null, segments: [saved],
    });
    expect(await fresh.endMeeting(host, huddleId)).toMatchObject(interrupted);
    await expect(fresh.appendMeetingSegment(host, { ...utterance, huddleId, segmentId: "late" })).rejects.toThrow("FORBIDDEN");
  });
});
