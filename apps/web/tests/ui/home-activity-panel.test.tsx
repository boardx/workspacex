import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ActivityDetail, ActivityPanel, ActivityPin } from "@/components/home/spatial/Activity";
import type { ActivityGroup } from "@/components/home/spatial/activity-model";
import type { SpaceActivity } from "@/components/home/spatial/use-space-activity";

const team: ActivityGroup = {
  lane: "team", label: "团队协作", loading: false, incomplete: false, empty: "暂无会议或频道动态",
  shortcut: { label: "打开团队消息", href: "/workspace/messages" },
  entries: [
    { kind: "meeting", title: "设计复盘", status: "2 人在会", people: ["小林", "小李"], detail: "小林、小李",
      action: "进入会议", href: "/workspace/messages?room=design&meeting=review" },
    { kind: "message", title: "原型小组", status: "1 条未读", detail: "小林", action: "回复", href: "/workspace/messages?room=prototype" },
  ],
};
const ai: ActivityGroup = {
  lane: "ai", label: "AI 工作台", loading: false, incomplete: false, empty: "暂无 AI 进展",
  shortcut: { label: "开始 AI 对话", href: "/chat" }, entries: [],
};
const mine: ActivityGroup = {
  lane: "mine", label: "等我参与", loading: false, incomplete: false, empty: "暂无待处理事项",
  shortcut: { label: "查看任务", href: "/tasks" },
  entries: [{ kind: "task", title: "确认预算", status: "待我确认", detail: "我的任务", action: "查看任务", href: "/tasks?task=budget" }],
};
const empty = { status: "ready" as const, items: [] };
const source: SpaceActivity = {
  channels: empty, huddles: empty, runs: empty, approvals: empty,
  refreshing: false, refresh: () => {}, updatedAt: null,
};

afterEach(cleanup);

it("keeps opening a meeting and exploring its area as separate pin actions", () => {
  const open = vi.fn();
  render(<ActivityPin group={team} zh open={open} />);
  const meeting = screen.getByRole("link", { name: /设计复盘/ });
  expect(meeting).toHaveAttribute("href", "/workspace/messages?room=design&meeting=review");
  meeting.addEventListener("click", (e) => e.preventDefault());
  fireEvent.click(screen.getByText("设计复盘"));
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /团队协作/ }));
  expect(open).toHaveBeenCalledOnce();
});

it("provides all direct links in an expanded area and keeps the shortcut when activity ends", () => {
  const view = render(<ActivityDetail group={team} zh />);
  expect(screen.getByRole("link", { name: /设计复盘/ })).toHaveAttribute("href", team.entries[0]!.href);
  expect(screen.getByRole("link", { name: /原型小组/ })).toHaveAttribute("href", team.entries[1]!.href);
  view.rerender(<ActivityDetail group={{ ...team, entries: [] }} zh />);
  expect(screen.queryByText("设计复盘")).toBeNull();
  expect(screen.getByText(team.empty)).toBeVisible();
  expect(screen.getByRole("link", { name: team.shortcut.label })).toHaveAttribute("href", team.shortcut.href);
});

it("shows one item per area, expands the selected area, and returns to the overview", () => {
  render(<ActivityPanel groups={[team, ai, mine]} source={source} zh showTasks />);
  expect(screen.getByRole("link", { name: /确认预算/ })).toHaveAttribute("href", "/tasks?task=budget");
  expect(screen.queryByText("原型小组")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "查看全部" }));
  expect(screen.getByRole("link", { name: /原型小组/ })).toHaveAttribute("href", team.entries[1]!.href);
  expect(screen.queryByText("确认预算")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "返回概览" }));
  expect(screen.getByText("确认预算")).toBeVisible();
  expect(screen.queryByText("原型小组")).toBeNull();
});

it("allows retry after a partial failure, keeps healthy links and prevents double refresh", () => {
  const refresh = vi.fn();
  const panel = (refreshing: boolean) => (
    <ActivityPanel groups={[team, { ...ai, incomplete: true }, mine]} source={{ ...source, refresh, refreshing }} zh showTasks />
  );
  const view = render(panel(false));
  expect(screen.getByRole("status")).toHaveTextContent("部分动态暂时无法加载");
  const retry = screen.getByRole("button", { name: "刷新动态" });
  fireEvent.click(retry);
  view.rerender(panel(true));
  expect(retry).toBeDisabled();
  fireEvent.click(retry);
  expect(refresh).toHaveBeenCalledOnce();
  expect(screen.getByRole("link", { name: /设计复盘/ })).toHaveAttribute("href", team.entries[0]!.href);
  expect(screen.getByRole("link", { name: ai.shortcut.label })).toHaveAttribute("href", ai.shortcut.href);
});
