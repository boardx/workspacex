import { formatRelativeTime } from "@/lib/home-format";
import { taskFocusHref } from "@/lib/task-focus-href";
import { gateDisplayTitle, runTitleDisplay, workflowDisplayName } from "@/lib/workflow-display-copy";
import type { HomeTasks, HomeThread, Load } from "../use-home-work";
import { workLinks } from "../home-work-cards";
import type { SpaceActivity } from "./use-space-activity";

export type Lane = "team" | "ai" | "mine";
export type Activity = {
  kind: "meeting" | "message" | "run" | "approval" | "thread" | "task";
  title: string;
  status: string;
  detail: string;
  action: string;
  href: string;
  people?: string[];
  participantCount?: number;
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

function runHref(id: string) {
  return "/workflows/runs/" + encodeURIComponent(id);
}

function roomHref(id: string) {
  return "/workspace/messages?room=" + encodeURIComponent(id);
}

// The three views share this projection. Membership does not establish presence,
// and only the approval service can say who may make a decision.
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
  const { channels, huddles, runs, approvals } = source;
  const team: Activity[] = [],
    ai: Activity[] = [],
    mine: Activity[] = [];
  const locale = zh ? "zh-CN" : "en";
  const now = Date.now();
  const pending = new Set<string>();
  if (showTasks) {
    for (const item of rows(approvals)) {
      const { gate, instanceId } = item;
      if (!gate.viewerCanDecide || gate.decision !== null || pending.has(instanceId)) continue;
      pending.add(instanceId);
      const { stage } = gateDisplayTitle(
        { stageId: gate.stageId, summary: gate.effectPreview.summary },
        item.workflowKey,
      );
      mine.push({
        kind: "approval",
        title: workflowDisplayName(item.workflowKey, zh ? "工作流审批" : "Workflow approval", locale),
        detail: zh ? stage : "Workflow decision",
        status: zh ? "待我审批" : "Approval",
        action: zh ? "审阅" : "Review",
        href: runHref(instanceId),
      });
    }
  }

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
    const ordered = rows(channels)
      .filter(
        (c) => c.isMember && !c.archived && c.notificationMode !== "muted" && c.lastMessage && !c.lastMessage.deletedAt,
      )
      .sort((a, b) => Date.parse(b.lastMessage!.createdAt) - Date.parse(a.lastMessage!.createdAt));
    for (const channel of ordered) {
      const msg = channel.lastMessage!;
      // Keep unread work available, but do not present an old, read message as today's activity.
      if (!channel.unreadCount && (personal || now - Date.parse(msg.createdAt) > 86400000)) continue;
      const mention = channel.unreadCount > 0 && msg.authorUserId !== userId && msg.mentionedUserIds?.includes(userId);
      if (!mention && channel.notificationMode === "mentions") continue;
      const author =
        msg.authorUserId === userId
          ? zh
            ? "我"
            : "You"
          : msg.authorDisplayName !== msg.authorUserId
            ? msg.authorDisplayName
            : undefined;
      const when = formatRelativeTime(msg.createdAt, now, locale);
      const entry: Activity = {
        kind: "message",
        title: channel.name,
        action: msg.authorUserId === userId ? (zh ? "查看" : "View") : zh ? "回复" : "Reply",
        href: roomHref(channel.roomId),
        status: mention
          ? zh
            ? "提到了我"
            : "Mention"
          : channel.unreadCount
            ? zh
              ? channel.unreadCount + " 条未读"
              : channel.unreadCount + " unread"
            : zh
              ? "频道消息"
              : "Channel",
        detail: [author, when].filter(Boolean).join(" · "),
      };
      if (mention) mine.push(entry);
      else team.push(entry);
    }
    for (const run of rows(runs)) {
      if (pending.has(run.instanceId) || (personal && run.initiatorUserId !== userId)) continue;
      const status = {
        running: zh ? "运行中" : "Running",
        awaiting_gate_decision: zh ? "等待确认" : "Waiting",
        blocked_permission: zh ? "等待授权" : "Permission needed",
        cancelling: zh ? "取消中" : "Cancelling",
        needs_attention: zh ? "需要查看" : "Needs attention",
        failed: zh ? "运行失败" : "Failed",
        succeeded: zh ? "已完成" : "Completed",
        rejected: "",
        cancelled: "",
      }[run.instanceStatus];
      if (!status) continue;
      const agent = run.agents
        .map((a) => a.displayName)
        .filter(Boolean)
        .slice(-2)
        .join(" → ");
      ai.push({
        kind: "run",
        href: runHref(run.instanceId),
        title: (zh ? runTitleDisplay(run.title) : run.title) || (zh ? "工作流" : "Workflow"),
        status,
        running: run.instanceStatus === "running",
        detail: agent || (zh ? "工作流" : "Workflow"),
        action: run.instanceStatus === "succeeded" ? (zh ? "看结果" : "Results") : zh ? "查看" : "View",
      });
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
      ...state(recent ? [channels, huddles] : []),
      empty: zh ? "暂无会议或频道动态" : "No calls or channel activity",
      shortcut: { label: zh ? "打开团队消息" : "Open messages", href: "/workspace/messages" },
    },
    {
      lane: "ai",
      label: zh ? "AI 工作台" : "AI work",
      entries: ai,
      ...state([...(recent ? [runs, threads] : []), ...(showTasks ? [tasks] : [])]),
      empty: zh ? "暂无 AI 进展" : "No AI activity",
      shortcut: { label: zh ? "开始 AI 对话" : "Start AI chat", href: "/chat" },
    },
    {
      lane: "mine",
      label: zh ? "等我参与" : "For me",
      entries: mine,
      ...state([...(showTasks ? [approvals, tasks] : []), ...(recent ? [channels, threads] : [])]),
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
