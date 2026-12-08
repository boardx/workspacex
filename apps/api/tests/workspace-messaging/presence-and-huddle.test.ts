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

describe("WorkspacePresenceRegistry & RealtimeNotificationCenter", () => {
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
