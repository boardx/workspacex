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

it("restores a camera pin after sharing, follows the chosen source and resets zoom on handoff", () => {
  const { state, update } = setup();
  const tiles = screen.getAllByTestId("meeting-tile");
  const button = (name: string) => screen.getByRole("button", { name });
  fireEvent.click(button("固定 小林"));
  const peer = state.session.participants[1]!;
  peer.screenSharing = true;
  update();
  expect(tiles[1]).toHaveAttribute("data-primary", "true");
  state.media.sharing = true;
  update();
  const source = screen.getByLabelText("选择共享画面");
  expect(source).toHaveValue("b");
  for (let i = 0; i < 8; i++) fireEvent.click(button("放大共享画面"));
  expect(button("放大共享画面")).toBeDisabled();
  expect(screen.getByLabelText(/方向键滚动/)).toHaveAttribute("tabindex", "0");
  fireEvent.click(button("隐藏参会人画面"));
  expect(tiles[0]?.parentElement).toHaveAttribute("data-solo", "true");
  fireEvent.change(source, { target: { value: "a" } });
  expect(screen.getByText("100%")).toBeVisible();
  expect(button("缩小共享画面")).toBeDisabled();
  expect(tiles[0]?.parentElement).toHaveAttribute("data-solo", "false");
  expect(tiles[0]).toHaveAttribute("data-primary", "true");
  fireEvent.click(button("放大共享画面"));
  fireEvent.click(button("适应窗口"));
  expect(screen.queryByLabelText(/方向键滚动/)).toBeNull();
  fireEvent.click(button("固定 小林的共享画面"));
  state.media.sharing = false;
  update();
  expect(tiles[1]).toHaveAttribute("data-primary", "true");
  fireEvent.click(button("切换到宫格视图"));
  fireEvent.click(button("查看共享"));
  expect(tiles[1]).toHaveAttribute("data-primary", "true");
  peer.screenSharing = false;
  update();
  expect(tiles[0]).toHaveAttribute("data-primary", "true");
  expect(button("取消固定 小林")).toHaveAttribute("aria-pressed", "true");
});

it("supports accessible shortcuts and caption sizes without hijacking input or dialogs", () => {
  setup();
  const stage = screen.getByTestId("meeting-stage");
  const alt = (code: string, target = stage) => fireEvent.keyDown(target, { code, altKey: true });
  alt("KeyV");
  expect(screen.getByLabelText("切换到宫格视图")).toBeVisible();
  alt("KeyC");
  fireEvent.click(screen.getByLabelText("切换字幕字号，当前标准"));
  expect(screen.getByLabelText("切换字幕字号，当前大")).toBeVisible();
  alt("KeyP");
  alt("KeyC", screen.getByLabelText("搜索参会人"));
  fireEvent.click(screen.getByTestId("meeting-invite"));
  alt("KeyC");
  expect(screen.getByLabelText("切换字幕字号，当前大")).toBeInTheDocument();
});

it("filters raised, open-mic and sharing attendees, clears empty search and pins to the stage", () => {
  const { state, update } = setup();
  const peer = state.session.participants[1]!;
  peer.handRaised = true;
  peer.muted = false;
  peer.screenSharing = true;
  update();
  fireEvent.click(screen.getByTestId("meeting-members"));
  const filter = screen.getByLabelText("按参会状态筛选");
  for (const value of ["已举手", "已开麦", "共享中"]) {
    fireEvent.change(filter, { target: { value } });
    expect(screen.getByRole("heading", { name: /1 \/ 2/ })).toBeVisible();
    expect(screen.getByLabelText("固定成员 小陈")).toBeVisible();
  }
  fireEvent.change(screen.getByLabelText("搜索参会人"), { target: { value: "林" } });
  fireEvent.click(screen.getByText(/没有匹配成员/));
  fireEvent.click(screen.getByLabelText("固定成员 小林（我）"));
  expect(screen.getAllByTestId("meeting-tile")[0]).toHaveAttribute("data-primary", "true");
  expect(screen.getByLabelText("取消固定成员 小林（我）")).toHaveAttribute("aria-pressed", "true");
});
