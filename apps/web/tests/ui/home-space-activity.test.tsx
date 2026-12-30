import { StrictMode } from "react";
import { cleanup, act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSpaceActivity } from "@/components/home/spatial/use-space-activity";

const api = vi.hoisted(() => ({
  channels: vi.fn(),
  huddles: vi.fn(),
  runs: vi.fn(),
  approvals: vi.fn(),
  session: vi.fn(),
  edition: vi.fn(),
  stored: vi.fn(),
}));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: api.session }));
vi.mock("@/lib/edition", () => ({ useEdition: api.edition }));
vi.mock("@/lib/api-client", () => ({ getStoredSessionToken: api.stored }));
vi.mock("@/lib/workspace-messaging/api", () => ({ listChannels: api.channels, listActiveHuddles: api.huddles }));
vi.mock("@/lib/board-run-cards-api", () => ({ listBoardRunCards: api.runs }));
vi.mock("@/lib/workflow-runtime-api", () => ({ listMyWorkflowApprovals: api.approvals }));

const options = { orgId: "org", userId: "alice", team: true, ai: true, attention: true };
const sources = [api.channels, api.huddles, api.runs, api.approvals];
const empty = { status: "ready", items: [] };
function account(sessionToken = "alice-session", userId = "alice", currentOrgId = "org", orgRole = "member") {
  api.stored.mockReturnValue(sessionToken);
  api.session.mockReturnValue({
    status: "authenticated",
    session: { sessionToken, userId, currentOrgId },
    identity: { org: { id: currentOrgId }, orgRole },
  });
}

beforeEach(() => {
  account();
  api.edition.mockReturnValue("cloud");
  api.channels.mockResolvedValue({ items: [{ roomId: "room" }] });
  api.huddles.mockResolvedValue({ items: [{ huddleId: "meeting" }] });
  api.runs.mockResolvedValue({ cards: [{ instanceId: "run" }] });
  api.approvals.mockResolvedValue({ items: [{ instanceId: "approval" }] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it("loads each enabled source once under StrictMode and degrades independently", async () => {
  api.runs.mockRejectedValue(new Error("runs unavailable"));
  const { result } = renderHook(() => useSpaceActivity(options), { wrapper: StrictMode });
  expect(result.current.updatedAt).toBeNull();
  await waitFor(() => expect(result.current.refreshing).toBe(false));
  expect(result.current).toMatchObject({
    channels: { status: "ready", items: [{ roomId: "room" }] },
    huddles: { status: "ready", items: [{ huddleId: "meeting" }] },
    runs: { status: "error" },
    approvals: { status: "ready", items: [{ instanceId: "approval" }] },
    updatedAt: expect.any(Number),
  });
  for (const source of sources) expect(source).toHaveBeenCalledTimes(1);
});

it("does not load or disclose disabled sections, including when access is withdrawn", async () => {
  const { result, rerender } = renderHook(useSpaceActivity, { initialProps: { ...options, team: false, ai: false } });
  await waitFor(() => expect(result.current.refreshing).toBe(false));
  expect(api.approvals).toHaveBeenCalledTimes(1);
  for (const source of sources.slice(0, 3)) expect(source).not.toHaveBeenCalled();
  rerender({ ...options, attention: false });
  expect(result.current.approvals).toEqual(empty);
  await waitFor(() => expect(result.current.refreshing).toBe(false));
  rerender({ ...options, team: false, ai: false, attention: false });
  expect(result.current).toMatchObject({
    channels: empty,
    huddles: empty,
    runs: empty,
    approvals: empty,
    updatedAt: null,
    refreshing: false,
  });
  act(() => result.current.refresh());
  await vi.dynamicImportSettled();
  for (const source of sources) expect(source).toHaveBeenCalledTimes(1);
});

it.each(["anonymous", "local", "guest-local-offline", "preview-token", "local-offline", "other-org", "other-user"])(
  "skips remote activity for %s",
  async (kind) => {
    if (kind === "anonymous") api.session.mockReturnValue(null);
    else if (kind === "local") api.edition.mockReturnValue("local");
    else if (kind === "other-org") account("token", "alice", "elsewhere");
    else if (kind === "other-user") account("token", "bob");
    else account(kind);
    const { result } = renderHook(() => useSpaceActivity(options));
    act(() => result.current.refresh());
    await vi.dynamicImportSettled();
    expect(result.current).toMatchObject({
      channels: empty,
      huddles: empty,
      runs: empty,
      approvals: empty,
      updatedAt: null,
      refreshing: false,
    });
    for (const source of sources) expect(source).not.toHaveBeenCalled();
  },
);

it("clears rows synchronously on identity changes and discards late responses", async () => {
  let finish!: (response: unknown) => void;
  api.huddles.mockReturnValueOnce(new Promise(() => {}));
  api.runs.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { result, rerender } = renderHook(useSpaceActivity, { initialProps: options });
  await waitFor(() => expect(result.current.channels.status).toBe("ready"));
  const signal = api.huddles.mock.calls[0]![1] as AbortSignal;
  account("bob-session", "bob");
  const next = { ...options, userId: "bob" };
  rerender(next);
  expect(result.current.channels.status).toBe("loading");
  expect(signal.aborted).toBe(true);
  expect(result.current.updatedAt).toBeNull();
  await waitFor(() => expect(result.current.refreshing).toBe(false));
  await act(async () => finish({ cards: [{ instanceId: "late" }] }));
  expect(result.current.runs).toEqual({ status: "ready", items: [{ instanceId: "run" }] });
  account("bob-session", "bob", "org", "guest");
  rerender(next);
  expect(result.current.runs.status).toBe("loading");
  await waitFor(() => expect(result.current.refreshing).toBe(false));
  account("new-session", "bob", "org", "guest");
  rerender(next);
  expect(result.current.runs.status).toBe("loading");
});

it("retains rows while refreshing, coalesces duplicate refreshes and removes unavailable data", async () => {
  const { result } = renderHook(() => useSpaceActivity(options));
  await waitFor(() => expect(result.current.refreshing).toBe(false));
  api.channels.mockRejectedValueOnce(new Error("membership revoked"));
  act(() => {
    result.current.refresh();
    result.current.refresh();
  });
  expect(result.current.refreshing).toBe(true);
  expect(result.current.channels).toEqual({ status: "ready", items: [{ roomId: "room" }] });
  await waitFor(() => expect(result.current.refreshing).toBe(false));
  expect(result.current.channels.status).toBe("error");
  for (const source of sources) expect(source).toHaveBeenCalledTimes(2);
});

it("refreshes at 60s only when visible, refreshes on return and cleans up timers", async () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const first = vi.fn();
  const second = vi.fn();
  const { result, rerender, unmount } = renderHook(useSpaceActivity, {
    initialProps: { ...options, onRefresh: first },
  });
  const tick = async (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
      await vi.dynamicImportSettled();
    });
  await tick(59999);
  rerender({ ...options, onRefresh: second });
  expect(first).not.toHaveBeenCalled();
  expect(api.runs).toHaveBeenCalledTimes(1);
  await tick(1);
  expect(api.runs).toHaveBeenCalledTimes(2);
  hidden.mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  await tick(120000);
  expect(api.runs).toHaveBeenCalledTimes(2);
  expect(second).toHaveBeenCalledTimes(1);
  hidden.mockReturnValue(false);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await tick(1);
  expect(api.runs).toHaveBeenCalledTimes(3);
  expect(second).toHaveBeenCalledTimes(2);
  act(() => result.current.refresh());
  await tick(1);
  expect(second).toHaveBeenCalledTimes(3);
  unmount();
  await tick(120000);
  expect(api.runs).toHaveBeenCalledTimes(4);
  expect(second).toHaveBeenCalledTimes(3);
});
