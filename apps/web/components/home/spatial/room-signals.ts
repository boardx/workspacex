import type { Activity, ActivityGroup, Lane } from "./activity-model";
import { cleanWorkDisplayTitle } from "./home-usability-model";
import type { useHomeNotifications } from "@/lib/notifications/home-notifications";

type Notifications = ReturnType<typeof useHomeNotifications>;
export type Light = "off" | "unread" | "live" | "pending" | "permission";
export type RoomSignal = {
  lane: Lane;
  light: Light;
  headline: string;
  caption: string;
  badge: string;
};

// A room has one primary destination, shared by its screen, keyboard link and list.
// Keep inbox receipts separate: a notification may refer to a message or a task already here.
function priority(item: Activity) {
  if (item.signal === "needs-access") return 0;
  if (item.kind === "meeting") return 1;
  if (item.signal === "pending") return 2;
  if (item.signal === "waiting" || item.kind === "task" || item.running) return 3;
  if (item.signal === "unread") return 4;
  if (item.kind === "message") return 6;
  return 5;
}

export function arrangeRooms(groups: ActivityGroup[], center: Notifications, zh: boolean): ActivityGroup[] {
  return groups.map((group) => {
    const entries = [...group.entries];
    const inbox = group.lane === "mine" ? center : null;
    if (inbox && !inbox.failed && !inbox.loading && inbox.unreadCount > 0) {
      const { unreadCount, pendingCount } = inbox;
      // Only the returned page can tell us which receipts still require action.
      entries.push({
        kind: "notification",
        title: zh ? unreadCount + " 条未读通知" : unreadCount + " unread notifications",
        href: "/inbox",
        status: pendingCount ? (zh ? "通知待处理" : "Action needed") : zh ? "未读" : "Unread",
        detail: zh ? "通知中心" : "Inbox",
        action: zh ? "查看通知" : "View inbox",
        signal: pendingCount ? "pending" : "unread",
        unreadCount,
      });
    }
    return {
      ...group,
      loading: group.loading || !!inbox?.loading,
      incomplete: group.incomplete || !!inbox?.failed,
      entries: entries.sort((a, b) => priority(a) - priority(b)),
    };
  });
}

export function roomSignal(group: ActivityGroup, zh: boolean): RoomSignal {
  const { entries, lane, shortcut } = group;
  const first = entries[0];
  const short = (cn: string, en: string) => (zh ? cn : en);
  const unread = entries.reduce((n, item) => n + (item.unreadCount ?? 0), 0);
  const extra = unread - (first?.unreadCount ?? 0);
  const badge = !extra
    ? ""
    : lane === "mine"
      ? short("通知 " + extra, extra + " alerts")
      : first?.kind === "message"
        ? short("另 " + extra + " 条", "+" + extra)
        : short(extra + " 未读", extra + " unread");
  if (!first) {
    const headline = group.incomplete
      ? short("暂未更新", "Unavailable")
      : group.loading
        ? short("更新中", "Updating")
        : lane === "team"
          ? short("团队消息", "Messages")
          : lane === "ai"
            ? short("问问 AI", "Ask AI")
            : short("我的事项", "My work");
    return { lane, light: "off", headline, caption: shortcut.label, badge: "" };
  }
  const pending =
    first.signal === "pending" || first.signal === "waiting" || (first.kind === "task" && lane === "mine");
  const light: Light =
    first.signal === "needs-access"
      ? "permission"
      : pending
        ? "pending"
        : first.kind === "meeting" || first.running || lane === "ai"
          ? "live"
          : unread
            ? "unread"
            : "off";
  const headline =
    first.signal === "needs-access"
      ? short("等你授权", "Allow tool")
      : first.kind === "notification" && first.signal === "unread"
        ? short("通知中心", "Inbox")
        : first.kind === "thread" && first.running
          ? short("AI 处理中", "AI working")
          : first.status;
  return {
    lane,
    light,
    headline,
    caption: cleanWorkDisplayTitle(first.title),
    badge,
  };
}
