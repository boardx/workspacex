import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MeetingSessionProvider, useMeetingSession, type MeetingWindowProps,
} from "@/components/workspace-messaging/meeting/meeting-session";
import type { MeetingCall } from "@/lib/workspace-messaging/meeting-call";
import { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";

const account = vi.hoisted(() => ({ sessionToken: "token", userId: "user", currentOrgId: "one" }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ session: account }) }));
vi.mock("@/lib/api-client", () => ({ apiWebSocketUrl: () => "ws://localhost" }));

const release = vi.fn();
const abandon = vi.fn();
const create = vi.fn((_finish: (report?: string) => void) => ({
  call: { abandon, snapshot: () => ({ session: { roomId: "room" } }) } as unknown as MeetingCall,
  client: {} as WorkspaceYjsClient, mirror: true, release,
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

  it.each(["sessionToken", "userId", "currentOrgId", "pagehide"] as const)("cleans up on %s, ignores late results", (key) => {
    const view = render(tree());
    fireEvent.click(screen.getByText("start"));
    if (key === "pagehide") fireEvent(window, new Event("pagehide"));
    else account[key] = "replacement";
    view.rerender(tree(false));
    act(() => create.mock.calls[0]![0]("late"));
    expect(screen.queryByText("late")).toBeNull();
    expect(screen.queryByText("full")).toBeNull();
    view.unmount();
    expect(abandon).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("keeps one socket subscription while either the timeline or meeting needs the room", () => {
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
