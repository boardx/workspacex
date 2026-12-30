import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import HomePage from "@/app/home/page";
import { RailNotifications } from "@/components/shell/rail-notifications";
import { useHomeNotifications } from "@/lib/notifications/home-notifications";

const api = vi.hoisted(() => ({
  session: vi.fn(), edition: vi.fn(), stored: vi.fn(), request: vi.fn(), list: vi.fn(),
  acquire: vi.fn(), chime: vi.fn(), release: vi.fn(), off: vi.fn(), mount: vi.fn(),
}));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: api.session }));
vi.mock("@/lib/edition", () => ({ useEdition: api.edition }));
vi.mock("@/lib/api-client", () => ({ getStoredSessionToken: api.stored, apiRequest: api.request }));
vi.mock("@/lib/workspace-messaging/yjs-client", () => ({ acquireWorkspaceYjsClient: api.acquire }));
vi.mock("@/lib/workspace-messaging/audio-cues", () => ({ playNotificationChime: api.chime }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/shell/app-shell", () => ({ AppShell: Shell }));
vi.mock("@/components/shell/language-switcher", () => ({ LanguageSwitcher: () => null }));
vi.mock("@/components/home/home-screen", () => ({
  HomeScreen: () => <><Reader name="room" /><Reader name="board" /></>,
}));
vi.mock("@/components/home/spatial/SpatialHome", () => ({ SpatialHome: () => null }));

const date = "2026-09-08T00:00:00.000Z";
function notice(id: number, kind = "task", actionable = true, readAt: string | null = null) {
  return {
    id: "00000000-0000-4000-8000-00000000000" + id, kind, title: "Private", body: "Private",
    threadId: null, actionable, createdAt: date, readAt,
  };
}
function account(userId = "alice", currentOrgId = "first", sessionToken = "session", identityOrg = currentOrgId) {
  api.stored.mockReturnValue(sessionToken);
  api.session.mockReturnValue({
    status: "authenticated", session: { sessionToken, userId, currentOrgId }, identity: { org: { id: identityOrg } },
  });
}

function Reader({ name }: { name: string }) {
  const summary = useHomeNotifications();
  return <button data-testid={name} onClick={summary?.refresh}>{JSON.stringify(summary)}</button>;
}
function Shell({ children }: { children: React.ReactNode }) {
  React.useEffect(() => { api.mount(); }, []);
  return <><RailNotifications />{children}</>;
}
const page = () => <HomePage searchParams={{}} />;
const read = (name = "room") => JSON.parse(screen.getByTestId(name).textContent!);
let push: (event: { type: string; kind: string }) => void;

beforeEach(() => {
  account();
  api.edition.mockReturnValue("cloud");
  vi.stubGlobal("WebSocket", class {});
  api.acquire.mockReturnValue({
    release: api.release,
    client: { onEvent: (callback: typeof push) => { push = callback; return api.off; } },
  });
  api.list.mockResolvedValue({
    notifications: [notice(1), notice(2, "mention"), notice(3), notice(4, "task", false), notice(5, "task", true, date)],
    unreadCount: 85,
  });
  api.request.mockImplementation(async (path: string) => {
    if (path === "/notifications") return api.list();
    if (path === "/notifications/read") return { read: 85 };
    if (path === "/notifications/preferences") return {
      mutedKinds: ["mention"], snoozedUntilById: { [notice(3).id]: new Date(Date.now() + 60_000).toISOString() },
    };
    if (path === "/schedule-notifications") return { notifications: [] };
    throw new Error(path);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetAllMocks();
});

it("shares one center, poll and sound across readers without sharing text or remounting the shell", async () => {
  vi.useFakeTimers();
  const view = render(page());
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(read()).toEqual({ unreadCount: 85, pendingCount: 1, failed: false, loading: false });
  expect(read("board")).toEqual(read());
  expect(api.list).toHaveBeenCalledTimes(1);
  expect(api.request.mock.calls.filter(([path]) => path === "/notifications/preferences")).toHaveLength(1);
  expect(api.acquire).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
  expect(api.list).toHaveBeenCalledTimes(2);
  await act(async () => { push({ type: "notification-pushed", kind: "message" }); });
  expect(api.chime).toHaveBeenCalledTimes(1);
  expect(api.list).toHaveBeenCalledTimes(3);
  api.list.mockResolvedValueOnce({ notifications: [], unreadCount: 0 });
  await act(async () => { fireEvent.click(screen.getByTestId("room")); });
  expect(api.list).toHaveBeenCalledTimes(4);
  expect(read("board")).toEqual({ unreadCount: 0, pendingCount: 0, failed: false, loading: false });
  expect(api.mount).toHaveBeenCalledTimes(1);
  expect(api.request.mock.calls.every(([, opts]) => !opts.method || opts.method === "GET")).toBe(true);
  view.unmount();
  expect(api.off).toHaveBeenCalledTimes(1);
  expect(api.release).toHaveBeenCalledTimes(1);
});

it("reflects mark-all-read from the actual rail without reloading the page or refetching", async () => {
  render(page());
  await waitFor(() => expect(read()?.pendingCount).toBe(1));
  fireEvent.click(screen.getByTestId("task-notifications-trigger"));
  fireEvent.click(screen.getByTestId("notifications-mark-all-read-header"));
  await waitFor(() => expect(read()).toEqual({ unreadCount: 0, pendingCount: 0, loading: false, failed: false }));
  expect(api.list).toHaveBeenCalledTimes(1);
  expect(api.mount).toHaveBeenCalledTimes(1);
});

it("hides old counts on failure and recovers through the existing refresh", async () => {
  render(page());
  await waitFor(() => expect(read()?.pendingCount).toBe(1));
  api.list.mockRejectedValueOnce(new Error("unavailable"));
  fireEvent.click(screen.getByTestId("room"));
  await waitFor(() => expect(read()).toEqual({ unreadCount: 0, pendingCount: 0, failed: true, loading: false }));
  fireEvent.click(screen.getByTestId("board"));
  await waitFor(() => expect(read()?.pendingCount).toBe(1));
});

it("invalidates the old org synchronously even with the same token, and ignores a late response after switching user", async () => {
  const view = render(page());
  await waitFor(() => expect(read()?.pendingCount).toBe(1));
  let resolve!: (data: unknown) => void;
  api.list.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  account("alice", "second");
  view.rerender(page());
  expect(read()).toEqual({ unreadCount: 0, pendingCount: 0, failed: false, loading: true });
  expect(api.release).toHaveBeenCalledTimes(1);
  account("bob", "second", "next-session");
  api.list.mockResolvedValueOnce({ notifications: [], unreadCount: 0 });
  view.rerender(page());
  await waitFor(() => expect(read()?.loading).toBe(false));
  await act(async () => { resolve({ notifications: [notice(1)], unreadCount: 17 }); });
  expect(read()).toEqual({ unreadCount: 0, pendingCount: 0, failed: false, loading: false });
  expect(api.mount).toHaveBeenCalledTimes(1);
  api.session.mockReturnValue(null);
  view.rerender(page());
  expect(read()).toBeNull();
  expect(api.release).toHaveBeenCalledTimes(3);
});

it("does not request or subscribe when the home is offline, previewing, signed out or between sessions", () => {
  const view = render(<HomePage searchParams={{ experience: "spatial" }} />);
  expect(screen.queryByTestId("task-notifications-trigger")).toBeNull();
  view.rerender(<HomePage searchParams={{ as: "facilitator" }} />);
  expect(read()).toBeNull();
  api.edition.mockReturnValue("local");
  view.rerender(page());
  api.edition.mockReturnValue("cloud");
  for (const token of ["local-account", "guest-local-offline", "preview-token", ""]) {
    account("alice", "first", token);
    view.rerender(page());
  }
  account("alice", "first", "session", "switching");
  view.rerender(page());
  account();
  api.stored.mockReturnValue("changed");
  view.rerender(page());
  api.session.mockReturnValue({ status: "anonymous", session: null });
  view.rerender(page());
  expect(read()).toBeNull();
  expect(api.request).not.toHaveBeenCalled();
  expect(api.acquire).not.toHaveBeenCalled();
});
