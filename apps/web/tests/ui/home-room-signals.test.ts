import { describe, expect, it, vi } from "vitest";
import type { Activity, ActivityGroup, Lane } from "@/components/home/spatial/activity-model";
import { arrangeRooms, roomSignal } from "@/components/home/spatial/room-signals";

function room(lane: Lane, ...entries: Activity[]): ActivityGroup {
  return {
    lane,
    entries,
    label: lane,
    empty: "",
    shortcut: { label: "打开", href: "/" },
    loading: false,
    incomplete: false,
  };
}

const center = { unreadCount: 4, pendingCount: 0, loading: false, failed: false, refresh: vi.fn() };
const task: Activity = {
  kind: "task",
  title: "邀请试用",
  href: "/tasks?task=t",
  status: "待办",
  action: "查看",
  detail: "",
};
const channel: Activity = {
  ...task,
  kind: "message",
  title: "原型",
  href: "/channel",
  unreadCount: 2,
  status: "2 条未读",
  signal: "unread",
};
const dm: Activity = { ...channel, href: "/dm", unreadCount: 1, status: "1 条未读" };
const meeting: Activity = { ...task, kind: "meeting", title: "评审会", href: "/meeting", status: "3 人在会" };

describe("room lighting and actionable boards", () => {
  it("keeps the inbox total separate and does not turn unread messages into requests for action", () => {
    const [team, mine] = arrangeRooms([room("team", channel, dm), room("mine")], center, true);
    expect(roomSignal(team!, true)).toMatchObject({
      light: "unread",
      headline: "2 条未读",
      caption: "原型",
      badge: "另 1 条",
    });
    expect(mine!.entries).toHaveLength(1);
    expect(mine!.entries[0]).toMatchObject({ href: "/inbox", signal: "unread" });
    expect(roomSignal(mine!, true)).toMatchObject({ light: "unread", caption: "4 条未读通知", badge: "" });
  });

  it("keeps the meeting clickable with a separate unread badge while the room shows all items", () => {
    const group = arrangeRooms([room("team", channel, dm, meeting, { ...task, signal: "waiting" })], center, true)[0]!;
    expect(group.entries.map((e) => e.href)).toEqual([meeting.href, task.href, channel.href, dm.href]);
    expect(roomSignal(group, true)).toMatchObject({
      light: "live",
      headline: meeting.status,
      caption: meeting.title,
      badge: "3 未读",
    });
  });

  it("keeps today's task ahead of informational receipts without losing their count", () => {
    const group = arrangeRooms([room("mine", task)], center, true)[0]!;
    expect(group.entries.map((e) => e.href)).toEqual([task.href, "/inbox"]);
    expect(roomSignal(group, true)).toMatchObject({ light: "pending", caption: task.title, badge: "通知 4" });
  });

  it("shows an actionable notification without claiming a page count is the full pending total", () => {
    const group = arrangeRooms([room("mine", task)], { ...center, pendingCount: 1 }, true)[0]!;
    expect(group.entries[0]).toMatchObject({ href: "/inbox", signal: "pending" });
    expect(roomSignal(group, true)).toMatchObject({
      light: "pending",
      headline: "通知待处理",
      caption: "4 条未读通知",
    });
    expect(roomSignal(room("mine", task), true).light).toBe("pending");
    expect(roomSignal(room("team", { ...task, signal: "waiting" }), true).light).toBe("pending");
    expect(roomSignal(room("mine", { ...channel, signal: "pending" }), true).light).toBe("pending");
  });

  it("reserves the pause light for explicit tool permission and preserves the link to that conversation", () => {
    const paused: Activity = { ...task, kind: "thread", signal: "needs-access", href: "/chat?thread=a" };
    const source = room("mine", task, paused);
    const [group] = arrangeRooms([source], { ...center, pendingCount: 2 }, true);
    expect(group!.entries[0]).toBe(paused);
    expect(source.entries).toEqual([task, paused]);
    expect(roomSignal(group!, true)).toMatchObject({ light: "permission", headline: "等你授权", badge: "通知 4" });
    expect(roomSignal(room("ai", { ...task, kind: "thread", running: true }), false)).toMatchObject({
      light: "live",
      headline: "AI working",
    });
  });

  it("clears stale receipts on error, keeps other sources usable and distinguishes unavailable from empty", () => {
    const [empty, busy] = arrangeRooms([room("mine"), room("mine", task)], { ...center, failed: true }, true);
    expect(roomSignal(empty!, true)).toMatchObject({ light: "off", headline: "暂未更新", badge: "" });
    expect(roomSignal(busy!, true)).toMatchObject({ light: "pending", caption: task.title, badge: "" });
    expect(roomSignal(arrangeRooms([room("mine")], { ...center, loading: true }, false)[0]!, false).headline).toBe(
      "Updating",
    );
    expect(roomSignal(arrangeRooms([room("mine")], { ...center, unreadCount: 0 }, true)[0]!, true)).toMatchObject({
      light: "off",
      headline: "我的事项",
    });
  });
});
