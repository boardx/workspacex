import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MeetingSessionProvider, useMeetingSession, type MeetingWindowProps,
} from "@/components/workspace-messaging/meeting/meeting-session";
import type { MeetingCall } from "@/lib/workspace-messaging/meeting-call";
import { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";

const account = vi.hoisted(() => ({ sessionToken: "token", userId: "user", currentOrgId: "one" }));
const context = vi.hoisted(() => ({ status: "authenticated", storedOwner: "user" }));
vi.mock("@/components/session/session-provider", () => ({
  isStoredSessionOwner: (id: string) => context.storedOwner === id,
  useOptionalSession: () => ({ status: context.status, session: context.status === "authenticated" ? account : null }),
}));
vi.mock("@/lib/api-client", () => ({ apiWebSocketUrl: () => "ws://localhost" }));

const release = vi.fn();
const abandon = vi.fn();
let roomId = "room";
const subscribe = vi.fn((_notify: () => void) => vi.fn());
const nextRelease = vi.fn();
const reconnect = vi.fn(() => ({ client: {} as WorkspaceYjsClient, release: nextRelease }));
const create = vi.fn((_finish: (report?: string) => void) => ({
  call: { abandon, subscribe, snapshot: () => ({ session: { roomId } }) } as unknown as MeetingCall,
  client: {} as WorkspaceYjsClient, mirror: true, release, reconnect,
}));

function Window({ live, mini, minimize, outcome }: MeetingWindowProps) {
  return live ? <button onClick={() => minimize(true)}>{mini ? "mini" : "full"}</button> : <p>{outcome?.report}</p>;
}

function Page() {
  const session = useMeetingSession()!;
  return (
    <button onClick={() => session.roomId ? session.resume() : session.attach({ Window, token: "token", create })}>
      {session.roomId ?? "start"}
    </button>
  );
}

function tree(enter = true) {
  return <MeetingSessionProvider>{enter ? <Page /> : <p>other module</p>}</MeetingSessionProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  roomId = "room";
  context.status = "authenticated";
  context.storedOwner = "user";
  Object.assign(account, { sessionToken: "token", userId: "user", currentOrgId: "one" });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("active meeting ownership", () => {
  it("keeps the call across route unmounts and closes its lease once on finish", () => {
    const view = render(tree());
    fireEvent.click(screen.getByText("start"));
    fireEvent.click(screen.getByText("full"));
    view.rerender(tree(false));
    expect(screen.getByText("mini")).toBeVisible();
    expect(release).not.toHaveBeenCalled();
    view.rerender(tree());
    fireEvent.click(screen.getByText("room"));
    expect(screen.getByText("full")).toBeVisible();
    expect(create).toHaveBeenCalledTimes(1);
    act(() => create.mock.calls[0]![0]("report"));
    expect(screen.getByText("report")).toBeVisible();
    expect(screen.getByText("start")).toBeVisible();
    view.unmount();
    expect(release).toHaveBeenCalledTimes(1);
    expect(abandon).not.toHaveBeenCalled();
  });

  it("requires a signed-in user but no active organization for call ownership", () => {
    account.currentOrgId = "";
    roomId = "meeting-id";
    render(tree());
    fireEvent.click(screen.getByText("start"));
    expect(screen.getByText("full")).toBeVisible();
    expect(screen.getByText("meeting-id")).toBeVisible();
    expect(abandon).not.toHaveBeenCalled();
  });

  it("tracks a room alias change without unmounting the call or reopening the lobby", () => {
    render(tree());
    fireEvent.click(screen.getByText("start"));
    const full = screen.getByText("full");
    act(() => {
      roomId = "meeting-id";
      subscribe.mock.calls.at(-1)![0]();
    });
    expect(screen.getByText("meeting-id")).toBeVisible();
    expect(screen.queryByText("room")).toBeNull();
    expect(screen.getByText("full")).toBe(full);
    expect(abandon).not.toHaveBeenCalled();
  });

  it("keeps the same minimized call through loading, organization switch and token rotation", () => {
    const view = render(tree());
    fireEvent.click(screen.getByText("start"));
    fireEvent.click(screen.getByText("full"));
    const mini = screen.getByText("mini");
    context.status = "loading";
    view.rerender(tree(false));
    expect(screen.getByText("mini")).toBe(mini);
    expect(reconnect).not.toHaveBeenCalled();
    expect(abandon).not.toHaveBeenCalled();
    context.status = "authenticated";
    account.currentOrgId = "other";
    view.rerender(tree(false));
    expect(reconnect).toHaveBeenLastCalledWith("token", undefined);
    expect(release).toHaveBeenCalledTimes(1);
    account.sessionToken = "refreshed";
    account.currentOrgId = "one";
    view.rerender(tree());
    expect(reconnect).toHaveBeenLastCalledWith("refreshed", "room");
    expect(screen.getByText("mini")).toBe(mini);
    expect(abandon).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
    act(() => create.mock.calls[0]![0]("finished"));
    expect(nextRelease).toHaveBeenCalledTimes(2);
    expect(screen.getByText("finished")).toBeVisible();
  });

  it.each(["", "different"])("stops capture immediately if the loading tab has a different or unknown owner (%s)", (storedOwner) => {
    const view = render(tree());
    fireEvent.click(screen.getByText("start"));
    context.status = "loading";
    context.storedOwner = storedOwner;
    view.rerender(tree(false));
    expect(screen.queryByText("full")).toBeNull();
    expect(abandon).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
    act(() => create.mock.calls[0]![0]("late"));
    expect(screen.queryByText("late")).toBeNull();
  });

  it.each(["logout", "userId", "pagehide"] as const)("cleans up on %s, ignores late results", (key) => {
    const view = render(tree());
    fireEvent.click(screen.getByText("start"));
    if (key === "pagehide") fireEvent(window, new Event("pagehide"));
    else if (key === "logout") context.status = "anonymous";
    else account[key] = "replacement";
    view.rerender(tree(false));
    act(() => create.mock.calls[0]![0]("late"));
    expect(screen.queryByText("late")).toBeNull();
    expect(screen.queryByText("full")).toBeNull();
    view.unmount();
    expect(abandon).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("keeps one socket subscription while either timeline consumer needs the room", () => {
    const send = vi.fn();
    let open!: () => void;
    vi.stubGlobal("WebSocket", class {
      static OPEN = 1;
      readyState = 1;
      send = send;
      close() {}
      set onopen(handler: () => void) { open = handler; }
    });
    const client = new WorkspaceYjsClient("token");
    const leaveChat = client.subscribeRoom("same");
    const leaveCall = client.subscribeRoom("same");
    client.connect();
    open();
    leaveChat();
    leaveChat();
    expect(send.mock.calls.map(([frame]) => JSON.parse(frame))).toEqual([{ type: "subscribe", roomIds: ["same"] }]);
    leaveCall();
    expect(send).toHaveBeenLastCalledWith(JSON.stringify({ type: "unsubscribe", roomIds: ["same"] }));
    client.dispose();
  });
});
