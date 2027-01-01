import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  HuddleSession, MeetingGuest, MeetingPlan, meetingDigits, operations as ops,
} from "@repo/contracts/workspace-messaging";
import type { DatabasePort } from "../../src/application/ports/database.port";
import { PRINCIPAL_RESOLVER_PORT } from "../../src/application/ports/principal-resolver.port";
import { WORKSPACE_MESSAGING } from "../../src/application/workspace-messaging/messaging";
import { WORKSPACE_PRESENCE_REGISTRY, WorkspacePresenceRegistry } from "../../src/application/workspace-messaging/presence-registry";
import { toOrgId } from "../../src/domain/org-id";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { PgWorkspaceMessaging } from "../../src/infrastructure/workspace-messaging/pg-workspace-messaging";
import { WorkspaceMessagingController } from "../../src/interface/controllers/workspace-messaging.controller";
import { PrincipalGuard } from "../../src/interface/guards/principal.guard";
import { addOrgMember, migrateOnce, resetOrgs, seedOrg } from "../support/db";

describe("personal reservations and meeting admission", () => {
  const pool = new PgDatabase(appConfig());
  // Also exercise RLS when the local test database opens all sessions as its owner.
  const db: DatabasePort = {
    withTenant: (id, run) => pool.withTenant(id, async tx => {
      await tx.query("SET LOCAL ROLE app_rw");
      return run(tx);
    }),
    withoutTenant: run => pool.withoutTenant(run),
    close: () => pool.close(),
  };
  const presence = new WorkspacePresenceRegistry();
  const api = new PgWorkspaceMessaging(db, presence);
  const orgId = toOrgId(randomUUID());
  const other = toOrgId(randomUUID());
  const host = { orgId, userId: randomUUID() };
  const switched = { ...host, orgId: other };
  const member = { orgId, userId: randomUUID() };
  const external = { orgId: other, userId: randomUUID() };
  const video = { mode: "video" as const, record: false };
  const quick = { ...video, title: "快速会议" };
  const password = randomUUID().slice(0, 12);
  const planAt = (hours: number) => ({
    startsAt: new Date(Date.now() + hours * 3_600_000).toISOString(),
    durationMinutes: 30, title: "复盘", note: "仅预约人可见的议程",
  });
  const invite = (id: string) => ({ ...video, roomId: id, expectedId: id });
  const channel = async () => (await api.createChannel(host, {
    name: randomUUID(), kind: "private_channel", memberUserIds: [member.userId],
  })).roomId;

  it("keeps the V2 media policy on the live meeting across preview, guest pass and cross-org join", async () => {
    const config = ops.startInstantMeeting.in.parse({ ...quick, avatarV2: true });
    const session = HuddleSession.parse(await api.startInstantMeeting(host, config));
    const id = session.huddleId;
    expect(session.avatarV2).toBe(true);
    expect((await api.resolveInstantMeeting(external, meetingDigits(id))).avatarV2).toBe(true);
    const pass = MeetingGuest.parse(await api.createMeetingGuest("v2-peer", { huddleId: id }));
    expect(pass.meeting.avatarV2).toBe(true);
    await expect(api.startOrJoinHuddle(external, invite(id))).rejects.toThrow("ROOM_NOT_FOUND");
    expect((await api.startOrJoinHuddle(external, { ...invite(id), avatarV2: true })).avatarV2).toBe(true);
    expect(ops.startInstantMeeting.in.safeParse({ ...config, planId: randomUUID() }).success).toBe(false);
  });

  it("requires explicit device voice on rejoin, including guests, and never issues TURN", async () => {
    const voice = { mode: "audio" as const, distributedVoice: true as const, record: false };
    const config = ops.startInstantMeeting.in.parse({ ...quick, ...voice });
    const session = HuddleSession.parse(await api.startInstantMeeting(host, config));
    const huddleId = session.huddleId;
    expect(session.distributedVoice).toBe(true);
    const pass = MeetingGuest.parse(await api.createMeetingGuest("voice-peer", { huddleId }));
    expect(pass.meeting.distributedVoice).toBe(true);
    await expect(api.startOrJoinHuddle(external, invite(huddleId))).rejects.toThrow("ROOM_NOT_FOUND");
    expect((await api.startOrJoinHuddle(external, { ...invite(huddleId), ...voice })).distributedVoice).toBe(true);
    await expect(api.meetingIceServers(host, { huddleId, joinedAt: session.participants[0]!.joinedAt }))
      .rejects.toThrow("ROOM_NOT_FOUND");
    await api.endMeeting(host, huddleId);
  });

  beforeAll(async () => {
    await migrateOnce();
    for (const id of [orgId, other]) await seedOrg({ orgId: id, projectId: randomUUID() });
    for (const actor of [host, switched, member, external]) {
      await addOrgMember(actor.orgId, actor.userId, "consultant", null);
    }
  });
  afterAll(() => db.close());

  it("limits personal calendar visibility and mutations to the same account, including across organizations", async () => {
    const input = planAt(1);
    const plan = MeetingPlan.parse(await api.createMeetingPlan(host, input));
    const { planId } = plan;
    expect(plan).toMatchObject({ ...input, roomId: planId, standalone: true, createdByUserId: host.userId });
    expect((await api.listMeetingPlans(switched)).items).toContainEqual(plan);
    await expect(api.createMeetingPlan(switched, input)).rejects.toThrow("MEETING_PLAN_CONFLICT");
    for (const actor of [member, external]) {
      expect((await api.listMeetingPlans(actor)).items).not.toContainEqual(plan);
      await expect(api.updateMeetingPlan(actor, { ...input, planId })).rejects.toThrow("ROOM_NOT_FOUND");
      await expect(api.cancelMeetingPlan(actor, planId)).rejects.toThrow("ROOM_NOT_FOUND");
      await expect(api.startInstantMeeting(actor, { ...quick, planId })).rejects.toThrow("ROOM_NOT_FOUND");
    }
    const parallel = await api.createMeetingPlan(member, input);
    const updated = await api.updateMeetingPlan(switched, { ...input, planId, title: "新标题" });
    expect((await api.listMeetingPlans(host)).items).toContainEqual({ ...plan, title: "新标题" });
    await api.cancelMeetingPlan(switched, planId);
    expect((await api.listMeetingPlans(host)).items).not.toContainEqual(updated);
    await expect(api.startInstantMeeting(host, { ...quick, planId })).rejects.toThrow("ROOM_NOT_FOUND");
    expect((await api.listMeetingPlans(member)).items).toContainEqual(parallel);
    await api.cancelMeetingPlan(member, parallel.planId);
  });

  it("persists an owner-only password verifier and inherits protection on start after the original organization is deleted", async () => {
    const source = toOrgId(randomUUID());
    await seedOrg({ orgId: source, projectId: randomUUID() });
    await addOrgMember(source, host.userId, "consultant", null);
    const input = planAt(2);
    const created = await api.createMeetingPlan({ ...host, orgId: source }, { ...input, password });
    const { planId } = MeetingPlan.parse(created);
    expect(created.passwordRequired).toBe(true);
    const stored = await db.withTenant(source, async (tx) => {
      const read = async (id: string) => {
        await tx.query("SELECT set_config('app.meeting_plan_user_id', $1, true)", [id]);
        return (await tx.query<{ password_hash: string; room_id: string | null }>(
          "SELECT password_hash, room_id FROM workspace_meeting_plans WHERE plan_id = $1", [planId],
        )).rows;
      };
      expect(await read(member.userId)).toEqual([]);
      return (await read(host.userId))[0]!;
    });
    expect(stored.room_id).toBeNull();
    expect(stored.password_hash).toBeTruthy();
    expect(stored.password_hash).not.toContain(password);
    await resetOrgs(source);
    const restored = new PgWorkspaceMessaging(db, presence);
    const calendar = await restored.listMeetingPlans(switched);
    expect(calendar.items).toContainEqual(created);
    const edited = await restored.updateMeetingPlan(switched, { ...input, planId, title: "新议程" });
    expect(edited.passwordRequired).toBe(true);
    const live = HuddleSession.parse(await restored.startInstantMeeting(switched, { ...quick, planId }));
    expect(live).toMatchObject({
      planId, title: "新议程", standalone: true, passwordRequired: true, hostUserId: host.userId,
    });
    expect(presence.getPresence(source, host.userId)).toBeNull();
    expect((await restored.listMeetingPlans(host)).items.map(p => p.planId)).not.toContain(planId);
    await expect(restored.startInstantMeeting(host, { ...quick, planId })).rejects.toThrow("ROOM_NOT_FOUND");
    const preview = await restored.resolveInstantMeeting(member, meetingDigits(planId));
    expect(preview).toMatchObject({ huddleId: live.huddleId, passwordRequired: true, participants: [] });
    const join = invite(live.huddleId);
    await expect(restored.startOrJoinHuddle(member, join)).rejects.toThrow("MEETING_PASSWORD_REQUIRED");
    const joined = await restored.startOrJoinHuddle(member, { ...join, password });
    expect(joined.participants).toHaveLength(2);
    const report = await restored.endMeeting(switched, live.huddleId);
    const output = JSON.stringify({ created, calendar, edited, live, preview, joined, report });
    expect(output).not.toContain(password);
    expect(output).not.toContain(stored.password_hash);
    expect(JSON.stringify(preview)).not.toContain(input.note);
  });

  it("consumes a personal plan once when two workspaces start it concurrently", async () => {
    const { planId } = await api.createMeetingPlan(host, planAt(4));
    const second = new PgWorkspaceMessaging(db, new WorkspacePresenceRegistry());
    const outcomes = await Promise.allSettled([
      api.startInstantMeeting(host, { ...quick, planId }),
      second.startInstantMeeting(switched, { ...quick, planId }),
    ]);
    expect(outcomes.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.find(r => r.status === "rejected")?.reason).toMatchObject({ reasonCode: "ROOM_NOT_FOUND" });
    const winner = outcomes[0].status === "fulfilled" ? api : second;
    const live = outcomes.find(r => r.status === "fulfilled")!.value;
    expect(live).toMatchObject({ standalone: true, planId, hostUserId: host.userId });
    expect((await winner.listMeetingPlans(host)).items.map(p => p.planId)).not.toContain(planId);
    await winner.endMeeting(host, live.huddleId);
  });

  it("allows changing and clearing personal reservation passwords and preserves password-free admission", async () => {
    const input = planAt(3);
    const { planId } = await api.createMeetingPlan(host, { ...input, password });
    const change = { ...input, planId, password: randomUUID().slice(0, 16) };
    await api.updateMeetingPlan(host, change);
    const locked = await api.startInstantMeeting(host, { ...quick, planId });
    const join = invite(locked.huddleId);
    await expect(api.startOrJoinHuddle(external, { ...join, password })).rejects.toThrow("MEETING_PASSWORD_INVALID");
    expect((await api.startOrJoinHuddle(external, { ...join, password: change.password })).participants).toHaveLength(2);
    await api.endMeeting(host, locked.huddleId);
    const next = await api.createMeetingPlan(host, { ...input, password });
    const cleared = await api.updateMeetingPlan(switched, { ...input, planId: next.planId, password: null });
    expect(cleared.passwordRequired).not.toBe(true);
    const open = await api.startInstantMeeting(host, { ...quick, planId: next.planId });
    expect(open.passwordRequired).not.toBe(true);
    expect((await api.startOrJoinHuddle(external, invite(open.huddleId))).participants).toHaveLength(2);
    await api.endMeeting(host, open.huddleId);
  });

  it("enforces admission for both existing channel joins and projected external invitations", async () => {
    const roomId = await channel();
    const live = await api.startOrJoinHuddle(host, { ...video, roomId, password, createOnly: true });
    expect(live.passwordRequired).toBe(true);
    await expect(api.startOrJoinHuddle(member, { roomId, ...video })).rejects.toThrow("MEETING_PASSWORD_REQUIRED");
    await expect(api.startOrJoinHuddle(member, { ...video, roomId, expectedId: live.huddleId, password: "wrong" }))
      .rejects.toThrow("MEETING_PASSWORD_INVALID");
    const projected = invite(live.huddleId);
    await expect(api.startOrJoinHuddle(external, projected)).rejects.toThrow("MEETING_PASSWORD_REQUIRED");
    expect((await api.startOrJoinHuddle(member, { ...video, roomId, password })).participants).toHaveLength(2);
    const joined = await api.startOrJoinHuddle(external, { ...projected, password });
    expect(joined.participants).toHaveLength(3);
    expect(await api.isRoomMember(external, roomId)).toBe(false);
    await api.endMeeting(host, live.huddleId);
  });

  it("keeps linked bookings bound to their channel and applies their stored password", async () => {
    const roomId = await channel();
    const input = planAt(5);
    const { planId } = await api.createMeetingPlan(host, { ...input, roomId, password });
    const linked = (await api.listMeetingPlans(member)).items.find(p => p.planId === planId);
    expect(linked).toMatchObject({ roomId, passwordRequired: true });
    expect(JSON.stringify(linked)).not.toContain(password);
    await expect(api.startInstantMeeting(host, { ...quick, planId })).rejects.toThrow("ROOM_NOT_FOUND");
    const live = await api.startOrJoinHuddle(host, { ...video, roomId, planId, createOnly: true });
    expect(live).toMatchObject({ roomId, planId, passwordRequired: true });
    await expect(api.startOrJoinHuddle(member, { ...video, roomId })).rejects.toThrow("MEETING_PASSWORD_REQUIRED");
    expect((await api.startOrJoinHuddle(member, { ...video, roomId, password })).participants).toHaveLength(2);
    await api.endMeeting(host, live.huddleId);
  });

  it("checks passwords before assigning a seat, supports guest retries and keeps the limit across fresh previews", async () => {
    const principals = { resolve: async ({ authorization }: Record<string, string>) =>
      authorization === "Bearer host" ? host : authorization === "Bearer member" ? external : null };
    const app = await NestFactory.create({
      module: class AdmissionFixture {},
      controllers: [WorkspaceMessagingController],
      providers: [
        { provide: PRINCIPAL_RESOLVER_PORT, useValue: principals },
        { provide: WORKSPACE_MESSAGING, useValue: api },
        { provide: WORKSPACE_PRESENCE_REGISTRY, useValue: presence },
        { provide: APP_GUARD, useClass: PrincipalGuard },
      ],
    }, { logger: false });
    try {
      await app.listen(0, "127.0.0.1");
      const base = await app.getUrl();
      const request = (op: { path: string; method: string }, token?: string, body?: unknown, id = "") =>
        fetch(base + op.path.replace(":roomId", id).replace(":huddleId", id), {
          method: op.method, body: JSON.stringify(body),
          headers: { "content-type": "application/json", ...(token && { authorization: "Bearer " + token }) },
        });
      for (const invalid of ["123", "x".repeat(33)]) {
        expect((await request(ops.startInstantMeeting, "host", { ...quick, password: invalid })).status).toBe(400);
      }
      const start = await request(ops.startInstantMeeting, "host", { ...quick, password });
      const session = HuddleSession.parse(await start.json());
      const { huddleId } = session;
      expect(session.passwordRequired).toBe(true);
      const preview = async () => MeetingGuest.parse(await (await request(ops.createMeetingGuest, undefined, { huddleId })).json());
      const guest = await preview();
      expect(guest.meeting.passwordRequired).toBe(true);
      const join = (token: string, value?: string) => request(ops.startOrJoinHuddle, token, {
        ...video, expectedId: huddleId, password: value,
      }, huddleId);
      const denied = async (response: Response, reasonCode: string, status = 403) => {
        expect(response.status).toBe(status);
        expect(await response.json()).toEqual({ reasonCode });
      };
      for (const token of ["member", guest.token]) {
        await denied(await join(token), "MEETING_PASSWORD_REQUIRED");
        await denied(await join(token, "wrong"), "MEETING_PASSWORD_INVALID");
      }
      expect((await request(ops.getMeeting, guest.token, undefined, huddleId)).status).toBe(401);
      expect((await request(ops.getMeeting, "member", undefined, huddleId)).status).toBe(404);
      expect(presence.findMeeting(huddleId)?.session.participants).toEqual(session.participants);
      const row = await db.withTenant(orgId, async (tx) => (await tx.query<{ user_id: string; password_hash: string }>(
        `SELECT user_id, password_hash FROM workspace_meetings JOIN workspace_meeting_participants USING (org_id, huddle_id)
          WHERE huddle_id = $1`, [huddleId],
      )).rows);
      expect(row.map(p => p.user_id)).toEqual([host.userId]);
      expect(row[0]!.password_hash).toBeTruthy();
      expect(row[0]!.password_hash).not.toContain(password);
      const joined = HuddleSession.parse(await (await join(guest.token, password)).json());
      expect(joined.participants.map(p => p.userId)).toEqual([host.userId, guest.userId]);
      expect((await join(guest.token, password)).status).toBe(401);

      // A new pass for every failed admission must keep the same IP budget.
      for (let i = 0; i < 4; i++) {
        await denied(await join((await preview()).token, "wrong"), "MEETING_PASSWORD_INVALID");
      }
      await denied(await join((await preview()).token, password), "MEETING_PASSWORD_THROTTLED", 429);
      const admitted = HuddleSession.parse(await (await join("member", password)).json());
      expect(admitted.participants.map(p => p.userId)).toEqual([host.userId, guest.userId, external.userId]);
      const report = await api.endMeeting(host, huddleId);
      const ended = await db.withTenant(orgId, tx => tx.query(
        "SELECT password_hash FROM workspace_meetings WHERE huddle_id = $1", [huddleId],
      ));
      expect(ended.rows).toEqual([{ password_hash: null }]);
      const output = JSON.stringify({ session, guest, joined, admitted, report });
      expect(output).not.toContain(password);
      expect(output).not.toContain(row[0]!.password_hash);
    } finally {
      await app.close();
    }
  });
});
