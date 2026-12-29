import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Stage } from "@/components/workspace-messaging/meeting/stage";
import { meetingCode } from "@/components/workspace-messaging/meeting/meeting-code";
import { type MeetingCall, type CallState } from "@/lib/workspace-messaging/meeting-call";
import type { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function setup() {
  const startedAt = new Date().toISOString();
  const state: CallState = {
    session: {
      huddleId: "meeting", planId: "original", roomId: "channel", roomName: "项目组", title: "例会", startedAt,
      active: true, mode: "video", theme: "warm_studio", startedByUserId: "a",
      participants: ["a", "b"].map((userId, seatIndex) => ({
        userId, seatIndex, displayName: userId === "a" ? "小林" : "小陈", joinedAt: startedAt,
        muted: true, cameraOn: false, handRaised: false, record: false,
        color: "blue", screenSharing: false, speaking: false,
      })),
    },
    media: {
      local: { getVideoTracks: () => [], getAudioTracks: () => [] } as unknown as MediaStream,
      remote: new Map(), mic: false, cam: false, sharing: false, error: null,
    },
    record: false, listening: false, interim: "", segments: [], notice: "", asrError: "",
    unsaved: 0, busy: false, closing: false, ended: false,
  };
  const client = { onEvent: () => vi.fn() } as unknown as WorkspaceYjsClient;
  const call = {
    media: {}, selfId: "a", subscribe: () => vi.fn(), snapshot: () => state,
  } as unknown as MeetingCall;
  const view = () => (
    <Stage call={call} client={client} connected token="token" abandon={vi.fn()}
      mirror mini={false} minimize={vi.fn()} />
  );
  const { rerender } = render(view());
  return { state, update: () => rerender(view()) };
}

it("keeps the scheduled meeting number while the invitation URL targets the active session", async () => {
  const copy = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText: copy } });
  setup();
  fireEvent.click(screen.getByTestId("meeting-invite"));
  expect(screen.getByLabelText("会议链接").getAttribute("value")).toContain("meeting=meeting");
  fireEvent.click(screen.getByTestId("meeting-copy-code"));
  expect(await screen.findByText("已复制")).toBeVisible();
  expect(copy).toHaveBeenCalledWith(meetingCode("original"));
  expect(copy).not.toHaveBeenCalledWith(meetingCode("meeting"));
});

it("keeps peers mounted while sharing and warns before camera resumes", () => {
  const { state, update } = setup();
  const tiles = screen.getAllByTestId("meeting-tile");
  state.media.sharing = true;
  state.media.cam = true;
  update();
  expect(tiles[0]).toHaveAttribute("data-primary", "true");
  expect(tiles[1]).toBeVisible();
  expect(screen.getByTestId("meeting-sharing")).toHaveTextContent("摄像头已暂停，停止共享后恢复");
  expect(screen.getByTestId("meeting-transcript")).not.toBeVisible();
  fireEvent.click(screen.getByTestId("meeting-record"));
  expect(screen.getByTestId("meeting-transcript")).toBeVisible();
  state.media.sharing = false;
  update();
  expect(screen.queryByTestId("meeting-sharing")).toBeNull();
  expect(screen.getAllByTestId("meeting-tile")[1]).toBe(tiles[1]);
  expect(screen.getByTestId("meeting-transcript")).toBeVisible();
});
