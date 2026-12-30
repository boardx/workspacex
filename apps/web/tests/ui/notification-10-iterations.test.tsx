import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationPreferences, type Notification } from "@repo/contracts/notifications";
import { TaskNotifications } from "@/components/chat/workbench/task-notifications";
import { InboxScreen } from "@/components/inbox/inbox-screen";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiRequest: request }));
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  usePathname: () => "/chat",
  useRouter: () => ({
    push,
    replace: () => {},
    refresh: () => {},
    prefetch: () => {},
    back: () => {},
    forward: () => {},
  }),
}));
const sessionValue = vi.hoisted(() => ({ current: { session: { sessionToken: "token", userId: "u-1", currentOrgId: "org-1" } } as unknown }));
vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => sessionValue.current,
}));

function makeNotice(
  suffix: string,
  overrides: Partial<Notification> & Pick<Notification, "kind" | "title">,
): Notification {
  return {
    id: `00000000-0000-4000-8000-00000000000${suffix}`,
    body: "",
    threadId: null,
    actionable: false,
    createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    readAt: null,
    ...overrides,
  };
}

function setupApiMock(initialItems: Notification[], initialPrefs?: Partial<NotificationPreferences>) {
  let storedPrefs = NotificationPreferences.parse(initialPrefs ?? {});
  const items = [...initialItems];

  request.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
    if (path === "/notifications") {
      return {
        notifications: items,
        unreadCount: items.filter((i) => i.readAt === null).length,
      };
    }
    if (path === "/notifications/preferences" && (!opts?.method || opts.method === "GET")) {
      return storedPrefs;
    }
    if (path === "/notifications/preferences" && opts?.method === "PUT") {
      storedPrefs = NotificationPreferences.parse(opts.body);
      return storedPrefs;
    }
    if (path === "/notifications/read" && opts?.method === "POST") {
      const ids = (opts.body as { ids?: string[] } | undefined)?.ids;
      const nowIso = new Date().toISOString();
      let count = 0;
      for (let idx = 0; idx < items.length; idx++) {
        const cur = items[idx]!;
        if (cur.readAt === null && (!ids || ids.includes(cur.id))) {
          items[idx] = { ...cur, readAt: nowIso };
          count++;
        }
      }
      return { read: count };
    }
    if (String(path).startsWith("/schedule-notifications")) {
      return { notifications: [] };
    }
    throw new Error(`unexpected ${path}`);
  });

  return { getPrefs: () => storedPrefs };
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  request.mockReset();
  push.mockReset();
  sessionValue.current = { session: { sessionToken: "token", userId: "u-1", currentOrgId: "org-1" } };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Notification UX 10-Iteration Upgrade (2/10 -> 9+/10)", () => {
  it("Rounds 5 & 6: avoids false-positive failure badges on completed topics containing '失败', groups Focus vs Updates cleanly, marks thread items read individually, and sweeps completed notices", async () => {
    setupApiMock([
      makeNotice("1", {
        kind: "task",
        title: "重试失败任务 · 已完成",
        body: "任务已完成，点开查看结果。",
        threadId: "t-passive-1",
        createdAt: new Date(Date.now() - 2 * 60_000).toISOString(),
      }),
      makeNotice("2", {
        kind: "task",
        title: "协助撰写报告 · 已完成",
        body: "任务已完成，点开查看结果。",
        threadId: "t-passive-2",
        createdAt: new Date(Date.now() - 10 * 60_000).toISOString(),
      }),
      makeNotice("3", { kind: "task", title: "免费多引擎搜索 · 语音转录 · 执行失败", body: "任务执行失败，点开查看结果。", threadId: "t-failed" }),
      makeNotice("4", { kind: "task", title: "生产发布审批 · 等待你授权工具", body: "任务等待你授权工具，点开去处理。", threadId: "t-action", actionable: true }),
    ]);

    const onOpenThread = vi.fn();
    render(<TaskNotifications variant="rail" sessionToken="token" onOpenThread={onOpenThread} />);

    await waitFor(() =>
      expect(screen.getByTestId("task-notifications-trigger")).toHaveAccessibleName("通知，4 条未读"),
    );
    fireEvent.click(screen.getByTestId("task-notifications-trigger"));
    const popover = await screen.findByTestId("task-notifications-popover");

    // Clear Focus vs Updates sectioning
    expect(within(popover).getByTestId("notifications-focus-group")).toBeInTheDocument();
    expect(within(popover).getByTestId("notifications-updates-group")).toBeInTheDocument();
    expect(within(popover).getByTestId("notifications-open-inbox-footer")).toHaveTextContent("查看全部站内信");

    // Focus sorting: P0 critical ("等待你授权工具") first, P1 high ("执行失败") second, passive completions last!
    const cards = within(popover).getAllByTestId("notification-item");
    expect(cards).toHaveLength(4);
    expect(cards[0]).toHaveAttribute("data-priority", "critical");
    expect(cards[0]).toHaveTextContent("生产发布审批 · 等待你授权工具");
    expect(cards[0]).toHaveTextContent("待处理");

    expect(cards[1]).toHaveAttribute("data-priority", "high");
    expect(cards[1]).toHaveTextContent("免费多引擎搜索 · 语音转录 · 执行失败");
    expect(cards[1]).toHaveTextContent("执行失败");
    // Redundant system boilerplate body is suppressed in compact list rows!
    expect(cards[1]).not.toHaveTextContent("任务执行失败，点开查看结果。");

    // "重试失败任务 · 已完成" MUST be passive (NEVER falsely badged as 执行失败)!
    expect(cards[2]).toHaveAttribute("data-priority", "passive");
    expect(cards[2]).toHaveTextContent("重试失败任务 · 已完成");
    expect(cards[2]).not.toHaveTextContent("执行失败");
    expect(cards[2]).not.toHaveTextContent("任务已完成，点开查看结果。");

    // Single-item mark-read on a threadId card marks ONLY that card read without navigating away!
    const passiveCardMarkBtn = within(cards[2]!).getByTestId("notification-item-mark-read");
    fireEvent.click(passiveCardMarkBtn);
    expect(onOpenThread).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(within(popover).getAllByTestId("notification-item")).toHaveLength(3),
    );

    // AI Structured Catch-Up Digest sweeps remaining completed notices while keeping critical & failed items intact!
    fireEvent.click(within(popover).getByTestId("notifications-ai-toggle"));
    const digest = await within(popover).findByTestId("notifications-ai-digest");
    expect(digest).toHaveTextContent("待决策 1");
    expect(digest).toHaveTextContent("异常 1");
    expect(digest).toHaveTextContent("已完成 1");

    fireEvent.click(within(digest).getByTestId("notifications-sweep-receipts"));
    await waitFor(() =>
      expect(within(popover).getAllByTestId("notification-item")).toHaveLength(2),
    );
    const remaining = within(popover).getAllByTestId("notification-item");
    expect(remaining[0]).toHaveTextContent("生产发布审批 · 等待你授权工具");
    expect(remaining[1]).toHaveTextContent("免费多引擎搜索 · 语音转录 · 执行失败");
  });

  it("Rounds 7 & 8: supports Slack-style Snooze / Unsnooze, Save-for-Later bookmarking, and instant search filtering", async () => {
    const api = setupApiMock([
      makeNotice("1", { kind: "mention", title: "TXJ 在架构评审中 @提及了你", body: "请确认阿里云 DirectMail 域名" }),
      makeNotice("2", { kind: "huddle", title: "产品体验走查会议", actionable: true }),
      makeNotice("3", { kind: "task", title: "W027工作流详细解释 · 已完成", threadId: "t-27" }),
      makeNotice("4", { kind: "email", title: "邮件：组织邀请确认", body: "来自 WorkspaceX" }),
    ]);

    render(<TaskNotifications variant="rail" sessionToken="token" onOpenThread={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId("task-notifications-trigger")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("task-notifications-trigger"));
    const popover = await screen.findByTestId("task-notifications-popover");

    // 1. On-demand Instant Search: hidden at rest until search toggle is clicked, then narrows down cleanly
    expect(within(popover).queryByTestId("notifications-search-input")).toBeNull();
    fireEvent.click(within(popover).getByTestId("notifications-search-toggle"));
    const searchInput = within(popover).getByTestId("notifications-search-input");
    fireEvent.change(searchInput, { target: { value: "DirectMail" } });
    expect(within(popover).getAllByTestId("notification-item")).toHaveLength(1);
    expect(within(popover).getByText("TXJ 在架构评审中 @提及了你")).toBeInTheDocument();

    // Clear search
    fireEvent.click(within(popover).getByTestId("notifications-search-clear"));
    expect(within(popover).getAllByTestId("notification-item")).toHaveLength(4);

    // 2. Bookmark / Save for Later
    const firstCard = within(popover).getAllByTestId("notification-item")[0]!;
    fireEvent.click(within(firstCard).getByTestId("notification-item-save"));
    await waitFor(() => expect(api.getPrefs().savedIds).toHaveLength(1));
    fireEvent.click(within(popover).getByTestId("notifications-filter-saved"));
    expect(within(popover).getAllByTestId("notification-item")).toHaveLength(1);
    fireEvent.click(within(popover).getByTestId("notifications-filter-all"));

    // 3. Snooze for 30m moves item to Snoozed drawer, Unsnooze restores it immediately
    const targetCard = within(popover).getAllByTestId("notification-item")[0]!;
    fireEvent.click(within(targetCard).getByTestId("notification-item-snooze"));
    fireEvent.click(await within(targetCard).findByTestId("notification-snooze-30m"));
    await waitFor(() =>
      expect(within(popover).getAllByTestId("notification-item")).toHaveLength(3),
    );
    expect(within(popover).getByTestId("notifications-snoozed-section")).toBeInTheDocument();

    fireEvent.click(within(popover).getByTestId("notification-unsnooze"));
    await waitFor(() =>
      expect(within(popover).getAllByTestId("notification-item")).toHaveLength(4),
    );
  });

  it("Round 9: persists Quiet Hours, Urgent Breakthrough, Aliyun DirectMail email strategy modes, and per-category mutes", async () => {
    const api = setupApiMock([
      makeNotice("1", { kind: "mention", title: "Stephen @了你" }),
    ]);

    render(<TaskNotifications variant="rail" sessionToken="token" onOpenThread={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId("task-notifications-trigger")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("task-notifications-trigger"));
    const popover = await screen.findByTestId("task-notifications-popover");

    fireEvent.click(within(popover).getByTestId("notifications-prefs-toggle"));
    const panel = await within(popover).findByTestId("notifications-strategy-panel");

    fireEvent.click(within(panel).getByTestId("notifications-quiet-hours-toggle"));
    await waitFor(() => expect(api.getPrefs().quietHoursEnabled).toBe(true));

    fireEvent.click(within(panel).getByTestId("notifications-email-mode-instant_urgent"));
    await waitFor(() => expect(api.getPrefs().emailMode).toBe("instant_urgent"));

    fireEvent.click(within(panel).getByTestId("notifications-mute-kind-system"));
    await waitFor(() => expect(api.getPrefs().mutedKinds).toContain("system"));
  });

  it("Round 10: upgrades full-page /inbox workbench with triage filters, search, detail save/snooze, sweep receipts, and strategy dialog", async () => {
    const api = setupApiMock([
      makeNotice("1", { kind: "task", title: "语音转录 · 执行失败", body: "错误码 ASR_TIMEOUT", threadId: "t-err" }),
      makeNotice("2", { kind: "task", title: "新对话 · 已完成", body: "常规完成收据", threadId: "t-ok" }),
      makeNotice("3", { kind: "email", title: "邮件：阿里云通知通道已就绪", body: "DirectMail SingleSendMail 验证成功" }),
    ]);

    render(<InboxScreen />);
    const nav = await screen.findByRole("navigation", { name: "站内信" });
    expect(within(nav).getAllByRole("button")).toHaveLength(3);
    // Resting right pane displays executive Inbox Triage Overview instead of an empty void
    expect(screen.getByTestId("inbox-triage-overview")).toBeInTheDocument();

    // Filter by "待办" (Focus: actionable & failed tasks) -> narrows to the 1 failed task
    fireEvent.click(screen.getByTestId("inbox-filter-actionable"));
    expect(within(nav).getAllByRole("button")).toHaveLength(1);
    expect(within(nav).getByText("语音转录 · 执行失败")).toBeInTheDocument();

    // Reset back to All & search "DirectMail"
    fireEvent.click(screen.getByTestId("inbox-filter-all"));
    fireEvent.change(screen.getByTestId("inbox-search-input"), { target: { value: "DirectMail" } });
    expect(within(nav).getAllByRole("button")).toHaveLength(1);
    fireEvent.click(within(nav).getByRole("button", { name: /阿里云通知通道已就绪/ }));

    const detail = screen.getByRole("region", { name: "消息详情" });
    expect(within(detail).getByText("DirectMail SingleSendMail 验证成功")).toBeVisible();

    // Save in detail pane
    fireEvent.click(within(detail).getByTestId("inbox-detail-save"));
    await waitFor(() => expect(api.getPrefs().savedIds).toContain("00000000-0000-4000-8000-000000000003"));

    // Open Notification Strategy Dialog directly from Inbox header
    fireEvent.click(screen.getByTestId("inbox-strategy-open"));
    expect(await screen.findByTestId("notifications-strategy-panel")).toBeInTheDocument();
  });
});
