import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceMessagingEvent } from "@repo/contracts/workspace-messaging";
import { ApiError } from "@/lib/api-client";
import { RailNotifications } from "@/components/shell/rail-notifications";
import { Meetings } from "@/components/workspace-messaging/meeting/meetings";

const mocks = vi.hoisted(() => ({
  request: vi.fn(), push: vi.fn(), subscribe: vi.fn(), list: vi.fn(), join: vi.fn(), preview: vi.fn(),
}));
vi.mock("@/lib/api-client", async (original) => ({
  ...await original<typeof import("@/lib/api-client")>(), apiRequest: mocks.request,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({ session: { sessionToken: "token" } }),
}));
vi.mock("@/components/shell/edition-switch", () => ({ EditionSwitch: () => null }));
vi.mock("@/lib/workspace-messaging/yjs-client", () => ({
  acquireWorkspaceYjsClient: () => ({ client: { onEvent: mocks.subscribe }, release: () => {} }),
}));
vi.mock("@/lib/workspace-messaging/audio-cues", () => ({ playNotificationChime: vi.fn() }));
vi.mock("@/lib/workspace-messaging/api", () => ({ listActiveHuddles: mocks.list }));
vi.mock("@/lib/workspace-messaging/meeting-api", () => ({
  joinMeeting: mocks.join, previewInstantMeeting: mocks.preview, listMeetings: async () => [],
}));
vi.mock("@/lib/workspace-messaging/meeting-call", () => ({ MeetingCall: vi.fn() }));
vi.mock("@/components/workspace-messaging/meeting/report", () => ({ History: () => null, Report: () => null }));
vi.mock("@/components/workspace-messaging/meeting/stage", () => ({ Stage: () => null }));

const roomId = "a0000000-0000-4000-8000-000000000001";
const huddleId = "b0000000-0000-4000-8000-000000000002";
const url = `/workspace/messages?room=${roomId}&meeting=${huddleId}`;
const invite = { roomId, huddleId, kind: "huddle", title: "周会邀请" };
const session = { roomId, huddleId, mode: "video", title: "项目周会", participants: [], active: true, meeting: true };
const props = {
  token: "token", selfId: "bob", name: "Bob", local: false, connected: false, client: null, blocked: false,
  selectLinkedRoom: vi.fn(), joinSpatial: vi.fn(), onRoom: vi.fn(), onShared: vi.fn(), beforeJoin: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/workspace/messages");
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  // jsdom lacks the native dialog methods used by the actual lobby.
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  mocks.request.mockImplementation(async (path: string) => path === "/notifications" ? {
    notifications: [{
      ...invite, id: "c0000000-0000-4000-8000-000000000003", body: "加入会议", threadId: null,
      actionable: true, createdAt: "2026-12-19T00:00:00.000Z", readAt: null,
    }], unreadCount: 1,
  } : { notifications: [] });
  mocks.list.mockResolvedValue({ items: [session] });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("meeting notification destinations", () => {
  it.each(["toast", "list"])("opens the exact invitation preview on the same page from the %s", async (source) => {
    render(<RailNotifications />);
    const view = render(<Meetings {...props} />);
    if (source === "toast") {
      const receive = mocks.subscribe.mock.calls[0]![0] as (event: WorkspaceMessagingEvent) => void;
      await act(async () => receive({ type: "notification-pushed", ...invite }));
      fireEvent.click(within(await screen.findByTestId("notification-live-toast")).getAllByRole("button")[0]!);
    } else {
      fireEvent.click(screen.getByTestId("task-notifications-trigger"));
      fireEvent.click(await screen.findByText(invite.title));
    }
    expect(mocks.push).toHaveBeenCalledWith(url);
    window.history.pushState(null, "", url);
    view.rerender(<Meetings {...props} />);
    expect(await screen.findByTestId("join-meeting")).toBeInTheDocument();
    expect(props.selectLinkedRoom).toHaveBeenCalledWith(roomId);
    expect(mocks.join).not.toHaveBeenCalled();
    expect(props.joinSpatial).not.toHaveBeenCalled();
  });

  it("rejects a stale invitation when a second meeting occupies the same room", async () => {
    mocks.list.mockResolvedValue({ items: [{ ...session, huddleId: "replacement" }] });
    mocks.preview.mockRejectedValue(new ApiError(404, "ROOM_NOT_FOUND", {}));
    window.history.replaceState(null, "", url);
    render(<Meetings {...props} />);
    expect(await screen.findByText(/会议已结束/)).toBeInTheDocument();
    expect(mocks.preview).toHaveBeenCalledWith("token", huddleId, expect.any(AbortSignal));
    expect(props.selectLinkedRoom).not.toHaveBeenCalled();
    expect(screen.queryByTestId("join-meeting")).toBeNull();
    expect(mocks.join).not.toHaveBeenCalled();
    expect(props.joinSpatial).not.toHaveBeenCalled();
  });

  it("only navigates to the room for old unbound links", async () => {
    window.history.replaceState(null, "", `/workspace/messages?room=${roomId}&huddle=1`);
    render(<Meetings {...props} />);
    await waitFor(() => expect(props.selectLinkedRoom).toHaveBeenCalledWith(roomId));
    expect(mocks.list).not.toHaveBeenCalled();
    expect(props.joinSpatial).not.toHaveBeenCalled();
    expect(mocks.join).not.toHaveBeenCalled();
  });

  it("requires a click for a matching spatial session and preserves its identity", async () => {
    const spatial = { ...session, mode: "3d", meeting: undefined };
    mocks.list.mockResolvedValue({ items: [spatial] });
    window.history.replaceState(null, "", url);
    render(<Meetings {...props} />);
    const button = await screen.findByRole("button", { name: "加入会议" });
    expect(props.joinSpatial).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(props.joinSpatial).toHaveBeenCalledWith(spatial));
  });
});
