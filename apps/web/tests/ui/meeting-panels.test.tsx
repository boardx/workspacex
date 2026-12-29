import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Panels, type Tab } from "@/components/workspace-messaging/meeting/panels";
import { useLiveCaptions, type LiveCaption } from "@/components/workspace-messaging/meeting/use-live-captions";
import type { CallState } from "@/lib/workspace-messaging/meeting-call";
import type { WorkspaceMessagingEvent, WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";

const api = vi.hoisted(() => ({ listRoomMessages: vi.fn(), sendRoomMessage: vi.fn() }));
vi.mock("@/lib/workspace-messaging/api", () => api);
afterEach(() => {
  vi.resetAllMocks();
});

function meeting(): CallState {
  const startedAt = new Date().toISOString();
  return {
    session: {
      huddleId: "meeting", roomId: "channel", roomName: "项目组", title: "例会", startedAt,
      active: true, mode: "video", theme: "warm_studio", startedByUserId: "a",
      participants: ["a", "b"].map((userId, seatIndex) => ({
        userId, seatIndex, displayName: userId === "a" ? "小林" : "小陈", joinedAt: startedAt,
        muted: false, cameraOn: true, handRaised: userId === "b", record: true,
        color: "blue", screenSharing: false, speaking: false,
      })),
    },
    media: { local: {} as MediaStream, remote: new Map(), mic: true, cam: true, sharing: false, error: null },
    record: true, listening: true, interim: "", segments: [], notice: "", asrError: "",
    unsaved: 0, busy: false, closing: false, ended: false,
  };
}

function panel(tab: Tab, state = meeting(), live: LiveCaption[] = []) {
  return (
    <Panels state={state} live={live} tab={tab} token="token" selfId="a" consent={null}
      invite={vi.fn()} select={vi.fn()} />
  );
}

it("shows a muted hypothesis only as pending and keeps it out of notes and search results", () => {
  const state = meeting();
  state.media.mic = false;
  state.listening = false;
  state.confirming = { text: "我来跟进" };
  const view = render(panel("转录", state));
  expect(screen.getByText("正在确认上一段")).toBeVisible();
  expect(screen.getByText("定稿 0 条")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "搜索转录" }));
  fireEvent.change(screen.getByLabelText("搜索发言"), { target: { value: "跟进" } });
  expect(screen.getByText("未找到匹配的定稿")).toBeVisible();
  expect(screen.queryByText("我来跟进")).not.toBeInTheDocument();
  view.rerender(panel("纪要", state));
  expect(screen.getByText("下一段发言定稿后自动更新")).toBeVisible();
  expect(screen.queryByText("我来跟进")).not.toBeInTheDocument();
});

it("keeps a peer's partial readable when my ASR fails and counts it separately", () => {
  const state = meeting();
  state.asrError = "额度不足";
  state.listening = false;
  render(panel("转录", state, [{ name: "小陈", userId: "b", text: "需求分析", updated: Date.now() }]));
  expect(screen.getByRole("status")).toHaveTextContent("我的转录异常");
  expect(screen.getByText("定稿 0 条 · 识别中 1 条")).toBeVisible();
  expect(screen.getByTestId("remote-caption")).toHaveTextContent("需求分析");
});

it("does not revive a muted peer's draft and never broadcasts local confirmation text", () => {
  let dispatch!: (event: WorkspaceMessagingEvent) => void;
  const sendHuddleSignal = vi.fn();
  const client = {
    onEvent: (listener: typeof dispatch) => { dispatch = listener; return vi.fn(); },
    sendHuddleSignal,
  } as unknown as WorkspaceYjsClient;
  const state = meeting();
  state.confirming = { text: "本地收尾" };
  const { result, rerender } = renderHook(
    (s) => useLiveCaptions(client, s, "a", Date.now()),
    { initialProps: state },
  );
  const speak = () => act(() => dispatch({
    type: "huddle-signal", roomId: "channel", fromUserId: "b", signalType: "media",
    payload: { meetingId: "meeting", action: "caption", text: "旧字幕" },
  }));
  speak();
  expect(result.current).toHaveLength(1);
  const muted = {
    ...state,
    session: {
      ...state.session,
      participants: state.session.participants.map((p) => ({ ...p, muted: p.userId === "b" })),
    },
  };
  rerender(muted);
  speak();
  rerender(state);
  expect(result.current).toHaveLength(0);
  expect(sendHuddleSignal).not.toHaveBeenCalled();
});

it("groups each name with its device and hand status and places raised hands first", () => {
  const state = meeting();
  state.session.participants[1]!.muted = true;
  render(panel("成员", state));
  expect(screen.getByRole("status")).toHaveTextContent("已举手 1 人 · 小陈");
  const rows = screen.getAllByRole("group");
  expect(rows[0]).toHaveAccessibleName(/小陈.*已举手.*已静音.*摄像头已开/);
  expect(rows[1]).toHaveAccessibleName(/小林（我）.*主持人.*麦克风已开/);
});

it("names the original chat audience and lets a failed load recover to the empty state", async () => {
  api.listRoomMessages.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ items: [] });
  render(panel("聊天"));
  expect(screen.getByText("正在同步会话消息…")).toBeVisible();
  expect(screen.getByRole("textbox", { name: "发送到 项目组" })).toBeVisible();
  expect(screen.getByText(/包括未参会的成员/)).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: "重试" }));
  expect(await screen.findByText("这个会话还没有消息")).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("jumps from a decision to the exact finalized speaker segment", () => {
  const state = meeting();
  state.segments = ["a", "b"].map((userId, i) => ({
    userId, segmentId: "1", displayName: userId === "a" ? "小林" : "小陈",
    sequence: i + 1, text: "决定今天提交。", startMs: i * 1000, endMs: i * 1000 + 800,
  }));
  const view = render(panel("纪要", state));
  fireEvent.click(screen.getAllByRole("button", { name: /定位原文.*小陈/ })[0]!);
  view.rerender(panel("转录", state));
  const lines = screen.getByTestId("meeting-transcript").querySelectorAll("article");
  expect(lines[0]).not.toHaveAttribute("data-cited", "true");
  expect(lines[1]).toHaveAttribute("data-cited", "true");
});
