import { formatRelativeTime } from "@/lib/home-format";
import { taskFocusHref } from "@/lib/task-focus-href";
import type { HomeTasks, HomeThread, Load } from "../use-home-work";
import { workLinks } from "../home-work-cards";
import type { SpaceActivity } from "./use-space-activity";

export type Lane = "team" | "ai" | "mine";
export type Activity = {
  kind: "meeting" | "message" | "thread" | "task" | "notification";
  title: string;
  status: string;
  detail: string;
  action: string;
  href: string;
  people?: string[];
  participantCount?: number;
  unreadCount?: number;
  signal?: "unread" | "pending" | "needs-access" | "waiting";
  running?: boolean;
};
export type ActivityGroup = {
  lane: Lane;
  label: string;
  entries: Activity[];
  loading: boolean;
  incomplete: boolean;
  empty: string;
  shortcut: { label: string; href: string };
};

type Input = {
  source: SpaceActivity;
  userId: string;
  threads: Load<HomeThread[]>;
  tasks: Load<HomeTasks | null>;
  recent: boolean;
  showTasks: boolean;
  personal: boolean;
  zh: boolean;
};

function rows<T>(source: Load<T[]>) {
  return source.status === "ready" ? source.items : [];
}

function roomHref(id: string) {
  return "/workspace/messages?room=" + encodeURIComponent(id);
}

function memberName(displayName: string | undefined, id: string) {
  const name = displayName?.trim();
  if (!name || name === id || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(name)) return;
  return name;
}

// The three views share this projection. Membership alone does not establish presence.
export function projectActivity({
  source,
  userId,
  threads,
  tasks,
  recent,
  showTasks,
  personal,
  zh,
}: Input): ActivityGroup[] {
  const { channels, direct, huddles } = source;
  const team: Activity[] = [],
    ai: Activity[] = [],
    mine: Activity[] = [];
  const locale = zh ? "zh-CN" : "en";
  const now = Date.now();
  if (recent) {
    for (const session of rows(huddles)) {
      if (!session.active || !session.participants.length) continue;
      const names = session.participants.map((p) => p.displayName).filter(Boolean);
      const count = session.participants.length;
      // The server also returns standalone meetings attended outside this org.
      const title = session.title || session.roomName || (zh ? "即时会议" : "Meeting");
      team.push({
        kind: "meeting",
        people: names,
        participantCount: count,
        title: session.standalone ? (zh ? "独立会议 · " : "Standalone · ") + title : title,
        status: zh ? count + " 人在会" : count + " in call",
        detail: names.slice(0, 3).join(zh ? "、" : ", "),
        href: roomHref(session.roomId) + "&meeting=" + encodeURIComponent(session.huddleId),
        action: zh ? "进入会议" : "Open call",
      });
    }
    const ordered = [
      ...rows(channels).filter((c) => c.isMember && !c.archived),
      ...rows(direct).filter((r) => r.unreadCount > 0 && r.lastMessage?.authorUserId !== userId),
    ]
      .filter((r) => r.notificationMode !== "muted" && r.lastMessage && !r.lastMessage.deletedAt)
      .sort((a, b) => Date.parse(b.lastMessage!.createdAt) - Date.parse(a.lastMessage!.createdAt));
    for (const room of ordered) {
      const msg = room.lastMessage!;
      // Keep unread work available, but do not present an old, read message as today's activity.
      if (!room.unreadCount && (personal || now - Date.parse(msg.createdAt) > 86400000)) continue;
      const self = msg.authorUserId === userId;
      const mention = room.unreadCount > 0 && !self && msg.mentionedUserIds?.includes(userId);
      if (!mention && room.notificationMode === "mentions") continue;
      const when = formatRelativeTime(msg.createdAt, now, locale);
      let title: string;
      let prefix: string | undefined;
      if ("peer" in room) {
        const dm = zh ? "私信" : "Direct message";
        const peer = memberName(room.peer.displayName, room.peer.userId);
        title = peer || dm;
        prefix = peer ? dm : undefined;
      } else {
        title = room.name;
        prefix = self ? (zh ? "我" : "You") : memberName(msg.authorDisplayName, msg.authorUserId);
      }
      const entry: Activity = {
        kind: "message",
        title,
        action: self ? (zh ? "查看" : "View") : zh ? "回复" : "Reply",
        href: roomHref(room.roomId),
        status: mention
          ? zh
            ? "提到了我"
            : "Mention"
          : room.unreadCount
            ? zh
              ? room.unreadCount + " 条未读"
              : room.unreadCount + " unread"
            : zh
              ? "频道消息"
              : "Channel",
        detail: [prefix, when].filter(Boolean).join(" · "),
      };
      if (mention) {
        entry.signal = "pending";
        mine.push(entry);
      } else {
        if (room.unreadCount > 0) {
          entry.signal = "unread";
          entry.unreadCount = room.unreadCount;
        }
        team.push(entry);
      }
    }
    // Only my own private conversations, always labelled as personal.
    for (const thread of rows(threads)) {
      if (thread.status !== "running" && thread.status !== "awaiting-approval") continue;
      const waiting = thread.status === "awaiting-approval";
      (waiting ? mine : ai).push({
        kind: "thread",
        href: workLinks.thread(thread),
        title: thread.title,
        detail: zh ? "我的 AI 对话" : "My AI chat",
        status: waiting ? (zh ? "等待许可" : "Permission") : zh ? "处理中" : "Working",
        running: !waiting,
        ...(waiting && { signal: "needs-access" as const }),
        action: waiting ? (zh ? "审阅" : "Review") : zh ? "查看" : "View",
      });
    }
  }

  if (showTasks && tasks.status === "ready" && tasks.items) {
    const { sections, mine: cards } = tasks.items;
    const review = new Set(sections?.awaiting_my_judgment.map((task) => task.id));
    const assigned = new Set(sections?.ai_running_for_me.map((task) => task.id));
    const list = sections
      ? [...sections.awaiting_my_judgment, ...sections.my_push_today, ...sections.ai_running_for_me]
      : cards;
    const seen = new Set<string>();
    for (const task of list) {
      if (seen.has(task.id)) continue;
      seen.add(task.id);
      const delegated = assigned.has(task.id) && !review.has(task.id);
      const due = task.dueAt ? (zh ? "截止 " : "Due ") + task.dueAt.slice(0, 10) : "";
      (delegated ? ai : mine).push({
        kind: "task",
        href: taskFocusHref(task.id),
        title: task.title,
        action: zh ? "查看任务" : "View task",
        detail: due || (zh ? "我的任务" : "My tasks"),
        ...(review.has(task.id) && { signal: "pending" as const }),
        status: delegated
          ? zh
            ? "AI 任务"
            : "AI task"
          : review.has(task.id)
            ? zh
              ? "待我确认"
              : "Review"
            : zh
              ? "待办"
              : "To do",
      });
    }
    if (!personal && sections) {
      for (const task of sections.waiting_on_others) {
        if (!task.waitingOn?.trim() || task.status === "done" || seen.has(task.id)) continue;
        seen.add(task.id);
        team.push({
          kind: "task",
          href: taskFocusHref(task.id),
          title: task.title,
          action: zh ? "查看任务" : "View task",
          signal: "waiting",
          detail: zh ? "等待协作" : "Awaiting collaboration",
          status: zh ? "等他人处理" : "Waiting on others",
        });
      }
    }
  }
  ai.sort((a, b) => Number(!!b.running) - Number(!!a.running));
  function state(inputs: Load<unknown>[]) {
    return {
      loading: inputs.some((v) => v.status === "loading"),
      incomplete: inputs.some((v) => v.status === "error"),
    };
  }
  return [
    {
      lane: "team",
      label: zh ? "团队协作" : "Team",
      entries: team,
      ...state([...(recent ? [channels, direct, huddles] : []), ...(showTasks && !personal ? [tasks] : [])]),
      empty: zh ? "暂无团队协作动态" : "No team activity",
      shortcut: { label: zh ? "打开团队消息" : "Open messages", href: "/workspace/messages" },
    },
    {
      lane: "ai",
      label: zh ? "AI 工作台" : "AI work",
      entries: ai,
      ...state([...(recent ? [threads] : []), ...(showTasks ? [tasks] : [])]),
      empty: zh ? "暂无 AI 进展" : "No AI activity",
      shortcut: { label: zh ? "开始 AI 对话" : "Start AI chat", href: "/chat" },
    },
    {
      lane: "mine",
      label: zh ? "等我参与" : "For me",
      entries: mine,
      ...state([...(showTasks ? [tasks] : []), ...(recent ? [channels, direct, threads] : [])]),
      empty:
        showTasks && tasks.status === "ready" && !tasks.items
          ? zh
            ? "暂无任务预览"
            : "No task preview available"
          : zh
            ? "暂无待处理动态"
            : "Nothing pending",
      shortcut: showTasks
        ? { label: zh ? "查看任务" : "Open tasks", href: "/tasks" }
        : { label: zh ? "查看通知" : "Notifications", href: "/inbox" },
    },
  ];
}
