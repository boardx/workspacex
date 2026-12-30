import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TasksPage from "@/app/tasks/page";
import { taskFocusHref } from "@/lib/task-focus-href";

const api = vi.hoisted(() => ({
  user: "me",
  listProjects: vi.fn(),
  getMyToday: vi.fn(),
  listTasks: vi.fn(),
  changeTaskStatus: vi.fn(),
  createTask: vi.fn(),
}));

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ status: "authenticated", session: { userId: api.user, currentOrgId: "org" } }),
}));
vi.mock("@/components/shell/app-shell", () => ({ AppShell: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/lib/live-projects", () => ({ listProjects: api.listProjects }));
vi.mock("@/lib/live-tasks", () => api);

const id = 'review #2/&?"+';
const card = { id, title: "审核活动计划", status: "review", ownerUserId: "me" };
const today = {
  sections: { awaiting_my_judgment: [card], my_push_today: [], ai_running_for_me: [], waiting_on_others: [] },
  summary: { sampleSufficient: false, aiCompletedCount: 0 },
};
const scroll = vi.fn();
const original = HTMLElement.prototype.scrollIntoView;

beforeEach(() => {
  api.user = "me";
  api.listProjects.mockResolvedValue([{ id: "p", kind: "workshop" }]);
  api.getMyToday.mockResolvedValue(today);
  api.listTasks.mockResolvedValue({ cards: [] });
  HTMLElement.prototype.scrollIntoView = scroll;
});

afterEach(() => {
  cleanup();
  HTMLElement.prototype.scrollIntoView = original;
  vi.resetAllMocks();
});

describe("home links to the live task board", () => {
  it("focuses the requested card once without invoking any action until the user chooses it", async () => {
    const href = new URL(taskFocusHref(id), "https://example.org");
    expect(href.pathname).toBe("/tasks");
    expect([...href.searchParams]).toEqual([["task", id]]);
    render(<TasksPage searchParams={Object.fromEntries(href.searchParams)} />);
    const target = await screen.findByRole("article", { name: card.title });
    // Focus is applied by the board effect after the card has mounted.
    await waitFor(() => expect(target).toHaveFocus());
    expect(scroll).toHaveBeenCalledWith({ block: "center" });
    expect(api.changeTaskStatus).not.toHaveBeenCalled();
    expect(api.createTask).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("tasks-live-advance-" + id));
    expect(api.changeTaskStatus).toHaveBeenCalledWith(id, "done");
    await waitFor(() => expect(api.listTasks).toHaveBeenCalledTimes(2));
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("waits for other tasks before deciding a link is unavailable", async () => {
    let resolve!: (value: unknown) => void;
    api.listTasks.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    render(<TasksPage searchParams={{ task: "later" }} />);
    await screen.findByText(card.title);
    expect(screen.queryByText(/找不到这项任务/)).toBeNull();
    expect(scroll).not.toHaveBeenCalled();
    await act(async () => resolve({ cards: [{ ...card, id: "later", title: "更新合同" }] }));
    await waitFor(() => expect(screen.getByRole("article", { name: "更新合同" })).toHaveFocus());
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("does not disclose missing or inaccessible task data or request it by id", async () => {
    api.listTasks.mockResolvedValue({ cards: [{ ...card, id: "other", title: "对方任务", ownerUserId: "someone" }] });
    render(<TasksPage searchParams={{ task: "other" }} />);
    expect(await screen.findByText(/找不到这项任务/)).toBeVisible();
    expect(screen.queryByText("对方任务")).toBeNull();
    expect(screen.getByText(card.title)).toBeVisible();
    expect(api.getMyToday).toHaveBeenCalledWith("p");
    expect(api.listTasks).toHaveBeenCalledWith("p");
    expect(scroll).not.toHaveBeenCalled();
  });

  it("discards late task results if the account changes", async () => {
    let resolve!: (value: unknown) => void;
    api.getMyToday.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    const view = render(<TasksPage searchParams={{ task: id }} />);
    await waitFor(() => expect(api.getMyToday).toHaveBeenCalledTimes(1));
    api.user = "other";
    api.listProjects.mockResolvedValue([]);
    view.rerender(<TasksPage searchParams={{ task: id }} />);
    await screen.findByTestId("tasks-live-no-project");
    await act(async () => resolve(today));
    expect(screen.queryByText(card.title)).toBeNull();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("restores focus when navigating back from an unavailable task in the same board", async () => {
    const view = render(<TasksPage searchParams={{ task: id }} />);
    const target = await screen.findByRole("article", { name: card.title });
    await waitFor(() => expect(target).toHaveFocus());
    view.rerender(<TasksPage searchParams={{ task: "missing" }} />);
    expect(await screen.findByText(/找不到这项任务/)).toBeVisible();
    screen.getByTestId("tasks-new-task-live").focus();
    view.rerender(<TasksPage searchParams={{ task: id }} />);
    await waitFor(() => expect(target).toHaveFocus());
    expect(scroll).toHaveBeenCalledTimes(2);
    expect(api.getMyToday).toHaveBeenCalledTimes(1);
  });

  it("preserves normal board access for blank and ambiguous parameters", async () => {
    expect(taskFocusHref(" ")).toBe("/tasks");
    render(<TasksPage searchParams={{ task: [id, "another"] }} />);
    await screen.findByText(card.title);
    expect(scroll).not.toHaveBeenCalled();
    expect(screen.queryByText(/找不到这项任务/)).toBeNull();
  });
});
