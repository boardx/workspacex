import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import {
  HuddleSession, MeetingDetail, MeetingGuest, WORKSPACE_MESSAGING_YJS_SYNC as sync,
  isMeetingGuestUser, meetingDigits, operations as ops,
} from "@repo/contracts/workspace-messaging";
import type { DatabasePort } from "../../src/application/ports/database.port";
import { PRINCIPAL_RESOLVER_PORT } from "../../src/application/ports/principal-resolver.port";
import { WORKSPACE_MESSAGING } from "../../src/application/workspace-messaging/messaging";
import { WorkspacePresenceRegistry, WORKSPACE_PRESENCE_REGISTRY } from "../../src/application/workspace-messaging/presence-registry";
import { PgWorkspaceMessaging } from "../../src/infrastructure/workspace-messaging/pg-workspace-messaging";
import { WorkspaceMessagingController } from "../../src/interface/controllers/workspace-messaging.controller";
import { PrincipalGuard } from "../../src/interface/guards/principal.guard";
import { attachWorkspaceMessagingGateway } from "../../src/interface/ws/workspace-messaging.gateway";
import { toOrgId } from "../../src/domain/org-id";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  while (cleanups.length) await cleanups.pop()?.();
});

// Real Nest guard/controller + WS gateway with an isolated live registry.
// The persistence suite separately exercises the same seat against Postgres.
async function fixture() {
  const presence = new WorkspacePresenceRegistry();
  const orgId = toOrgId("source-org");
  const roomId = randomUUID();
  const owner = { userId: "host", displayName: "主持人", avatarUrl: null };
  const live = presence.startOrJoinHuddle(orgId, roomId, "private-channel", owner, {
    title: "周会", mode: "video", record: true,
  });
  const id = live.huddleId;
  const db: DatabasePort = {
    withTenant: async (tenant, run) => {
      expect(tenant).toBe(orgId);
      return run({ query: async () => ({ rows: [] }) });
    },
    withoutTenant: async () => { throw new Error("unexpected global read"); },
    close: async () => {},
  };
  const messaging = new PgWorkspaceMessaging(db, presence);
  const principals = { resolve: vi.fn(async (headers: Record<string, unknown>) =>
    headers.authorization === "Bearer signed-in" ? { userId: owner.userId, orgId } : null) };
  const app = await NestFactory.create({
    module: class MeetingFixture {},
    controllers: [WorkspaceMessagingController],
    providers: [
      { provide: PRINCIPAL_RESOLVER_PORT, useValue: principals },
      { provide: WORKSPACE_MESSAGING, useValue: messaging },
      { provide: WORKSPACE_PRESENCE_REGISTRY, useValue: presence },
      { provide: APP_GUARD, useClass: PrincipalGuard },
    ],
  }, { logger: false });
  const wss = attachWorkspaceMessagingGateway(app.getHttpServer(), { db, presence, principals });
  await app.listen(0, "127.0.0.1");
  cleanups.push(async () => {
    presence.endHuddle(orgId, roomId);
    for (const client of wss.clients) client.terminate();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await app.close();
  });
  const base = await app.getUrl();
  function request(op: { path: string; method: string }, token?: string, body?: unknown, target = id) {
    return fetch(base + op.path.replace(":roomId", target).replace(":huddleId", target), {
      method: op.method, body: JSON.stringify(body),
      headers: { "content-type": "application/json", ...(token && { authorization: "Bearer " + token }) },
    });
  }
  async function preview(query: object = { huddleId: id }) {
    const response = await request(ops.createMeetingGuest, undefined, query);
    expect(response.headers.get("cache-control")).toBe("no-store");
    return MeetingGuest.parse(await response.json());
  }
  function join(token: string, target = id) {
    return request(ops.startOrJoinHuddle, token, { expectedId: target, mode: "video", record: false }, target);
  }
  async function socket(token: string) {
    const ws = new WebSocket(base.replace("http:", "ws:") + sync.path, [sync.protocol, sync.bearerSubprotocolPrefix + token]);
    const events: Record<string, unknown>[] = [];
    ws.on("message", raw => events.push(JSON.parse(raw.toString())));
    await once(ws, "open");
    return {
      events, ws,
      send: (value: unknown) => ws.send(JSON.stringify(value)),
      flush: async () => {
        const flushed = once(ws, "pong");
        ws.ping();
        await flushed;
      },
    };
  }
  return { presence, id, orgId, roomId, principals, preview, join, request, socket };
}

describe("meeting-only guest credentials", () => {
  it.each(["audio", "video"])("carries the device %s policy through HTTP creation, preview and guest admission", async mode => {
    const { request, preview } = await fixture();
    const policy = { mode, record: false, distributedVoice: true };
    const res = await request(ops.startInstantMeeting, "signed-in", { ...policy, title: "仅语音" });
    const session = HuddleSession.parse(await res.json());
    expect(session.distributedVoice).toBe(true);
    const id = session.huddleId;
    const pass = await preview({ huddleId: id });
    expect(pass.meeting.distributedVoice).toBe(true);
    const joined = await request(ops.startOrJoinHuddle, pass.token, { ...policy, expectedId: id }, id);
    const guestSession = HuddleSession.parse(await joined.json());
    expect(guestSession.distributedVoice).toBe(true);
    const other = await preview({ huddleId: id });
    const noConsent = await request(ops.startOrJoinHuddle, other.token, { expectedId: id, mode, record: false }, id);
    const wrongMode = await request(ops.startOrJoinHuddle, other.token,
      { ...policy, expectedId: id, mode: mode === "audio" ? "video" : "audio" }, id);
    expect(wrongMode.ok).toBe(false);
    expect(noConsent.ok).toBe(false);
    const denied = await request(ops.meetingIceServers, pass.token,
      { joinedAt: guestSession.participants.find(p => p.userId === pass.userId)!.joinedAt }, id);
    expect(denied.ok).toBe(false);
  });

  it("returns private ICE settings only to the current seat, including guests after admission", async () => {
    const { id, preview, join, request, presence, orgId, roomId, principals } = await fixture();
    const { token, userId } = await preview();
    const op = ops.meetingIceServers;
    const host = { joinedAt: presence.findMeeting(id)!.session.participants[0]!.joinedAt };
    vi.stubEnv("MEETING_TURN_SECRET", undefined);
    vi.stubEnv("MEETING_TURN_URLS", undefined);
    expect((await request(op, undefined, host)).status).toBe(401);
    expect((await request(op, token, host)).status).toBe(401);
    expect((await request(op, "signed-in", {})).status).toBe(400);
    expect((await request(op, "signed-in", host, randomUUID())).status).toBe(404);
    principals.resolve.mockResolvedValueOnce({ orgId, userId: "not-in-this-call" });
    expect((await request(op, "signed-in", host)).status).toBe(404);
    expect(await (await request(op, "signed-in", host)).json()).toEqual({ iceServers: [], ttlSeconds: 0 });

    const secret = randomUUID();
    vi.stubEnv("MEETING_TURN_SECRET", secret);
    vi.stubEnv("MEETING_TURN_URLS", "turn:relay.test:3478, turns:relay.test:443?transport=tcp");
    const events: unknown[] = [];
    const off = presence.onEvent((_org, event) => events.push(event));
    const live = HuddleSession.parse(await (await join(token)).json());
    const seat = { joinedAt: live.participants.find(p => p.userId === userId)!.joinedAt };
    expect((await request(op, token, seat, randomUUID())).status).toBe(401);
    expect((await request(op, token, { ...seat, joinedAt: new Date(0).toISOString() })).status).toBe(404);
    const response = await request(op, token, seat);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const guestIce = op.out.parse(await response.json());
    principals.resolve.mockResolvedValueOnce({ orgId: toOrgId("another-org"), userId: "host" });
    const hostIce = op.out.parse(await (await request(op, "signed-in", host)).json());
    expect(guestIce.iceServers[0]!.urls).toEqual(["turn:relay.test:3478", "turns:relay.test:443?transport=tcp"]);
    expect(guestIce.iceServers[0]!.username).not.toEqual(hostIce.iceServers[0]!.username);
    expect(JSON.stringify(guestIce)).not.toContain(secret);
    expect(JSON.stringify({ events, live, detail: await (await request(ops.getMeeting, token)).json() })).not.toContain("credential");
    off();
    expect((await request(ops.leaveHuddle, token, { expectedId: id, expectedJoinedAt: seat.joinedAt })).ok).toBe(true);
    expect((await request(op, token, seat)).status).toBe(401);
    presence.endHuddle(orgId, roomId);
    expect((await request(op, "signed-in", host)).status).toBe(404);
  });

  it("publishes a custom guest name without changing the guest's seat or privileges", async () => {
    const { id, preview, request, presence, orgId, roomId } = await fixture();
    const { token, userId } = await preview();
    const response = await request(ops.startOrJoinHuddle, token, {
      expectedId: id, mode: "video", record: false, meetingDisplayName: "  林澈  ",
    });
    const live = HuddleSession.parse(await response.json());
    const seat = { userId, displayName: "林澈", record: false };
    expect(live.hostUserId).toBe("host");
    expect(live.participants.at(-1)).toMatchObject(seat);
    expect(presence.getHuddle(orgId, roomId)?.participants.at(-1)).toMatchObject(seat);
    expect((await request(ops.endMeeting, token)).status).toBe(401);
  });

  it("limits anonymous lookup by source, including misses, and refuses ambiguous or forged identity data", async () => {
    const { id, roomId, preview, request } = await fixture();
    const pass = await preview({ code: meetingDigits(id) });
    expect(pass.meeting).toMatchObject({ roomId: id, huddleId: id, standalone: true, title: "周会" });
    for (const key of ["roomName", "participants", "startedByUserId", "hostUserId"]) {
      expect(pass.meeting).not.toHaveProperty(key);
    }
    expect(JSON.stringify(pass)).not.toContain(roomId);
    expect(JSON.stringify(pass)).not.toContain("private-channel");
    expect(isMeetingGuestUser(pass.userId)).toBe(true);
    for (const extra of [{ code: "123456789" }, { orgId: "source-org" }, { userId: "host" }, { record: true }]) {
      expect((await request(ops.createMeetingGuest, undefined, { huddleId: id, ...extra })).status).toBe(400);
    }
    const miss = meetingDigits(id) === "123456789" ? "234567891" : "123456789";
    for (let n = 1; n < 8; n++) {
      expect((await request(ops.createMeetingGuest, undefined, { code: miss })).status).toBe(404);
    }
    expect((await request(ops.createMeetingGuest, undefined, { code: meetingDigits(id) })).status).toBe(429);
    expect((await preview()).userId).not.toBe(pass.userId);
  });

  it("requires a single-use pass and limits requests to the active seat without report, chat, or moderation access", async () => {
    const { id, roomId, preview, request, join, principals } = await fixture();
    const { token, userId, displayName } = await preview();
    expect((await request(ops.getMeeting, token)).status).toBe(401);
    expect((await join(token, roomId)).status).toBe(401);
    const attempts = await Promise.all([join(token), join(token)]);
    expect(attempts.map((r) => r.status).sort()).toEqual([201, 401]);
    const live = HuddleSession.parse(await attempts.find((r) => r.ok)!.json());
    const seat = live.participants.find((p) => p.userId === userId)!;
    expect(seat).toMatchObject({ displayName, record: false });
    const detail = MeetingDetail.parse(await (await request(ops.getMeeting, token)).json());
    expect(detail).toMatchObject({ roomId: id, standalone: true, segments: [], session: live });
    expect((await request(ops.getMeeting, token, undefined, randomUUID())).status).toBe(401);
    for (const op of [ops.listMessages, ops.listMeetings, ops.listActiveHuddles, ops.listChannels, ops.endMeeting,
      ops.appendMeetingSegment, ops.renameMeeting, ops.startInstantMeeting, ops.previewInstantMeeting]) {
      expect((await request(op, token)).status, op.path).toBe(401);
    }
    for (const patch of [{ record: true }, { moderate: {
      hostJoinedAt: seat.joinedAt, device: "mic", targets: [{ userId: "host", joinedAt: seat.joinedAt, version: 0 }],
    } }]) {
      expect((await request(ops.updateHuddleParticipant, token, { expectedId: id, ...patch })).status).toBe(403);
    }
    const self = await request(ops.updateHuddleParticipant, token, {
      expectedJoinedAt: seat.joinedAt, expectedId: id, cameraOn: true, muted: false, micVersion: 0, cameraVersion: 0,
    });
    expect(HuddleSession.parse(await self.json()).participants.find(p => p.userId === userId))
      .toMatchObject({ muted: false, cameraOn: true });
    expect((await request(ops.leaveHuddle, token, { expectedId: id, expectedJoinedAt: seat.joinedAt })).ok).toBe(true);
    expect((await request(ops.getMeeting, token)).status).toBe(401);
    expect((await join(token)).status).toBe(401);
    expect(principals.resolve).not.toHaveBeenCalled();
  });

  it("rejects stale or expired previews and refuses recording at admission", async () => {
    const { id, orgId, roomId, preview, request, join, presence } = await fixture();
    const invalid = await preview();
    const body = { expectedId: id, record: true, mode: "audio" };
    expect((await request(ops.startOrJoinHuddle, invalid.token, body)).status).toBe(403);
    expect((await request(ops.getMeeting, invalid.token)).status).toBe(401);
    const expired = await preview();
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11 * 60_000);
    expect((await join(expired.token)).status).toBe(401);
    now.mockRestore();
    const stale = await preview();
    presence.endHuddle(orgId, roomId);
    expect((await join(stale.token)).ok).toBe(false);
    expect((await request(ops.createMeetingGuest, undefined, { huddleId: id })).status).toBe(404);
  });

  it("limits WebSocket traffic to bound peer media and the invited meeting view", async () => {
    const { id, roomId, orgId, presence, preview, join, socket } = await fixture();
    const { token, userId } = await preview();
    await expect(socket(token)).rejects.toThrow("401");
    const live = HuddleSession.parse(await (await join(token)).json());
    const peer = await socket(token);
    const host = await socket("signed-in");
    const attach = (uid: string, room: string) => ({
      type: "meeting-attendance", huddleId: id, roomId: room, action: "attach",
      joinedAt: live.participants.find(p => p.userId === uid)!.joinedAt,
    });
    host.send(attach("host", roomId));
    await host.flush();
    peer.send(attach(userId, id));
    peer.send({ type: "subscribe", roomIds: [roomId, id] });
    peer.send({ type: "presence-update", presence: "online" });
    peer.send({ type: "typing", roomId, isTyping: true });
    peer.send({ type: "yjs-update", scope: "org:presence", updateBase64: "AAA=" });
    const signal = { type: "huddle-signal", signalType: "media", roomId: id, targetUserId: "host" };
    peer.send({ ...signal, payload: { meetingId: id, action: "caption", text: "not allowed" } });
    peer.send({ ...signal, payload: { meetingId: id, action: "ready" } });
    peer.send({ ...signal, payload: { meetingId: randomUUID(), action: "offer" } });
    await peer.flush();
    await host.flush();
    expect(peer.events).toEqual([]);
    expect(host.events.filter(e => e.type === "huddle-signal")).toMatchObject([
      { fromUserId: userId, roomId, payload: { action: "ready" } },
    ]);
    const caller = presence.temporaryGuests.resolve(token, "seat")!;
    expect(presence.snapshot(caller.orgId)).toEqual([]);
    presence.emit(caller.orgId, { type: "presence-snapshot", users: [] });
    presence.updateHuddleParticipant(orgId, roomId, "host", { handRaised: true }, ["host"]);
    host.send({ ...signal, roomId, targetUserId: userId, payload: { meetingId: id, action: "offer" } });
    await host.flush();
    await peer.flush();
    expect(peer.events).toMatchObject([
      { type: "huddle-updated", roomId: id, huddle: { roomId: id, standalone: true } },
      { type: "huddle-signal", roomId: id, fromUserId: "host", payload: { action: "offer" } },
    ]);
    expect(JSON.stringify(peer.events)).not.toContain(roomId);
    const closed = once(peer.ws, "close");
    presence.endHuddle(orgId, roomId);
    await closed;
    expect(peer.events.at(-1)).toMatchObject({ type: "huddle-updated", roomId: id, huddle: null });
    await expect(socket(token)).rejects.toThrow("401");
  });
});
