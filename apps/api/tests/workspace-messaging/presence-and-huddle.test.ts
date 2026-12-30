import { describe, expect, it, vi } from "vitest";
import { WorkspacePresenceRegistry } from "../../src/application/workspace-messaging/presence-registry";
import { slugifyChannelName } from "../../src/application/workspace-messaging/messaging";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  isNotificationSuppressed,
  RealtimeNotificationCenter,
} from "../../src/application/notifications/preferences";
import type { NotificationCenter } from "../../src/application/notifications/notification-center";
import { toOrgId } from "../../src/domain/org-id";
import { MEETING_GUEST_USER_PREFIX } from "@repo/contracts/workspace-messaging";

describe("WorkspacePresenceRegistry & RealtimeNotificationCenter", () => {
  it("applies a batch once, excludes the host and never transfers control to an anonymous visitor", () => {
    const registry = new WorkspacePresenceRegistry();
    const org = "org-1";
    const room = "9e5ab274-fa98-4c35-8a03-d66c505bdb4d";
    const guest = MEETING_GUEST_USER_PREFIX + "anonymous";
    const join = (userId: string) => registry.startOrJoinHuddle(org, room, "demo",
      { userId, displayName: userId, avatarUrl: null }, { mode: "video", record: false });
    join("host");
    join(guest);
    const live = join("member");
    const expectedId = live.huddleId;
    const hostJoinedAt = live.participants[0]!.joinedAt;
    const targets = live.participants.slice(1).map(({ userId, joinedAt }) => ({ userId, joinedAt, version: 0 }));
    for (const { userId } of live.participants) registry.updateHuddleParticipant(org, room, userId, { expectedId, muted: false });
    const action = { expectedId, moderate: { device: "mic" as const, targets, hostJoinedAt } };
    expect(registry.updateHuddleParticipant(org, room, guest, action)).toBeNull();
    const muted = registry.updateHuddleParticipant(org, room, "host", action);
    expect(muted?.participants.map((p) => p.muted)).toEqual([false, true, true]);
    expect(registry.updateHuddleParticipant(org, room, "host", action)).toBeNull();
    expect(registry.leaveHuddle(org, room, "host")?.hostUserId).toBe("member");
    expect(registry.leaveHuddle(org, room, "member")).toBeNull();
    expect(registry.findMeeting(expectedId)).toBeUndefined();
  });

  it("binds an invited user's seat to its current socket even after reconnecting from a different organization", async () => {
    vi.useFakeTimers();
    try {
      const registry = new WorkspacePresenceRegistry();
      const user = (userId: string) => ({ userId, displayName: userId, avatarUrl: null });
      const owner = "org-1";
      const roomId = "9e5ab274-fa98-4c35-8a03-d66c505bdb4d";
      const mode = { mode: "video" as const, record: false };
      registry.startOrJoinHuddle(owner, roomId, "private room", user("host"), mode);
      const departure = vi.fn(async (orgId: string, room: string, userId: string, _id: string, absent: () => boolean) => {
        if (absent()) registry.leaveHuddle(orgId, room, userId);
      });
      registry.onMeetingDeparture(departure);
      registry.connect("org-2", "guest", "Guest", "first");
      const session = registry.prepareHuddleJoin(owner, roomId, "private room", user("guest"), mode);
      registry.publishHuddleJoin(owner, session, user("guest"), ["host"], true);
      const { huddleId } = session;
      expect(registry.listLiveMeetings()).toEqual([{ orgId: owner, session }]);
      expect(registry.getHuddle("org-2", roomId)).toBeNull();
      expect(registry.getPresence(owner, "guest")).toBeNull();
      expect(registry.isMeetingGuest(huddleId, "guest")).toBe(true);
      const frame = {
        type: "meeting-attendance" as const, roomId: huddleId, huddleId, action: "attach" as const,
        joinedAt: session.participants[1]!.joinedAt,
      };
      registry.meetingAttendance("org-2", "guest", "first", frame);
      registry.disconnect("org-2", "guest", "first");
      await vi.advanceTimersByTimeAsync(14_900);
      registry.connect("org-3", "guest", "Guest", "resumed");
      registry.meetingAttendance("org-3", "guest", "resumed", frame);
      registry.meetingAttendance("org-3", "guest", "resumed", { ...frame, roomId, action: "leave" });
      await vi.advanceTimersByTimeAsync(50_000);
      expect(departure).not.toHaveBeenCalled();
      registry.disconnect("org-3", "guest", "resumed");
      await vi.advanceTimersByTimeAsync(15_000);
      expect(departure).toHaveBeenCalledOnce();
      expect(departure).toHaveBeenCalledWith(owner, roomId, "guest", huddleId, expect.any(Function));
      expect(registry.isMeetingGuest(huddleId, "guest")).toBe(false);
      expect(registry.findMeeting(huddleId)?.session.participants.map((p) => p.userId)).toEqual(["host"]);
      registry.endHuddle(owner, roomId);
      registry.startOrJoinHuddle(owner, roomId, "private room", user("host"), { mode: "3d" });
      expect(registry.findMeeting(huddleId)).toBeUndefined();
      expect(registry.listLiveMeetings()).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a meeting seat only for its attached tab, including reconnects, stale closes and pagehide", async () => {
    vi.useFakeTimers();
    try {
      const registry = new WorkspacePresenceRegistry();
      const org = "org-1";
      const roomId = "9e5ab274-fa98-4c35-8a03-d66c505bdb4d";
      const user = { userId: "alice", displayName: "Alice", avatarUrl: null };
      const departure = vi.fn(async (orgId: string, room: string, userId: string, _id: string, absent: () => boolean) => {
        if (absent()) registry.leaveHuddle(orgId, room, userId);
      });
      registry.onMeetingDeparture(departure);
      const connect = (conn: string) => registry.connect(org, user.userId, user.displayName, conn);
      const disconnect = (conn: string) => registry.disconnect(org, user.userId, conn);
      const join = () => registry.startOrJoinHuddle(org, roomId, "team", user, { mode: "audio", record: false });
      const seat = () => registry.getHuddle(org, roomId);
      connect("call");
      connect("messages");
      const session = join();
      const bind = (conn: string, action: "attach" | "leave" = "attach") => registry.meetingAttendance(org, user.userId, conn, {
        type: "meeting-attendance", roomId, huddleId: session.huddleId, joinedAt: session.participants[0]!.joinedAt, action,
      });
      bind("call");
      bind("messages", "leave");
      disconnect("messages");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(seat()?.huddleId).toBe(session.huddleId);
      connect("messages");
      disconnect("call");
      await vi.advanceTimersByTimeAsync(14_900);
      connect("resume");
      bind("resume");
      await vi.advanceTimersByTimeAsync(16_000);
      expect(departure).not.toHaveBeenCalled();
      disconnect("resume");
      connect("new-nonmeeting-tab");
      await vi.advanceTimersByTimeAsync(15_000);
      expect(seat()).toBeNull();
      expect(registry.getPresence(org, user.userId)?.presence).toBe("online");
      expect(departure).toHaveBeenCalledOnce();

      const replacement = join();
      bind("messages", "attach");
      await vi.advanceTimersByTimeAsync(45_000);
      expect(replacement.huddleId).not.toBe(session.huddleId);
      expect(seat()).toBeNull();
      expect(departure).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reference-counts multi-tab presence and only marks offline when last tab closes", () => {
    const registry = new WorkspacePresenceRegistry();
    const events: string[] = [];
    registry.onEvent((_org, ev) => {
      if (ev.type === "presence") events.push(`${ev.userId}:${ev.presence}`);
    });

    registry.connect("org-1", "u-alice", "Alice", "conn-1");
    registry.connect("org-1", "u-alice", "Alice", "conn-2");
    expect(registry.getPresence("org-1", "u-alice")?.presence).toBe("online");

    registry.disconnect("org-1", "u-alice", "conn-1");
    expect(registry.getPresence("org-1", "u-alice")?.presence).toBe("online");

    registry.disconnect("org-1", "u-alice", "conn-2");
    expect(registry.getPresence("org-1", "u-alice")?.presence).toBe("offline");
    expect(events.at(-1)).toBe("u-alice:offline");
  });

  it("manages 3D huddle seats, updates participant media state, and cleans up on leave", () => {
    const registry = new WorkspacePresenceRegistry();
    const roomId = "9e5ab274-fa98-4c35-8a03-d66c505bdb4d";

    const s1 = registry.startOrJoinHuddle("org-1", roomId, "design-review", {
      userId: "u-alice",
      displayName: "Alice",
      avatarUrl: null,
    }, { mode: "3d", theme: "glass_office" });
    expect(s1.participants).toHaveLength(1);
    expect(s1.participants[0]?.seatIndex).toBe(0);
    expect(s1.theme).toBe("glass_office");
    expect(registry.getPresence("org-1", "u-alice")?.presence).toBe("in_huddle");

    const s2 = registry.startOrJoinHuddle("org-1", roomId, "design-review", {
      userId: "u-bob",
      displayName: "Bob",
      avatarUrl: null,
    });
    expect(s2.participants).toHaveLength(2);
    expect(s2.participants.find((p) => p.userId === "u-bob")?.seatIndex).toBe(1);

    const s3 = registry.updateHuddleParticipant("org-1", roomId, "u-alice", {
      muted: false,
      speaking: true,
      handRaised: true,
      seatIndex: 3,
    });
    expect(s3?.participants.find((p) => p.userId === "u-alice")).toMatchObject({
      muted: false,
      speaking: true,
      handRaised: true,
      seatIndex: 3,
    });

    registry.leaveHuddle("org-1", roomId, "u-alice");
    expect(registry.getHuddle("org-1", roomId)?.participants).toHaveLength(1);
    registry.leaveHuddle("org-1", roomId, "u-bob");
    expect(registry.getHuddle("org-1", roomId)).toBeNull();
  });

  it("pushes realtime Yjs notifications unless suppressed by DND or mutedKinds", async () => {
    const registry = new WorkspacePresenceRegistry();
    const pushed: string[] = [];
    registry.onEvent((_org, ev) => {
      if (ev.type === "notification-pushed") pushed.push(ev.title);
    });

    const inner: NotificationCenter = {
      publish: vi.fn().mockResolvedValue(undefined),
      supersede: vi.fn().mockResolvedValue(undefined),
      get: vi.fn().mockResolvedValue(null),
      list: vi.fn().mockResolvedValue({ notifications: [], unreadCount: 0 }),
      markRead: vi.fn().mockResolvedValue({ read: 0 }),
    };

    const dndPrefs = {
      get: vi.fn().mockResolvedValueOnce(DEFAULT_NOTIFICATION_PREFERENCES).mockResolvedValueOnce({
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        dndEnabled: true,
      }),
      update: vi.fn(),
    };

    const center = new RealtimeNotificationCenter(inner, registry, dndPrefs);
    await center.publish({
      orgId: toOrgId("org-1"),
      userId: "u-bob",
      kind: "mention",
      title: "Alice 提及了你",
      body: "来看 3D 白板",
      sourceKey: "ws-msg:9e5ab274-fa98-4c35-8a03-d66c505bdb4d:m1:u-bob",
    });
    await center.publish({
      orgId: toOrgId("org-1"),
      userId: "u-bob",
      kind: "message",
      title: "DND 时静默",
      body: "不弹窗",
    });

    expect(inner.publish).toHaveBeenCalledTimes(2);
    expect(pushed).toEqual(["Alice 提及了你"]);
    expect(isNotificationSuppressed({ ...DEFAULT_NOTIFICATION_PREFERENCES, mutedKinds: ["message"] }, "message")).toBe(true);
    expect(isNotificationSuppressed({ ...DEFAULT_NOTIFICATION_PREFERENCES, mutedKinds: ["message"] }, "mention")).toBe(false);
  });

  it("slugifies unicode and ASCII channel names cleanly", () => {
    expect(slugifyChannelName("  Product Design!  ")).toBe("product-design");
    expect(slugifyChannelName("3D 空间评审")).toBe("3d-空间评审");
    expect(slugifyChannelName("!!!")).toBe("channel");
  });
});
