import { describe, expect, it } from "vitest";
import { ChannelSummary, type DirectRoomSummary, HuddleSession, type WorkspaceMessage } from "@repo/contracts/workspace-messaging";
import { projectActivity } from "@/components/home/spatial/activity-model";
import type { SpaceActivity } from "@/components/home/spatial/use-space-activity";
import type { HomeThread, HomeTasks } from "@/components/home/use-home-work";
import type { RenderedTaskCard } from "@/lib/live-tasks";

type Query = Parameters<typeof projectActivity>[0];
const roomId = "8cc94e95-4b98-4013-a659-fb370e49f738";
const meetingId = "9ce532bf-cb30-4e04-bec5-f9394dfcf0af";
const now = new Date().toISOString();
const ready = <T>(items: T) => ({ status: "ready" as const, items });

function groups(source: Partial<SpaceActivity> = {}, options: Partial<Omit<Query, "source">> = {}) {
  const result = projectActivity({
    userId: "me", zh: true, personal: false, recent: true, showTasks: true,
    threads: ready([]), tasks: ready(null), ...options,
    source: {
      channels: ready([]), direct: ready([]), huddles: ready([]), enabled: true,
      refresh: () => {}, refreshing: false, updatedAt: null, ...source,
    },
  });
  const lane = (name: "team" | "ai" | "mine") => result.find((g) => g.lane === name)!;
  return { team: lane("team"), ai: lane("ai"), mine: lane("mine"), result };
}

const message: WorkspaceMessage = {
  messageId: "f713b96b-83bc-48a1-91f9-42e188c41b2f", roomId, authorUserId: "sam", authorDisplayName: "小林",
  sequence: 1, text: "正文不应出现在首页", createdAt: now,
};
const channel = ChannelSummary.parse({
  roomId, slug: "research", name: "用户调研", kind: "private_channel", isMember: true, createdAt: now,
  unreadCount: 2, memberCount: 15, lastMessage: message,
});
const directRoom: DirectRoomSummary = {
  roomId, lastMessage: message, unreadCount: 11,
  peer: { userId: "sam", displayName: "小林", avatarUrl: null, presence: "online" },
};
const meeting = HuddleSession.parse({
  huddleId: meetingId, roomId, roomName: "产品组", title: "测试复盘", active: true, mode: "video",
  startedAt: now, startedByUserId: "sam",
  participants: [{ userId: "sam", displayName: "小林", color: "blue", joinedAt: now }],
});

function thread(status: HomeThread["status"]): HomeThread {
  return {
    id: "t/" + status, title: "讨论 " + status, visibilityScope: "private", subtitle: "", status, badges: [],
    pinned: false, lastActivityAt: now, artifactCount: 0,
  };
}

function task(id: string, status: RenderedTaskCard["status"]): RenderedTaskCard {
  return {
    id, title: "任务 " + id, status, sourceKind: "手工创建", ownerUserId: "me", projectId: "project",
    executor: null, dueAt: null, riskLevel: null, waitingOn: null, syncStatus: "synced",
  };
}

const tasks: HomeTasks = {
  anchorProjectName: "仅用于权限判断", mine: [],
  sections: {
    awaiting_my_judgment: [task("review&1", "review")],
    my_push_today: [task("today", "todo")],
    ai_running_for_me: [{ ...task("delegated", "in_progress"), executor: { kind: "agent", id: "agent:helper" } }],
    waiting_on_others: [task("others", "todo")],
  },
};

describe("home activity projection", () => {
  it("only reports joined participants in an active huddle, with both room and meeting destinations", () => {
    const huddles = ready([meeting, { ...meeting, active: false }, { ...meeting, participants: [] }]);
    const { team } = groups({ huddles });
    expect(team.entries).toHaveLength(1);
    expect(team.entries[0]).toMatchObject({
      kind: "meeting", title: meeting.title, status: "1 人在会", people: ["小林"],
      href: "/workspace/messages?room=" + roomId + "&meeting=" + meetingId,
    });
  });

  it("marks standalone meetings and distinguishes missing previews from an empty task list", () => {
    const { team, mine } = groups({ huddles: ready([{ ...meeting, standalone: true as const }]) });
    expect(team.entries[0]).toMatchObject({ title: "独立会议 · 测试复盘", participantCount: 1 });
    expect(mine.empty).toBe("暂无任务预览");
    expect(groups({}, { tasks: ready({ mine: [], anchorProjectName: "小组" }) }).mine.empty).toBe("暂无待处理动态");
    expect(groups({}, { showTasks: false }).mine.shortcut.href).toBe("/inbox");
  });

  it("excludes old read messages while preserving unread ones", () => {
    const old = { ...channel, lastMessage: { ...message, createdAt: "2020-01-01T00:00:00Z" } };
    const { team } = groups({ channels: ready([old, { ...old, name: "已读", unreadCount: 0 }]) });
    expect(team.entries.map((e) => e.title)).toEqual([channel.name]);
  });

  it("prioritizes my judgment over delegation when sections overlap", () => {
    const duplicate = task("combined", "review");
    const sections = { ...tasks.sections!, awaiting_my_judgment: [duplicate], my_push_today: [duplicate], ai_running_for_me: [duplicate] };
    const { ai, mine } = groups({}, { tasks: ready({ ...tasks, sections }) });
    expect(mine.entries).toHaveLength(1);
    expect(mine.entries[0]).toMatchObject({ status: "待我确认", signal: "pending" });
    expect(ai.entries).toHaveLength(0);
  });

  it("only reports unresolved dependencies from the waiting section in team mode", () => {
    const waiting = { ...task("wait&1", "in_progress"), waitingOn: "user:internal-id" };
    const sections = {
      ...tasks.sections!,
      waiting_on_others: [
        waiting, waiting, { ...waiting, id: "review&1" }, task("unspecified", "todo"),
        { ...waiting, id: "empty", waitingOn: "   " }, { ...waiting, id: "done", status: "done" as const },
      ],
      my_push_today: [{ ...waiting, id: "today" }],
    };
    const options = { tasks: ready({ ...tasks, sections }), recent: false };
    const { team, mine } = groups({}, options);
    expect(team.entries).toHaveLength(1);
    expect(team.entries[0]).toMatchObject({
      kind: "task", href: "/tasks?task=wait%261", signal: "waiting", status: "等他人处理", detail: "等待协作",
    });
    expect(JSON.stringify(team)).not.toContain(waiting.waitingOn);
    expect(mine.entries.map((item) => item.signal)).toEqual(["pending", undefined]);
    expect(groups({}, { ...options, personal: true }).team.entries).toEqual([]);
    expect(groups({}, { ...options, showTasks: false }).team.entries).toEqual([]);
  });

  it("keeps membership, muted channels, missing messages and deleted messages out of activity", () => {
    const channels = ready<ChannelSummary[]>([
      { ...channel, archived: true }, { ...channel, isMember: false }, { ...channel, lastMessage: null },
      { ...channel, notificationMode: "muted", lastMessage: { ...message, mentionedUserIds: ["me"] } },
      { ...channel, lastMessage: { ...message, deletedAt: now } },
      { ...channel, notificationMode: "mentions" },
    ]);
    const { team, mine } = groups({ channels });
    expect(team.entries).toEqual([]);
    expect(mine.entries).toEqual([]);
  });

  it("routes only a current unread mention by someone else to me and keeps bodies off the home page", () => {
    const mention = { ...message, mentionedUserIds: ["me"] };
    const channels = ready<ChannelSummary[]>([
      { ...channel, notificationMode: "mentions", lastMessage: mention },
      { ...channel, notificationMode: "mentions", unreadCount: 0, lastMessage: mention },
      { ...channel, notificationMode: "mentions", lastMessage: { ...mention, authorUserId: "me" } },
      { ...channel, notificationMode: "mentions", lastMessage: { ...message, mentionedUserIds: ["alex"] } },
    ]);
    const { team, mine } = groups({ channels });
    expect(team.entries).toEqual([]);
    expect(mine.entries).toHaveLength(1);
    expect(mine.entries[0]).toMatchObject({
      kind: "message", title: channel.name, href: "/workspace/messages?room=" + roomId, status: "提到了我", signal: "pending",
    });
    expect(mine.entries[0]?.detail).toContain("小林");
    expect(JSON.stringify(mine)).not.toContain(message.text);
  });

  it("orders channel messages by recency without turning membership into presence", () => {
    const earlier = new Date(Date.parse(now) - 60_000).toISOString();
    const channels = ready([{
      ...channel, name: "较早", unreadCount: 0, lastMessage: { ...message, createdAt: earlier, authorDisplayName: "sam" },
    }, channel]);
    const { team } = groups({ channels });
    expect(team.entries.map((entry) => entry.title)).toEqual([channel.name, "较早"]);
    expect(team.entries[0]).toMatchObject({ kind: "message", status: "2 条未读", signal: "unread", unreadCount: 2 });
    expect(team.entries[1]?.signal).toBeUndefined();
    expect(team.entries[1]?.unreadCount).toBeUndefined();
    expect(team.entries[0]?.people).toBeUndefined();
    expect(team.entries[1]?.detail).not.toContain("sam");
  });

  it("shows unread direct rooms by peer and routes only actual mentions to me, without message bodies", () => {
    const direct = ready<DirectRoomSummary[]>([
      directRoom, { ...directRoom, unreadCount: 0 }, { ...directRoom, notificationMode: "muted" },
      { ...directRoom, lastMessage: null }, { ...directRoom, lastMessage: { ...message, deletedAt: now } },
      { ...directRoom, lastMessage: { ...message, authorUserId: "me", mentionedUserIds: ["me"] } },
      { ...directRoom, notificationMode: "mentions", lastMessage: { ...message, mentionedUserIds: ["other"] } },
      { ...directRoom, notificationMode: "mentions", lastMessage: { ...message, mentionedUserIds: ["me"] } },
    ]);
    const { team, mine, result } = groups({ direct });
    expect(team.entries).toHaveLength(1);
    expect(team.entries[0]).toMatchObject({
      title: "小林", signal: "unread", unreadCount: 11, action: "回复", href: "/workspace/messages?room=" + roomId,
    });
    expect(mine.entries).toHaveLength(1);
    expect(mine.entries[0]).toMatchObject({ title: "小林", signal: "pending", status: "提到了我" });
    expect(JSON.stringify(result)).not.toContain(message.text);
  });

  it.each(["  ", "sam", roomId])("keeps empty names and IDs out of direct message labels (%s)", (displayName) => {
    const direct = ready([{ ...directRoom, peer: { ...directRoom.peer, displayName } }]);
    const { team } = groups({ direct });
    expect(team.entries[0]?.title).toBe("私信");
    expect(team.entries[0]?.detail).not.toContain("小林");
  });

  it("marks partial data only in affected lanes when direct messages fail", () => {
    const source = { direct: { status: "error" as const }, channels: ready([channel]) };
    const { team, mine, ai } = groups(source);
    expect(team.entries[0]?.title).toBe(channel.name);
    expect([team.incomplete, mine.incomplete, ai.incomplete]).toEqual([true, true, false]);
    expect(groups(source, { recent: false }).result.every((g) => !g.incomplete)).toBe(true);
  });

  it.each([false, true])("ignores legacy runs and approvals in every lane (personal=%s)", (personal) => {
    const legacy = {
      enabled: true,
      runs: ready([{ instanceId: "run", initiatorUserId: "me", instanceStatus: "running", agents: [], title: "周报" }]),
      approvals: ready([{
        instanceId: "review", workflowKey: "research-review",
        gate: { viewerCanDecide: true, decision: null, stageId: "review", effectPreview: { summary: "发布周报" } },
      }]),
    };
    const { result } = groups(legacy, { personal });
    expect(result.map((group) => group.entries.length)).toEqual([0, 0, 0]);
    const stale = { ...legacy, runs: { status: "loading" }, approvals: { status: "error" } };
    expect(groups(stale, { personal }).result.every((g) => !g.loading && !g.incomplete)).toBe(true);
  });

  it("keeps normal work whose title mentions a workflow", () => {
    const title = "改进工作流程";
    const threads = ready([{ ...thread("running"), title }]);
    const mine = [{ ...task("manual", "todo"), title }];
    const groupsByLane = groups({ channels: ready([{ ...channel, name: title }]) }, {
      threads, tasks: ready({ anchorProjectName: "小组", mine }),
    });
    expect(groupsByLane.result.map((g) => g.entries.map((entry) => entry.href))).toEqual([
      ["/workspace/messages?room=" + roomId], ["/chat?thread=t%2Frunning"], ["/tasks?task=manual"],
    ]);
  });

  it("separates chat permissions, personal AI progress and delegated tasks, keeping task and thread links precise", () => {
    const threads = ready([thread("running"), thread("awaiting-approval"), thread("done"), thread("paused"), thread("failed")]);
    const { ai, mine, team } = groups({}, { threads, tasks: ready(tasks) });
    expect(team.entries).toEqual([]);
    expect(mine.entries.map((entry) => entry.href)).toEqual([
      "/chat?thread=t%2Fawaiting-approval", "/tasks?task=review%261", "/tasks?task=today",
    ]);
    expect(mine.entries[0]).toMatchObject({ kind: "thread", detail: "我的 AI 对话", status: "等待许可", signal: "needs-access" });
    expect(ai.entries).toHaveLength(2);
    expect(ai.entries[0]).toMatchObject({ kind: "thread", running: true, href: "/chat?thread=t%2Frunning" });
    expect(ai.entries[1]).toMatchObject({ kind: "task", href: "/tasks?task=delegated", status: "AI 任务" });
    expect(ai.entries[1]?.running).toBeFalsy();
  });

  it("ignores stale snapshots of disabled sections without suppressing independently enabled work", () => {
    const source = { channels: ready([channel]), huddles: ready([meeting]), direct: ready([directRoom]) };
    const options = { tasks: ready(tasks), threads: ready([thread("running"), thread("awaiting-approval")]) };
    const disabled = groups(source, { ...options, recent: false, showTasks: false });
    expect(disabled.result.every((group) => !group.entries.length && !group.loading && !group.incomplete)).toBe(true);
    expect(groups(source, { ...options, recent: false }).ai.entries.map((e) => e.kind)).toEqual(["task"]);
    const chatOnly = groups(source, { ...options, showTasks: false });
    expect(chatOnly.mine.entries.map((e) => e.href)).toEqual(["/chat?thread=t%2Fawaiting-approval"]);
    expect(chatOnly.ai.entries.map((e) => e.href)).toEqual(["/chat?thread=t%2Frunning"]);
  });

  it("distinguishes empty results from source failures and pending sources without hiding healthy entries", () => {
    const empty = groups();
    expect(empty.result.every((g) => !g.entries.length && !g.loading && !g.incomplete && g.empty)).toBe(true);
    const { team, mine, ai } = groups(
      { channels: { status: "error" }, huddles: ready([meeting]) },
      { tasks: { status: "loading" } },
    );
    expect(team).toMatchObject({ incomplete: true, loading: true });
    expect(groups({}, { tasks: { status: "loading" }, personal: true }).team.loading).toBe(false);
    expect(team.entries[0]?.kind).toBe("meeting");
    expect(mine).toMatchObject({ incomplete: true, loading: true });
    expect(ai).toMatchObject({ incomplete: false, loading: true });
  });
});
