import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import * as Y from "yjs";
import { WORKSPACE_MESSAGING_YJS_SYNC, type HuddleSession } from "@repo/contracts/workspace-messaging";
import { WorkspacePresenceRegistry } from "../../src/application/workspace-messaging/presence-registry";
import {
  attachWorkspaceMessagingGateway,
  extractRoomIdFromDocKey,
  sanitizeHuddlePayload,
} from "../../src/interface/ws/workspace-messaging.gateway";
import { toOrgId } from "../../src/domain/org-id";
import type { Principal } from "../../src/domain/principal";

function connectPeer(port: number, token: string): Promise<{ ws: WebSocket; received: Record<string, unknown>[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${WORKSPACE_MESSAGING_YJS_SYNC.path}`, [
      WORKSPACE_MESSAGING_YJS_SYNC.protocol,
      `${WORKSPACE_MESSAGING_YJS_SYNC.bearerSubprotocolPrefix}${token}`,
    ]);
    const received: Record<string, unknown>[] = [];
    ws.on("message", (data) => {
      try {
        received.push(JSON.parse(data.toString()));
      } catch {
        // ignore
      }
    });
    ws.once("open", () => resolve({ ws, received }));
    ws.once("error", reject);
  });
}

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function flush({ ws }: { ws: WebSocket }) {
  const done = once(ws, "pong");
  ws.ping();
  await done;
}

async function attach(peer: { ws: WebSocket }, session: HuddleSession, userId: string, roomId = session.roomId) {
  const joinedAt = session.participants.find((p) => p.userId === userId)!.joinedAt;
  peer.ws.send(JSON.stringify({ type: "meeting-attendance", roomId, huddleId: session.huddleId, joinedAt, action: "attach" }));
  await flush(peer);
}

describe("3D Multiplayer /messaging/yjs WebSocket Gateway (R05-R08)", () => {
  const cleanups: (() => Promise<void>)[] = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()?.();
    }
  });

  async function startTestGateway() {
    const server = http.createServer();
    const presence = new WorkspacePresenceRegistry();
    const principalsMap = new Map<string, Principal>();
    const wss = attachWorkspaceMessagingGateway(server, {
      principals: {
        resolve: async (headers) => {
          const rawAuth = headers.authorization;
          const auth = Array.isArray(rawAuth) ? rawAuth[0] ?? "" : rawAuth ?? "";
          const tok = auth.startsWith("Bearer ") ? auth.slice(7) : "";
          return principalsMap.get(tok) ?? null;
        },
      },
      db: {
        withTenant: async (_orgId: unknown, fn: (session: { query: () => Promise<{ rows: unknown[] }> }) => Promise<unknown>) =>
          fn({
            query: async () => ({ rows: [] }),
          }),
      } as never,
      presence,
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const port = (server.address() as AddressInfo).port;

    cleanups.push(async () => {
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((r) => wss.close(() => r()));
      await new Promise<void>((r) => server.close(() => r()));
    });

    return { port, principalsMap, presence };
  }

  it("extracts roomId from room/huddle doc keys and ignores org-wide scopes", () => {
    expect(extractRoomIdFromDocKey("room:r-123")).toBe("r-123");
    expect(extractRoomIdFromDocKey("room:r-123:whiteboard")).toBe("r-123");
    expect(extractRoomIdFromDocKey("huddle:h-456")).toBe("h-456");
    expect(extractRoomIdFromDocKey("org:presence")).toBeNull();
  });

  it("only routes device voice between attached seats in the server-selected generation", async () => {
    const { port, presence, principalsMap } = await startTestGateway();
    const orgId = toOrgId("owner");
    for (const userId of ["alice", "bob", "eve"]) principalsMap.set(userId, { orgId, userId });
    const a = await connectPeer(port, "alice"), b = await connectPeer(port, "bob"), eve = await connectPeer(port, "eve");
    const id = "11111111-1111-4111-8111-111111111111";
    function enter(userId: string) {
      const person = { userId, displayName: userId, avatarUrl: null };
      const session = presence.prepareHuddleJoin(orgId, id, "voice", person, { mode: "audio", record: false });
      Object.assign(session, { standalone: true, huddleId: id, distributedVoice: true });
      presence.publishHuddleJoin(orgId, session, person, ["alice", "bob"]);
      return session;
    }
    enter("alice");
    const session = enter("bob");
    const command = async (p: typeof a, user: string, packet: Record<string, unknown>) => {
      p.ws.send(JSON.stringify({ type: "huddle-signal", roomId: id, signalType: "media", payload: {
        action: "voice-v1", meetingId: id, joinedAt: session.participants.find(x => x.userId === user)!.joinedAt, packet,
      } }));
      await flush(p);
    };
    const packets = (p: typeof a) => p.received.flatMap(f => {
      const payload = f.payload as { packet?: Record<string, unknown> } | undefined;
      return payload?.packet ? [payload.packet] : [];
    });
    const join = { type: "join", consent: true };
    await command(eve, "alice", join);
    await command(a, "alice", join);
    expect(packets(eve)).toHaveLength(0);
    expect(packets(a)).toHaveLength(0);
    await attach(a, session, "alice");
    await attach(b, session, "bob");
    await command(a, "alice", join);
    await command(b, "bob", join);
    await flush(a);
    const plan = packets(b).at(-1)!;
    expect(plan).toMatchObject({ mode: "mesh", id: 2, local: [1] });
    const signal = { type: "signal", to: 2, revision: plan.revision, ice: { candidate: "probe" } };
    const before = packets(b).length;
    await command(a, "alice", { ...signal, revision: -1 });
    await command(eve, "alice", signal);
    await command(a, "alice", { ...signal, type: "plan" });
    await flush(b);
    expect(packets(b)).toHaveLength(before);
    await command(a, "alice", { ...signal, from: 999 });
    await flush(b);
    expect(packets(b).at(-1)).toMatchObject({ type: "signal", from: 1, ice: signal.ice });
    await command(a, "alice", { type: "leave" });
    await flush(b);
    expect(packets(b).at(-1)).toMatchObject({ mode: "mesh", local: [] });
    a.ws.close(); b.ws.close(); eve.ws.close();
  });

  it.each([false, true])("routes only an invited user's meeting view and media across organizations (standalone=%s)", async (standalone) => {
    const { port, presence, principalsMap } = await startTestGateway();
    const source = toOrgId("host-org");
    const remote = toOrgId("guest-org");
    principalsMap.set("host", { orgId: source, userId: "host" });
    principalsMap.set("guest", { orgId: remote, userId: "guest" });
    principalsMap.set("observer", { orgId: remote, userId: "observer" });
    const host = await connectPeer(port, "host");
    const guest = await connectPeer(port, "guest");
    const observer = await connectPeer(port, "observer");
    const roomId = "33333333-3333-4333-8333-333333333333";
    const person = (userId: string) => ({ userId, displayName: userId, avatarUrl: null });
    const mode = { mode: "video" as const, record: true };
    const name = standalone ? "快速会议" : "private-channel";
    const call = presence.prepareHuddleJoin(source, roomId, name, person("host"), mode);
    if (standalone) {
      call.standalone = true;
      call.huddleId = roomId;
    } else {
      call.planId = "77777777-7777-4777-8777-777777777777";
    }
    const { huddleId } = call;
    presence.publishHuddleJoin(source, call, person("host"), ["host"]);
    observer.ws.send(JSON.stringify({ type: "subscribe", roomIds: [roomId, huddleId] }));
    await flush(observer);
    const joined = presence.prepareHuddleJoin(source, roomId, name, person("guest"), mode);
    presence.publishHuddleJoin(source, joined, person("guest"), ["host"], true);
    const updates = (peer: typeof host) => peer.received.filter((f) => f.type === "huddle-updated");
    await Promise.all([attach(host, joined, "host"), attach(guest, joined, "guest", huddleId)]);
    expect(updates(guest)).toHaveLength(1);
    expect(updates(guest)[0]).toMatchObject({
      roomId: huddleId,
      huddle: { roomId: huddleId, huddleId, standalone: true, roomName: standalone ? name : "会议" },
    });
    if (!standalone) {
      expect(updates(guest)[0]).toMatchObject({ huddle: { planId: call.planId } });
      expect(JSON.stringify(guest.received)).not.toContain(roomId);
      expect(JSON.stringify(guest.received)).not.toContain(name);
    }
    expect(presence.snapshot(source).some((p) => p.userId === "guest")).toBe(false);
    expect(presence.snapshot(remote).some((p) => p.userId === "host")).toBe(false);
    expect(presence.listActiveHuddles(remote)).toEqual([]);

    const fromHost = {
      type: "huddle-signal", signalType: "media", roomId, targetUserId: "guest",
      payload: { meetingId: huddleId, action: "offer" },
    };
    const fromGuest = {
      ...fromHost, targetUserId: "host", roomId: huddleId,
      payload: { meetingId: huddleId, action: "caption", text: "确认" },
    };
    host.ws.send(JSON.stringify(fromHost));
    host.ws.send(JSON.stringify({ ...fromHost, targetUserId: "observer" }));
    host.ws.send(JSON.stringify({ ...fromHost, signalType: "reaction" }));
    guest.ws.send(JSON.stringify(fromGuest));
    if (!standalone) guest.ws.send(JSON.stringify({ ...fromGuest, roomId }));
    observer.ws.send(JSON.stringify(fromGuest));
    await Promise.all([flush(host), flush(guest), flush(observer)]);
    presence.updateHuddleParticipant(source, roomId, "guest", { record: false }, ["host"]);
    guest.ws.send(JSON.stringify(fromGuest));
    await flush(guest);
    presence.leaveHuddle(source, roomId, "guest", ["host"]);
    presence.publishMeetingTitle(source, presence.getHuddle(source, roomId)!, "new title", ["host"]);
    host.ws.send(JSON.stringify(fromHost));
    guest.ws.send(JSON.stringify({ ...fromGuest, payload: fromHost.payload }));
    await Promise.all([flush(host), flush(guest)]);
    await Promise.all([flush(host), flush(guest), flush(observer)]);
    const signals = (peer: typeof host) => peer.received.filter((f) => f.type === "huddle-signal");
    expect(signals(host)).toEqual([{
      type: "huddle-signal", roomId, signalType: "media", fromUserId: "guest", payload: fromGuest.payload,
    }]);
    expect(signals(guest)).toEqual([{
      type: "huddle-signal", roomId: huddleId, signalType: "media", fromUserId: "host", payload: fromHost.payload,
    }]);
    expect(updates(guest)).toHaveLength(3);
    expect(updates(guest).at(-1)).toEqual({ type: "huddle-updated", roomId: huddleId, huddle: null });
    expect(updates(observer)).toEqual([]);
    expect(signals(observer)).toEqual([]);
    expect(guest.received.some((f) => f.type === "yjs-sync" && f.scope !== "org:presence")).toBe(false);
  });

  it("does not relay signals or captions before attach or to idle tabs during reconnect grace", async () => {
    const { port, presence, principalsMap } = await startTestGateway();
    const org = toOrgId("first-org");
    const remote = toOrgId("second-org");
    const roomId = "33333333-3333-4333-8333-333333333333";
    principalsMap.set("host", { orgId: org, userId: "host" });
    principalsMap.set("guest", { orgId: remote, userId: "guest" });
    principalsMap.set("idle", { orgId: toOrgId("third-org"), userId: "guest" });
    const host = await connectPeer(port, "host");
    const idle = await connectPeer(port, "idle");
    const guest = await connectPeer(port, "guest");
    const user = (userId: string) => ({ userId, displayName: userId, avatarUrl: null });
    const mode = { mode: "video" as const, record: true };
    presence.onMeetingDeparture(async (orgId, room, person, _id, absent) => {
      if (absent()) presence.leaveHuddle(orgId, room, person);
    });
    presence.startOrJoinHuddle(org, roomId, "team", user("host"), mode);
    const session = presence.prepareHuddleJoin(org, roomId, "team", user("guest"), mode);
    const { huddleId } = session;
    presence.publishHuddleJoin(org, session, user("guest"), ["host"], true);
    const incoming = (peer: typeof host) => peer.received.filter((f) => f.type === "huddle-signal");
    const send = (peer: typeof host, room: string, targetUserId: string) => {
      for (const action of ["ready", "caption"]) {
        peer.ws.send(JSON.stringify({
          type: "huddle-signal", signalType: "media", roomId: room, targetUserId,
          payload: { meetingId: huddleId, action, text: "private" },
        }));
      }
    };
    const assertUnbound = async () => {
      send(host, roomId, "guest");
      send(idle, huddleId, "host");
      await Promise.all([flush(host), flush(idle)]);
      await Promise.all([flush(host), flush(idle)]);
      expect(incoming(host)).toEqual([]);
      expect(incoming(idle)).toEqual([]);
    };
    await attach(host, session, "host");
    await assertUnbound();
    await attach(guest, session, "guest", huddleId);
    send(host, roomId, "guest");
    await expect.poll(() => incoming(guest).length).toBe(2);
    expect(incoming(idle)).toEqual([]);
    guest.ws.close();
    await expect.poll(() => presence.isConnected(remote, "guest")).toBe(false);
    await assertUnbound();
    expect(presence.findMeeting(huddleId)?.session.participants).toHaveLength(2);
    await attach(idle, session, "guest", huddleId);
    send(host, roomId, "guest");
    await expect.poll(() => incoming(idle).length).toBe(2);
    presence.endHuddle(org, roomId);
  });

  it("keeps a room member's seat and routes media to the right view across organization changes", async () => {
    const { port, presence, principalsMap } = await startTestGateway();
    const org = toOrgId("original-org");
    const roomId = "33333333-3333-4333-8333-333333333333";
    principalsMap.set("source", { orgId: org, userId: "member" });
    principalsMap.set("switched", { orgId: toOrgId("other-org"), userId: "member" });
    principalsMap.set("peer", { orgId: org, userId: "peer" });
    const original = await connectPeer(port, "source");
    const peer = await connectPeer(port, "peer");
    const join = (userId: string) => presence.startOrJoinHuddle(org, roomId, "confidential-room",
      { userId, displayName: userId, avatarUrl: null }, { mode: "video", record: false });
    const peerSession = join("peer");
    presence.onMeetingDeparture(async (orgId, room, user, _id, absent) => {
      if (absent()) presence.leaveHuddle(orgId, room, user);
    });
    const { huddleId, participants } = join("member");
    await attach(peer, peerSession, "peer");
    const joinedAt = participants.find((p) => p.userId === "member")!.joinedAt;
    const bind = async ({ ws }: typeof peer, view: string, action: "attach" | "leave") => {
      ws.send(JSON.stringify({ type: "meeting-attendance", roomId: view, huddleId, joinedAt, action }));
      const done = once(ws, "pong");
      ws.ping();
      await done;
    };
    const signal = {
      type: "huddle-signal", signalType: "media", roomId, targetUserId: "member",
      payload: { meetingId: huddleId, action: "ready" },
    };
    await bind(original, roomId, "attach");
    const switched = await connectPeer(port, "switched");
    await bind(switched, huddleId, "attach");
    await bind(original, roomId, "leave"); // stale pagehide cannot displace the new socket
    original.ws.send(JSON.stringify({ ...signal, targetUserId: "peer" }));
    presence.updateHuddleParticipant(org, roomId, "member", { muted: false });
    peer.ws.send(JSON.stringify(signal));
    const received = (tab: typeof peer, type: string) => tab.received.filter((e) => e.type === type);
    await expect.poll(() => received(switched, "huddle-signal").length).toBe(1);
    await bind(original, roomId, "leave");
    expect(received(original, "huddle-signal")).toEqual([]);
    expect(received(peer, "huddle-signal")).toEqual([]);
    original.ws.close();
    expect(received(switched, "huddle-updated")[0]).toMatchObject({
      roomId: huddleId, huddle: { roomId: huddleId, standalone: true },
    });
    expect(received(switched, "huddle-signal")[0]?.roomId).toBe(huddleId);
    expect(JSON.stringify(switched.received)).not.toContain("confidential-room");
    expect(JSON.stringify(switched.received)).not.toContain(roomId);
    const back = await connectPeer(port, "source");
    await bind(back, roomId, "attach");
    await bind(switched, huddleId, "leave");
    switched.ws.close();
    presence.updateHuddleParticipant(org, roomId, "member", { cameraOn: true });
    peer.ws.send(JSON.stringify(signal));
    await expect.poll(() => received(back, "huddle-signal").length).toBe(1);
    expect(received(back, "huddle-signal")[0]?.roomId).toBe(roomId);
    expect(received(back, "huddle-updated")[0]).toMatchObject({
      roomId, huddle: { roomName: "confidential-room", participants: [
        { userId: "peer" }, { userId: "member", joinedAt, muted: false, cameraOn: true },
      ] },
    });
    await bind(back, roomId, "leave");
    expect(presence.findMeeting(huddleId)?.session.participants.map((p) => p.userId)).toEqual(["peer"]);
  });

  it("relays meeting media only to a current, explicitly addressed peer in the same session", async () => {
    const { port, presence, principalsMap } = await startTestGateway();
    const roomId = "33333333-3333-4333-8333-333333333333";
    const orgId = toOrgId("org-meeting");
    for (const userId of ["alice", "bob", "eve"]) principalsMap.set(userId, { userId, orgId });
    const alice = await connectPeer(port, "alice");
    const bob = await connectPeer(port, "bob");
    const eve = await connectPeer(port, "eve");
    eve.ws.send(JSON.stringify({ type: "subscribe", roomIds: [roomId] }));
    const join = (userId: string) => presence.startOrJoinHuddle(orgId, roomId, "demo",
      { userId, displayName: userId, avatarUrl: null }, { mode: "video", record: false });
    const { huddleId: meetingId } = join("alice");
    const both = join("bob");
    await Promise.all([attach(alice, both, "alice"), attach(bob, both, "bob")]);
    const frame = { type: "huddle-signal", roomId, signalType: "media", targetUserId: "bob", payload: { meetingId, action: "ready" } };
    alice.ws.send(JSON.stringify({ ...frame, targetUserId: undefined }));
    alice.ws.send(JSON.stringify({ ...frame, targetUserId: "eve" }));
    alice.ws.send(JSON.stringify({ ...frame, payload: { ...frame.payload, meetingId: roomId } }));
    alice.ws.send(JSON.stringify({ ...frame, payload: { action: "ready" } }));
    eve.ws.send(JSON.stringify(frame));
    alice.ws.send(JSON.stringify(frame));
    await delay(100);
    const signals = (peer: typeof alice) => peer.received.filter((event) => event.type === "huddle-signal");
    expect(signals(bob)).toEqual([{
      type: "huddle-signal", fromUserId: "alice", signalType: "media", roomId, payload: frame.payload,
    }]);
    expect(signals(eve)).toEqual([]);
    presence.endHuddle(orgId, roomId);
    join("alice");
    const replacement = join("bob");
    await Promise.all([attach(alice, replacement, "alice"), attach(bob, replacement, "bob")]);
    alice.ws.send(JSON.stringify(frame));
    await delay(80);
    expect(signals(bob)).toHaveLength(1);
  });

  it("forwards bounded captions from opted-in participants only and stops on revocation", async () => {
    const { port, presence, principalsMap } = await startTestGateway();
    const orgId = toOrgId("org-captions");
    const roomId = "33333333-3333-4333-8333-333333333333";
    const peers = ["alice", "bob", "eve"];
    for (const userId of peers) principalsMap.set(userId, { userId, orgId });
    const alice = await connectPeer(port, "alice");
    const bob = await connectPeer(port, "bob");
    const eve = await connectPeer(port, "eve");
    for (const userId of peers) {
      presence.startOrJoinHuddle(orgId, roomId, "demo", { userId, displayName: userId, avatarUrl: null },
        { mode: "audio", record: userId === "alice" });
    }
    const live = presence.getHuddle(orgId, roomId)!;
    const meetingId = live.huddleId;
    await Promise.all([attach(alice, live, "alice"), attach(bob, live, "bob"), attach(eve, live, "eve")]);
    const caption = (text: unknown) => JSON.stringify({
      type: "huddle-signal", roomId, targetUserId: "bob", signalType: "media", payload: { meetingId, action: "caption", text },
    });
    eve.ws.send(caption("未授权"));
    alice.ws.send(caption("x".repeat(501)));
    alice.ws.send(caption(123));
    alice.ws.send(caption("正".repeat(500)));
    const incoming = () => bob.received.filter((frame) => frame.type === "huddle-signal");
    await expect.poll(() => incoming().length).toBe(1);
    expect(incoming()[0]).toMatchObject({ fromUserId: "alice", payload: { action: "caption", text: "正".repeat(500) } });
    presence.updateHuddleParticipant(orgId, roomId, "alice", { record: false });
    alice.ws.send(caption("撤销授权后"));
    alice.ws.send(JSON.stringify({ type: "ping", ts: 42 }));
    await expect.poll(() => alice.received.some((f) => f.type === "pong" && f.ts === 42)).toBe(true);
    expect(incoming()).toHaveLength(1);
    expect(eve.received.some((f) => f.type === "huddle-signal")).toBe(false);
  });

  it("accepts pagehide only on the attached meeting socket and leaves other tabs online", async () => {
    const { port, presence, principalsMap } = await startTestGateway();
    const orgId = toOrgId("org-meeting-tabs");
    const roomId = "33333333-3333-4333-8333-333333333333";
    const userId = "alice";
    principalsMap.set(userId, { orgId, userId });
    const meeting = await connectPeer(port, userId);
    const messages = await connectPeer(port, userId);
    presence.onMeetingDeparture(async (org, room, user, _id, absent) => {
      if (absent()) presence.leaveHuddle(org, room, user);
    });
    const session = presence.startOrJoinHuddle(orgId, roomId, "demo", { userId, displayName: userId, avatarUrl: null },
      { mode: "audio", record: false });
    const send = async (peer: typeof meeting, action: "attach" | "leave", ts: number) => {
      peer.ws.send(JSON.stringify({
        type: "meeting-attendance", roomId, huddleId: session.huddleId, joinedAt: session.participants[0]!.joinedAt, action,
      }));
      peer.ws.send(JSON.stringify({ type: "ping", ts }));
      await expect.poll(() => peer.received.some((f) => f.type === "pong" && f.ts === ts)).toBe(true);
    };
    await send(meeting, "attach", 1);
    await send(messages, "leave", 2);
    expect(presence.getHuddle(orgId, roomId)).toBeTruthy();
    await send(meeting, "leave", 3);
    expect(presence.getHuddle(orgId, roomId)).toBeNull();
    expect(presence.getPresence(orgId, userId)?.presence).toBe("online");
  });

  it("sanitizes 3D huddle-signal payloads: rejects NaN/Infinity and clamps out-of-bounds coords", () => {
    expect(sanitizeHuddlePayload("seat", { x: Number.NaN, z: 1, yaw: 0 })).toBeNull();
    expect(sanitizeHuddlePayload("seat", { x: 1, z: Number.POSITIVE_INFINITY, yaw: 0 })).toBeNull();
    const clamped = sanitizeHuddlePayload("seat", { x: 999, z: -500, yaw: Math.PI * 3 });
    expect(clamped).not.toBeNull();
    expect(clamped?.x).toBe(25);
    expect(clamped?.z).toBe(-25);
    expect(Math.abs(Number(clamped?.yaw))).toBeLessThanOrEqual(Math.PI + 1e-6);

    const reaction = sanitizeHuddlePayload("reaction", { emoji: "🎉".repeat(20) });
    expect(String(reaction?.emoji).length).toBeLessThanOrEqual(12);
  });

  it("relays grid SDP and ICE only between distinct participants in the exact live huddle", async () => {
    const { port, principalsMap, presence } = await startTestGateway();
    const orgId = toOrgId("org-grid");
    const roomId = "11111111-1111-4111-8111-111111111111";
    const otherRoom = "22222222-2222-4222-8222-222222222222";
    principalsMap.set("alice", { orgId, userId: "alice" });
    principalsMap.set("bob", { orgId, userId: "bob" });
    principalsMap.set("other-org", { orgId: toOrgId("other-org"), userId: "bob" });
    const alice = await connectPeer(port, "alice");
    const secondTab = await connectPeer(port, "alice");
    const bob = await connectPeer(port, "bob");
    const otherOrg = await connectPeer(port, "other-org");
    const peers = [alice, secondTab, bob, otherOrg];
    for (const peer of peers) peer.ws.send(JSON.stringify({ type: "subscribe", roomIds: [roomId, otherRoom] }));
    await Promise.all(peers.map(flush));

    const join = (userId: string) =>
      presence.startOrJoinHuddle(orgId, roomId, "Grid", { userId, displayName: userId, avatarUrl: null });
    const previousId = join("alice").huddleId;
    presence.leaveHuddle(orgId, roomId, "alice");
    const gridHuddleId = join("alice").huddleId;
    join("bob");
    const offer = { type: "huddle-signal", roomId, targetUserId: "bob", signalType: "offer", payload: { gridHuddleId } };
    for (const invalid of [
      { ...offer, roomId: otherRoom },
      { ...offer, payload: { gridHuddleId: previousId } },
      { ...offer, payload: { gridHuddleId: null } },
      { ...offer, targetUserId: undefined },
      { ...offer, targetUserId: "alice" },
    ]) alice.ws.send(JSON.stringify(invalid));
    alice.ws.send(JSON.stringify(offer));
    bob.ws.send(JSON.stringify({ ...offer, targetUserId: "alice", signalType: "answer" }));
    alice.ws.send(JSON.stringify({ ...offer, signalType: "ice", payload: { gridHuddleId, candidate: "candidate:1" } }));
    await Promise.all([flush(alice), flush(bob)]);

    presence.leaveHuddle(orgId, roomId, "bob");
    alice.ws.send(JSON.stringify(offer));
    bob.ws.send(JSON.stringify({ ...offer, targetUserId: "alice", signalType: "ice" }));
    // Legacy signaling has no grid marker and keeps its existing route.
    alice.ws.send(JSON.stringify({ ...offer, payload: { sdp: "legacy" } }));
    await Promise.all([flush(alice), flush(bob)]);
    await Promise.all(peers.map(flush));

    const signals = (peer: typeof alice) => peer.received.filter((m) => m.type === "huddle-signal");
    expect(signals(bob)).toEqual([
      { type: "huddle-signal", roomId, fromUserId: "alice", signalType: "offer", payload: { gridHuddleId } },
      { type: "huddle-signal", roomId, fromUserId: "alice", signalType: "ice", payload: { gridHuddleId, candidate: "candidate:1" } },
      { type: "huddle-signal", roomId, fromUserId: "alice", signalType: "offer", payload: { sdp: "legacy" } },
    ]);
    const answer = { type: "huddle-signal", roomId, fromUserId: "bob", signalType: "answer", payload: { gridHuddleId } };
    expect(signals(alice)).toEqual([answer]);
    expect(signals(secondTab)).toEqual([answer]);
    expect(signals(otherOrg)).toEqual([]);
  });

  it("enforces strict room-scoped broadcast isolation & cross-org isolation on huddle-signal and yjs-update", async () => {
    const { port, principalsMap } = await startTestGateway();
    principalsMap.set("tok-a1", { orgId: toOrgId("org-1"), userId: "u-a1", role: "member" } as Principal);
    principalsMap.set("tok-a2", { orgId: toOrgId("org-1"), userId: "u-a2", role: "member" } as Principal);
    principalsMap.set("tok-b1", { orgId: toOrgId("org-1"), userId: "u-b1", role: "member" } as Principal);
    principalsMap.set("tok-org2", { orgId: toOrgId("org-2"), userId: "u-o2", role: "member" } as Principal);

    const pA1 = await connectPeer(port, "tok-a1");
    const pA2 = await connectPeer(port, "tok-a2");
    const pB1 = await connectPeer(port, "tok-b1");
    const pOrg2 = await connectPeer(port, "tok-org2");

    const roomA = "11111111-1111-4111-8111-111111111111";
    const roomB = "22222222-2222-4222-8222-222222222222";

    pA1.ws.send(JSON.stringify({ type: "subscribe", roomIds: [roomA] }));
    pA2.ws.send(JSON.stringify({ type: "subscribe", roomIds: [roomA] }));
    pB1.ws.send(JSON.stringify({ type: "subscribe", roomIds: [roomB] }));
    pOrg2.ws.send(JSON.stringify({ type: "subscribe", roomIds: [roomA] }));
    await delay(80);

    // Clear initial sync frames
    pA2.received.length = 0;
    pB1.received.length = 0;
    pOrg2.received.length = 0;

    // Send 3D seat movement in Room A (with out-of-range coord that should be clamped to 25)
    pA1.ws.send(
      JSON.stringify({
        type: "huddle-signal",
        roomId: roomA,
        signalType: "seat",
        payload: { x: 88, z: -2.5, yaw: 1.2 },
      }),
    );

    // Send Yjs whiteboard update in Room A
    const doc = new Y.Doc();
    doc.getMap("board").set("sticky-1", { text: "3D Sprint" });
    const updateB64 = Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64");
    pA1.ws.send(JSON.stringify({ type: "yjs-update", scope: `room:${roomA}`, updateBase64: updateB64 }));
    await delay(100);

    // Peer A2 (same org, same room) receives both clamped seat & Yjs sync
    const a2Seat = pA2.received.find((m) => m.type === "huddle-signal");
    expect(a2Seat).toBeDefined();
    expect((a2Seat?.payload as { x: number; z: number }).x).toBe(25);
    expect(pA2.received.some((m) => m.type === "yjs-sync" && m.scope === `room:${roomA}`)).toBe(true);

    // Peer B1 (same org, different room) receives ZERO Room A signals or Yjs updates!
    expect(pB1.received.some((m) => m.type === "huddle-signal")).toBe(false);
    expect(pB1.received.some((m) => m.type === "yjs-sync" && m.scope === `room:${roomA}`)).toBe(false);

    // Peer Org2 (different org, same roomId) receives ZERO frames!
    expect(pOrg2.received.some((m) => m.type === "huddle-signal")).toBe(false);
    expect(pOrg2.received.some((m) => m.type === "yjs-sync" && m.scope === `room:${roomA}`)).toBe(false);

    pA1.ws.close();
    pA2.ws.close();
    pB1.ws.close();
    pOrg2.ws.close();
  });

  it("handles 20 concurrent 3D peers across 5 rooms without cross-room leakage", async () => {
    const { port, principalsMap } = await startTestGateway();
    const rooms = [
      "10000000-0000-4000-8000-000000000001",
      "10000000-0000-4000-8000-000000000002",
      "10000000-0000-4000-8000-000000000003",
      "10000000-0000-4000-8000-000000000004",
      "10000000-0000-4000-8000-000000000005",
    ];
    const clients: { ws: WebSocket; received: Record<string, unknown>[]; roomId: string; userId: string }[] = [];

    for (let i = 0; i < 20; i++) {
      const tok = `tok-p-${i}`;
      const userId = `u-p-${i}`;
      const roomId = rooms[i % 5]!;
      principalsMap.set(tok, { orgId: toOrgId("org-stress"), userId, role: "member" } as Principal);
      const c = await connectPeer(port, tok);
      c.ws.send(JSON.stringify({ type: "subscribe", roomIds: [roomId] }));
      clients.push({ ...c, roomId, userId });
    }
    await delay(100);

    for (const c of clients) c.received.length = 0;

    // Each of the 20 peers broadcasts a 3D movement signal in its own room
    for (let i = 0; i < clients.length; i++) {
      const c = clients[i]!;
      c.ws.send(
        JSON.stringify({
          type: "huddle-signal",
          roomId: c.roomId,
          signalType: "seat",
          payload: { x: i * 0.5, z: -i * 0.25, yaw: 0.5 },
        }),
      );
    }
    await delay(150);

    // Every peer should receive exactly 3 signals (the other 3 peers in its 4-person room) and 0 from other rooms
    for (const c of clients) {
      const signals = c.received.filter((m) => m.type === "huddle-signal");
      expect(signals).toHaveLength(3);
      for (const s of signals) {
        expect(s.roomId).toBe(c.roomId);
      }
    }

    for (const c of clients) c.ws.close();
  });
});
