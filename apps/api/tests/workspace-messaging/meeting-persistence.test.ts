import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { meetingDigits, MeetingDetail } from "@repo/contracts/workspace-messaging";
import { WorkspacePresenceRegistry } from "../../src/application/workspace-messaging/presence-registry";
import { toOrgId } from "../../src/domain/org-id";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgWorkspaceMessaging } from "../../src/infrastructure/workspace-messaging/pg-workspace-messaging";
import { addOrgMember, migrateOnce, resetOrgs, seedOrg } from "../support/db";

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

  const reservation = (roomId: string) => ({
    roomId, title: "产品周会", startsAt: new Date(Date.now() + 3_600_000).toISOString(),
    durationMinutes: 30, note: "比较两个方案",
  });

  beforeAll(async () => {
    await migrateOnce();
    await seedOrg({ orgId, projectId: orgId + "-project" });
    for (const person of [host, guest, observer, outsider]) await addOrgMember(orgId, person.userId, "consultant", null);
  });

  afterAll(async () => { await db.close(); });

  it("uses the chosen names for live seats, transcripts and reports without renaming account presence", async () => {
    const { roomId, huddleId, participants } = await api.startInstantMeeting(host, {
      ...video, title: "分享会", meetingDisplayName: "主持小李",
    });
    expect(participants[0]).toMatchObject({ userId: host.userId, displayName: "主持小李" });
    expect(presence.getPresence(orgId, host.userId)?.displayName).toBe(host.userId);
    const invite = { ...video, roomId, expectedId: huddleId };
    await api.startOrJoinHuddle(guest, { ...invite, meetingDisplayName: "小林" });
    expect((await api.getMeeting(host, huddleId)).session?.participants.at(-1)).toMatchObject({
      userId: guest.userId, displayName: "小林",
    });
    await api.leaveHuddle(guest, roomId, huddleId);
    await api.startOrJoinHuddle(guest, { ...invite, meetingDisplayName: "小林（设计）" });
    const segment = await api.appendMeetingSegment(guest, { ...utterance, huddleId });
    expect(segment).toMatchObject({ userId: guest.userId, displayName: "小林（设计）" });
    const report = await api.endMeeting(host, huddleId);
    expect(report.participants).toContainEqual({ userId: guest.userId, displayName: "小林（设计）" });
    expect(report.segments).toEqual([segment]);
    const next = await api.startInstantMeeting(host, { ...video, title: "下一场会议" });
    expect(next.participants[0]?.displayName).toBe(host.userId);
    await api.endMeeting(host, next.huddleId);
  });

  it("keeps personal reports when the user switches or the original organization is deleted", async () => {
    const tenant = toOrgId("instant-" + randomUUID());
    const actor = { orgId: tenant, userId: "instant-host" };
    await seedOrg({ orgId: tenant, projectId: tenant + "-project" });
    await addOrgMember(tenant, actor.userId, "consultant", null);
    const { huddleId } = await api.startInstantMeeting(actor, { ...video, title: "快速会议" });
    const switched = { ...actor, orgId };
    const saved = await api.appendMeetingSegment(switched, { ...utterance, huddleId });
    await api.endMeeting(switched, huddleId);
    await resetOrgs(tenant);
    expect(await api.getMeeting(switched, huddleId)).toMatchObject({ segments: [saved] });
    await expect(api.getMeeting(outsider, huddleId)).rejects.toThrow("ROOM_NOT_FOUND");
  });

  it("keeps guest attendance separate from organization membership and private transcript history", async () => {
    const roomId = await room();
    const { huddleId } = await api.startOrJoinHuddle(host, { ...video, roomId });
    const saved = await api.appendMeetingSegment(host, { ...utterance, huddleId });
    const pass = await api.createMeetingGuest("test-peer", { huddleId });
    const attendee = presence.temporaryGuests.resolve(pass.token, "join", huddleId)!;
    const alias = { roomId: huddleId, expectedId: huddleId };
    const joined = await api.startOrJoinHuddle(attendee, { ...alias, mode: "video", record: false });
    expect(joined.participants.at(-1)).toMatchObject({
      userId: pass.userId, displayName: pass.displayName, record: false,
    });
    expect(await api.getMeeting(attendee, huddleId)).toMatchObject({
      session: { roomId: huddleId, standalone: true }, segments: [],
    });
    expect(await api.isRoomMember(attendee, roomId)).toBe(false);
    await expect(api.listMeetings(attendee)).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.updateHuddleParticipant(attendee, { ...alias, record: true })).rejects.toThrow("FORBIDDEN");
    await api.leaveHuddle(attendee, huddleId, huddleId);
    expect(presence.temporaryGuests.resolve(pass.token, "seat")).toBeUndefined();
    await expect(api.getMeeting(attendee, huddleId)).rejects.toThrow("ROOM_NOT_FOUND");
    const report = await api.endMeeting(host, huddleId);
    expect(report.participants).toContainEqual({ userId: pass.userId, displayName: pass.displayName });
    expect(report.segments).toEqual([saved]);
    await expect(api.getMeeting(attendee, huddleId)).rejects.toThrow("ROOM_NOT_FOUND");
  });

  it("limits number lookup by account across organizations and rejects ambiguous numbers", async () => {
    const live = await api.startInstantMeeting(host, { ...video, title: "独立会议" });
    const code = meetingDigits(live.huddleId);
    const viewer = { orgId: toOrgId("other"), userId: "number-" + randomUUID() };
    const lookup = () => api.resolveInstantMeeting(viewer, code);
    await expect(lookup()).resolves.toMatchObject({ huddleId: live.huddleId, participants: [] });
    const entry = { orgId, session: live };
    vi.spyOn(presence, "listLiveMeetings").mockReturnValueOnce([entry, { ...entry, orgId: "other" }])
      .mockReturnValueOnce([{ orgId, session: { ...live, meeting: undefined } }]);
    await expect(lookup()).rejects.toThrow("MEETING_PLAN_CONFLICT");
    await expect(lookup()).rejects.toThrow("ROOM_NOT_FOUND");
    vi.restoreAllMocks();
    await api.endMeeting(host, live.huddleId);
    for (let i = 3; i < 8; i++) await expect(lookup()).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.resolveInstantMeeting({ ...viewer, orgId }, code)).rejects.toThrow("MEETING_LOOKUP_LIMIT");
    await expect(api.resolveInstantMeeting(host, code)).rejects.toThrow("ROOM_NOT_FOUND");
  });

  it("keeps the original seat controls working between switching org and resolving identity", async () => {
    const roomId = await room();
    const { huddleId, participants } = await api.startOrJoinHuddle(host, { ...video, roomId });
    const switched = { ...host, orgId: toOrgId("switch-" + randomUUID()) };
    const control = { roomId, expectedId: huddleId, muted: true, record: false };
    await expect(api.updateHuddleParticipant({ ...switched, userId: outsider.userId }, control))
      .rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.updateHuddleParticipant(switched, { ...control, roomId: randomUUID() }))
      .rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.startOrJoinHuddle(switched, { ...video, roomId, expectedId: huddleId }))
      .rejects.toThrow("ROOM_NOT_FOUND");
    const result = await api.updateHuddleParticipant(switched, control);
    expect(result).toMatchObject({
      roomId: huddleId, standalone: true, roomName: "会议",
      participants: [{ userId: host.userId, joinedAt: participants[0]!.joinedAt, muted: true, record: false }],
    });
    await expect(api.appendMeetingSegment(switched, { ...utterance, huddleId })).rejects.toThrow("FORBIDDEN");
    await api.leaveHuddle(switched, roomId, huddleId, participants[0]!.joinedAt);
    expect((await api.getMeeting(host, huddleId)).session).toBeNull();
  });

  it("invites a different organization to a linked call without exposing chat or other meetings", async () => {
    const external = { orgId: toOrgId("guest-" + randomUUID()), userId: "external-" + randomUUID() };
    await seedOrg({ orgId: external.orgId, projectId: external.orgId + "-project" });
    await addOrgMember(external.orgId, external.userId, "consultant", null);
    const roomId = await room();
    const { planId } = await api.createMeetingPlan(host, reservation(roomId));
    const { huddleId } = await api.startOrJoinHuddle(host, { ...video, roomId, planId });
    const invite = { roomId: huddleId, expectedId: huddleId };
    const masked = { roomName: "会议", huddleId, planId, roomId: huddleId, standalone: true };
    expect(await api.resolveInstantMeeting(external, meetingDigits(planId))).toMatchObject({ ...masked, participants: [] });
    expect(await api.previewInstantMeeting(external, huddleId)).toMatchObject({ ...masked, participants: [] });
    expect((await api.listActiveHuddles(external)).items).toEqual([]);
    await expect(api.getMeeting(external, huddleId)).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.startOrJoinHuddle(external, { ...video, roomId, expectedId: huddleId })).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.updateHuddleParticipant(external, { ...invite, record: true })).rejects.toThrow("ROOM_NOT_FOUND");
    expect(await api.startOrJoinHuddle(external, { ...video, ...invite })).toMatchObject(masked);
    expect((await api.listActiveHuddles(external)).items).toMatchObject([masked]);
    await expect(api.listMessages(external, { roomId })).rejects.toThrow("ROOM_NOT_FOUND");
    expect((await api.listMeetings(external, roomId)).items).toEqual([]);
    expect((await api.getMeeting(external, huddleId)).session).toMatchObject(masked);
    const switchedHost = { ...host, orgId: external.orgId };
    expect(await api.updateHuddleParticipant(switchedHost, { ...invite, cameraOn: true })).toMatchObject(masked);
    expect((await api.getMeeting(switchedHost, huddleId)).session).toMatchObject(masked);
    await expect(api.startOrJoinHuddle(switchedHost, { ...video, ...invite })).rejects.toThrow("MEETING_ALREADY_JOINED");
    await expect(api.endMeeting(external, huddleId)).rejects.toThrow("FORBIDDEN");
    const saved = await api.appendMeetingSegment(external, { ...utterance, huddleId });
    await api.leaveHuddle(switchedHost, huddleId, huddleId);
    await api.renameMeeting(external, { huddleId, title: "联合讨论" });
    const report = await api.endMeeting(external, huddleId);
    expect(report).toMatchObject({ standalone: true, roomId: huddleId, segments: [saved], session: null });
    expect((await api.getMeeting(host, huddleId)).roomId).toBe(roomId);
    expect((await api.listMeetings(external)).items).toMatchObject([{ huddleId, title: "联合讨论" }]);
    await expect(api.getMeeting(observer, huddleId)).rejects.toThrow("ROOM_NOT_FOUND");
    await db.withTenant(external.orgId, async (tx) => {
      await tx.query("SET LOCAL ROLE app_rw");
      await tx.query("SELECT set_config('app.meeting_user_id', $1, true)", [external.userId]);
      expect((await tx.query("SELECT user_id FROM workspace_meeting_participants WHERE huddle_id = $1", [huddleId])).rows)
        .toEqual([{ user_id: external.userId }]);
      expect((await tx.query("SELECT * FROM workspace_meeting_segments WHERE huddle_id = $1", [huddleId])).rows).toEqual([]);
      expect((await tx.query("SELECT * FROM workspace_rooms WHERE room_id = $1", [roomId])).rows).toEqual([]);
    });
  });

  it("starts without a chat room and restricts standalone invites, live events and history", async () => {
    const broadcasts: (readonly string[] | undefined)[] = [];
    const stop = presence.onEvent((org, event, audience) => {
      if (org === orgId && event.type === "huddle-updated") broadcasts.push(audience);
    });
    const title = "视频会议 2026-12-30 10:01:02";
    const live = await db.withTenant(orgId, async (tx) => {
      await tx.query("SET LOCAL ROLE app_rw");
      return api.startInstantMeeting(host, { ...video, title });
    });
    const { roomId, huddleId } = live;
    const invite = { ...video, roomId, expectedId: huddleId };
    expect(live).toMatchObject({ standalone: true, meeting: true, title, roomId: huddleId });
    expect(broadcasts).toEqual([[host.userId]]);
    expect(presence.snapshot(orgId)).toContainEqual(expect.objectContaining({
      userId: host.userId, presence: "in_huddle", activeRoomId: null,
    }));
    await expect(api.listMessages(host, { roomId })).rejects.toThrow("ROOM_NOT_FOUND");
    expect((await api.listActiveHuddles(host)).items).toContainEqual(live);
    expect((await api.listActiveHuddles(guest)).items).toEqual([]);
    await expect(api.previewInstantMeeting(guest, huddleId)).resolves.toMatchObject({ title, participants: [] });
    const anonymous = { ...guest, userId: "" };
    await expect(api.previewInstantMeeting(anonymous, huddleId)).rejects.toThrow("principal is empty");
    await expect(api.startOrJoinHuddle(anonymous, invite)).rejects.toThrow("principal is empty");
    await expect(api.getMeeting(guest, huddleId)).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.startOrJoinHuddle(guest, { ...video, roomId })).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.startOrJoinHuddle(guest, { ...invite, expectedId: randomUUID() })).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.startOrJoinHuddle(guest, { ...invite, planId: randomUUID() })).rejects.toThrow("ROOM_NOT_FOUND");
    await api.startOrJoinHuddle(guest, { ...invite, record: false });
    await expect(api.appendMeetingSegment(guest, { ...utterance, huddleId })).rejects.toThrow("FORBIDDEN");
    await api.updateHuddleParticipant(guest, { roomId, expectedId: huddleId, record: true, cameraOn: true });
    const saved = await api.appendMeetingSegment(guest, { ...utterance, huddleId });
    const ended = MeetingDetail.parse(await api.endMeeting(host, huddleId));
    expect(ended).toMatchObject({ standalone: true, title, roomId, session: null, segments: [saved] });
    expect((await api.listMeetings(guest, roomId)).items).toMatchObject([{ standalone: true, title }]);
    expect((await api.listMeetings(outsider, roomId)).items).toEqual([]);
    expect(broadcasts).toHaveLength(4);
    for (const targets of broadcasts.slice(1)) expect([...(targets ?? [])].sort()).toEqual([guest.userId, host.userId]);
    await expect(api.previewInstantMeeting(guest, huddleId)).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.startOrJoinHuddle(guest, invite)).rejects.toThrow("ROOM_NOT_FOUND");
    stop();
  });

  it("hides ongoing instant reports after leaving until rejoin, interruption or completion", async () => {
    const { roomId, huddleId } = await api.startInstantMeeting(host, { ...video, title: "快速会议" });
    const invite = { ...video, roomId, expectedId: huddleId };
    await api.startOrJoinHuddle(guest, invite);
    const first = await api.appendMeetingSegment(host, { ...utterance, huddleId });
    await api.leaveHuddle(guest, roomId, huddleId);
    await api.startOrJoinHuddle(observer, invite);
    const second = await api.appendMeetingSegment(observer, { ...utterance, huddleId, startMs: 220, endMs: 320 });
    expect((await api.listMeetings(guest, roomId)).items).toEqual([]);
    for (const cursor of [0, first.sequence]) {
      expect(MeetingDetail.parse(await api.getMeeting(guest, huddleId, cursor))).toMatchObject({
        endedAt: null, session: null, participants: [], segments: [],
      });
    }
    const restart = new PgWorkspaceMessaging(db, new WorkspacePresenceRegistry());
    expect((await restart.listMeetings(guest, roomId)).items).toMatchObject([{ interrupted: true }]);
    expect(await restart.getMeeting(guest, huddleId)).toMatchObject({ interrupted: true, segments: [first, second] });
    await api.startOrJoinHuddle(guest, invite);
    expect((await api.getMeeting(guest, huddleId, first.sequence)).segments).toEqual([second]);
    await api.leaveHuddle(guest, roomId, huddleId);
    await api.endMeeting(host, huddleId);
    expect((await api.listMeetings(guest, roomId)).items).toMatchObject([{ huddleId }]);
    expect((await api.getMeeting(guest, huddleId)).segments).toEqual([first, second]);
  });

  it("authorizes the current host during a call and only the original creator after it ends", async () => {
    const { roomId, huddleId } = await api.startInstantMeeting(host, { mode: "audio", record: false, title: "快速会议" });
    const rename = { huddleId, title: "发布评审" };
    await api.startOrJoinHuddle(guest, { ...video, roomId, expectedId: huddleId });
    await expect(api.renameMeeting(observer, rename)).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.renameMeeting(guest, rename)).rejects.toThrow("FORBIDDEN");
    const departures: (readonly string[] | undefined)[] = [];
    const stop = presence.onEvent((org, event, audience) => {
      if (org === orgId && event.type === "huddle-updated" && !event.huddle) departures.push(audience);
    });
    await api.leaveHuddle(host, roomId, huddleId);
    stop();
    expect(departures).toEqual([[host.userId]]);
    expect((await api.listActiveHuddles(host)).items).toEqual([]);
    expect((await api.listActiveHuddles(guest)).items).toMatchObject([{ huddleId }]);
    await expect(api.renameMeeting(host, rename)).rejects.toThrow("FORBIDDEN");
    await expect(api.renameMeeting(guest, rename)).resolves.toEqual({ title: rename.title });
    expect(presence.getHuddle(orgId, roomId)?.title).toBe(rename.title);
    expect((await api.endMeeting(guest, huddleId)).title).toBe(rename.title);
    await expect(api.renameMeeting(guest, rename)).rejects.toThrow("FORBIDDEN");
    await api.renameMeeting(host, { huddleId, title: "发布验收报告" });
    expect((await api.getMeeting(guest, huddleId)).title).toBe("发布验收报告");
  });

  it("keeps reports personal without letting an invitation join the underlying chat or rename a successor", async () => {
    const roomId = await room();
    const { huddleId } = await api.startOrJoinHuddle(guest, { ...video, roomId });
    expect(await api.previewInstantMeeting(host, huddleId)).toMatchObject({ roomId: huddleId, standalone: true, participants: [] });
    await expect(api.startOrJoinHuddle(outsider, { ...video, roomId, expectedId: huddleId })).rejects.toThrow("ROOM_NOT_FOUND");
    await api.endMeeting(guest, huddleId);
    const next = await api.startOrJoinHuddle(host, { ...video, roomId, title: "新会议" });
    await api.renameMeeting(guest, { huddleId, title: "上次的评审" });
    expect(presence.getHuddle(orgId, roomId)).toEqual(next);
    await api.leaveChannel(guest, roomId);
    expect(await api.getMeeting(guest, huddleId)).toMatchObject({ standalone: true, roomId: huddleId });
    await api.endMeeting(host, next.huddleId);
  });

  it("detaches chat without disconnecting a seat when a member leaves the channel", async () => {
    const roomId = await room();
    const { huddleId } = await api.startOrJoinHuddle(host, { ...video, roomId });
    await api.startOrJoinHuddle(guest, { ...video, roomId, expectedId: huddleId });
    await api.leaveChannel(guest, roomId);
    const projected = { roomId: huddleId, standalone: true, roomName: "会议" };
    expect((await api.getMeeting(guest, huddleId)).session).toMatchObject(projected);
    const update = await api.updateHuddleParticipant(guest, { roomId: huddleId, expectedId: huddleId, muted: false });
    expect(update).toMatchObject(projected);
    expect(update.participants).toHaveLength(2);
    await api.endMeeting(host, huddleId);
  });

  it("uses current room membership for the calendar and reserves mutations for the organizer", async () => {
    const input = reservation(await room());
    const { roomId } = input;
    const plan = await api.createMeetingPlan(host, input);
    const { planId } = plan;
    expect(plan).toMatchObject({ ...input, createdByUserId: host.userId });
    expect((await api.listMeetingPlans(guest)).items).toContainEqual(plan);
    expect((await api.listMeetingPlans(outsider)).items).toEqual([]);
    await expect(api.createMeetingPlan(outsider, input)).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.updateMeetingPlan(guest, { ...input, planId })).rejects.toThrow("FORBIDDEN");
    await expect(api.cancelMeetingPlan(guest, planId)).rejects.toThrow("FORBIDDEN");
    await expect(api.startOrJoinHuddle(guest, { ...video, roomId, planId })).rejects.toThrow("FORBIDDEN");
    await expect(api.updateMeetingPlan(host, { ...input, roomId: await room(), planId })).rejects.toThrow("ROOM_NOT_FOUND");
    await db.withTenant(toOrgId("other"), async (tx) => {
      await tx.query("SET LOCAL ROLE app_rw");
      expect((await tx.query("SELECT 1 FROM workspace_meeting_plans WHERE plan_id = $1", [planId])).rows).toEqual([]);
    });
    const updated = await api.updateMeetingPlan(host, { ...input, title: "设计评审", planId });
    expect(updated).toEqual({ ...plan, title: "设计评审" });
    await api.leaveChannel(guest, roomId);
    expect((await api.listMeetingPlans(guest)).items).not.toContainEqual(updated);
    await expect(api.cancelMeetingPlan(guest, planId)).rejects.toThrow("ROOM_NOT_FOUND");
    await api.cancelMeetingPlan(host, planId);
    expect((await api.listMeetingPlans(host)).items).not.toContainEqual(updated);
    await expect(api.startOrJoinHuddle(host, { ...video, roomId, planId })).rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.updateMeetingPlan(host, { ...input, planId })).rejects.toThrow("ROOM_NOT_FOUND");
    expect(presence.getHuddle(orgId, roomId)).toBeNull();
  });

  it("serializes overlapping reservations across services and allows adjacent slots", async () => {
    const input = reservation(await room());
    const second = new PgWorkspaceMessaging(db, new WorkspacePresenceRegistry());
    await expect(api.createMeetingPlan(host, { ...input, startsAt: new Date(0).toISOString() }))
      .rejects.toThrow("MEETING_PLAN_PAST");
    const pair = await Promise.allSettled([
      api.createMeetingPlan(host, input),
      second.createMeetingPlan(guest, input),
    ]);
    expect(pair.filter((p) => p.status === "fulfilled")).toHaveLength(1);
    expect(pair.find((p) => p.status === "rejected")).toMatchObject({ reason: { reasonCode: "MEETING_PLAN_CONFLICT" } });
    const nextStart = new Date(Date.parse(input.startsAt) + input.durationMinutes * 60_000).toISOString();
    const next = await api.createMeetingPlan(host, { ...input, startsAt: nextStart });
    await expect(api.updateMeetingPlan(host, { ...input, planId: next.planId })).rejects.toThrow("MEETING_PLAN_CONFLICT");
    expect((await second.listMeetingPlans(observer)).items).toContainEqual(next);
    await api.cancelMeetingPlan(host, next.planId);
  });

  it("consumes only the selected plan and prevents a quick start from entering another session", async () => {
    const input = reservation(await room());
    const { roomId } = input;
    const { planId } = await api.createMeetingPlan(host, input);
    const start = { ...video, roomId, planId, createOnly: true };
    const other = await api.startOrJoinHuddle(guest, { ...video, roomId, createOnly: true });
    await expect(api.startOrJoinHuddle(host, start)).rejects.toThrow("MEETING_PLAN_CONFLICT");
    await expect(api.startOrJoinHuddle(host, { ...video, roomId, createOnly: true })).rejects.toThrow("MEETING_PLAN_CONFLICT");
    await expect(api.startOrJoinHuddle(host, { ...video, roomId, planId })).rejects.toThrow("MEETING_PLAN_CONFLICT");
    await api.endMeeting(guest, other.huddleId);
    await expect(api.startOrJoinHuddle(host, { ...start, roomId: await room() })).rejects.toThrow("ROOM_NOT_FOUND");
    const live = await api.startOrJoinHuddle(host, { ...start, title: "别的会议" });
    expect(live).toMatchObject({ planId, title: input.title });
    expect((await api.listMeetingPlans(host)).items.map((p) => p.planId)).not.toContain(planId);
    const joined = await api.startOrJoinHuddle(guest, { ...video, roomId, expectedId: live.huddleId });
    expect(joined.planId).toBe(planId);
    await expect(api.cancelMeetingPlan(host, planId)).rejects.toThrow("ROOM_NOT_FOUND");
    await api.endMeeting(host, live.huddleId);
    expect(MeetingDetail.parse(await api.getMeeting(guest, live.huddleId)).planId).toBe(planId);
    await expect(api.startOrJoinHuddle(host, start)).rejects.toThrow("ROOM_NOT_FOUND");
  });

  it("commits only one of a race to cancel or start the same reservation", async () => {
    const roomId = await room();
    const { planId } = await api.createMeetingPlan(host, reservation(roomId));
    const [started, cancelled] = await Promise.allSettled([
      api.startOrJoinHuddle(host, { ...video, roomId, planId, createOnly: true }),
      api.cancelMeetingPlan(host, planId),
    ]);
    expect([started, cancelled].filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect([started, cancelled].find((r) => r.status === "rejected")).toMatchObject({ reason: { reasonCode: "ROOM_NOT_FOUND" } });
    expect((await api.listMeetingPlans(host)).items.map((p) => p.planId)).not.toContain(planId);
    if (started.status === "fulfilled") {
      expect(presence.getHuddle(orgId, roomId)?.planId).toBe(planId);
      await api.endMeeting(host, started.value.huddleId);
    } else {
      expect(presence.getHuddle(orgId, roomId)).toBeNull();
      expect((await api.listMeetings(host, roomId)).items).toEqual([]);
    }
  });

  it("prevents starting an expired reservation or one whose organizer left the room", async () => {
    const input = reservation(await room());
    const { roomId } = input;
    const first = await api.createMeetingPlan(guest, input);
    await api.leaveChannel(guest, roomId);
    expect((await api.listMeetingPlans(host)).items).not.toContainEqual(first);
    const { planId } = await api.createMeetingPlan(host, input);
    await db.withTenant(orgId, (tx) => tx.query(
      "UPDATE workspace_meeting_plans SET starts_at = now() - interval '1 day' WHERE plan_id = $1", [planId],
    ));
    await expect(api.startOrJoinHuddle(host, { ...video, roomId, planId })).rejects.toThrow("MEETING_PLAN_PAST");
    expect((await api.listMeetingPlans(host)).items.map((p) => p.planId)).not.toContain(planId);
  });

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

  it("allows only the current host to stop media for a specific live seat, even after changing organization", async () => {
    const roomId = await room();
    const { huddleId, participants } = await api.startOrJoinHuddle(host, { ...video, roomId });
    const address = { roomId, expectedId: huddleId };
    const joined = await api.startOrJoinHuddle(guest, { ...video, ...address });
    const { userId, joinedAt } = joined.participants[1]!;
    const hostJoinedAt = participants[0]!.joinedAt;
    const target = { userId, joinedAt, version: 0 };
    const moderate = { hostJoinedAt, device: "mic" as const, targets: [target] };
    const initial = { ...address, muted: false, cameraOn: true, screenSharing: true };
    await api.updateHuddleParticipant(guest, initial);
    await expect(api.updateHuddleParticipant(guest, { ...address, moderate: { ...moderate, hostJoinedAt: joinedAt } }))
      .rejects.toThrow("FORBIDDEN");
    const obsolete = "2020-09-01T00:00:00.000Z";
    await expect(api.updateHuddleParticipant(host, { ...address, moderate: { ...moderate, hostJoinedAt: obsolete } }))
      .rejects.toThrow("FORBIDDEN");
    await expect(api.updateHuddleParticipant(host, { ...address, moderate: { ...moderate, targets: [{ ...target, joinedAt: obsolete }] } }))
      .rejects.toThrow("ROOM_NOT_FOUND");
    await expect(api.updateHuddleParticipant(host, { ...address, moderate, expectedId: randomUUID() }))
      .rejects.toThrow("ROOM_NOT_FOUND");
    const switched = { ...host, orgId: toOrgId("switched-" + randomUUID()) };
    const muted = await api.updateHuddleParticipant(switched, { roomId: huddleId, expectedId: huddleId, moderate });
    expect(muted).toMatchObject({ standalone: true, roomId: huddleId });
    expect(muted.participants[1]).toMatchObject({ muted: true, cameraOn: true, micVersion: 1, record: true });
    const stopped = await api.updateHuddleParticipant(host, { ...address, moderate: { ...moderate, device: "camera" } });
    expect(stopped.participants[1]).toMatchObject({ muted: true, cameraOn: false, cameraVersion: 1, screenSharing: true });
    const late = await api.updateHuddleParticipant(guest, initial);
    expect(late.participants[1]).toMatchObject({ muted: true, cameraOn: false });
    const opened = await api.updateHuddleParticipant(guest, { ...initial, expectedJoinedAt: joinedAt, micVersion: 1, cameraVersion: 1 });
    expect(opened.participants[1]).toMatchObject({ muted: false, cameraOn: true });
    await expect(api.updateHuddleParticipant(host, { ...address, moderate })).rejects.toThrow("ROOM_NOT_FOUND");
    await api.endMeeting(host, huddleId);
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
    expect(await api.getMeeting({ ...host, orgId: toOrgId("other") }, huddleId)).toMatchObject({ standalone: true, roomId: huddleId });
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
    expect(await api.getMeeting(guest, huddleId)).toMatchObject({ standalone: true, roomId: huddleId });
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
    // Membership of an ordinary team room still grants the existing attendee access.
    expect((await api.getMeeting(host, huddleId)).session?.huddleId).toBe(huddleId);
    expect((await api.listMeetings(host, roomId)).items).toMatchObject([{ huddleId }]);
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
