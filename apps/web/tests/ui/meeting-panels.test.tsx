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

function captionCall(state: CallState) {
  let dispatch!: (event: WorkspaceMessagingEvent) => void;
  const sendHuddleSignal = vi.fn();
  const client = {
    onEvent: (listener: typeof dispatch) => { dispatch = listener; return vi.fn(); },
    sendHuddleSignal,
  } as unknown as WorkspaceYjsClient;
  const view = renderHook(
    (s) => useLiveCaptions(client, s, "a", Date.now()),
    { initialProps: state },
  );
  const speak = (text: string, revision: number, fromUserId = "b", joinedAt = state.session.startedAt) =>
    act(() => dispatch({
      type: "huddle-signal", roomId: "channel", fromUserId, signalType: "media",
      payload: { meetingId: "meeting", action: "caption", text, revision, joinedAt },
    }));
  return { ...view, speak, sendHuddleSignal };
}

it("protects corrected captions and withdrawals from delayed drafts", () => {
  const f = captionCall(meeting());
  f.speak("确认上线", 3);
  f.speak("确实上线", 2);
  expect(f.result.current[0]?.text).toBe("确认上线");
  f.speak("", 4);
  f.speak("确认上线", 3);
  expect(f.result.current).toHaveLength(0);
});

it("rejects captions from a previous attendance and hides drafts during hangup", () => {
  const state = meeting();
  const f = captionCall(state);
  f.speak("旧连接", 500, "b", "2020-01-01T00:00:00.000Z");
  expect(f.result.current).toHaveLength(0);
  f.speak("本次参会", 1);
  expect(f.result.current[0]?.text).toBe("本次参会");
  f.rerender({ ...state, closing: true });
  f.speak("迟到的字幕", 2);
  expect(f.result.current).toHaveLength(0);
});

it("keeps the latest speaker on stage while another draft is refreshed", () => {
  const state = meeting();
  state.session.participants.push({ ...state.session.participants[1]!, userId: "c", displayName: "小吴" });
  const f = captionCall(state);
  f.speak("第一位", 1);
  f.speak("第二位", 1, "c");
  f.speak("第一位", 2);
  expect(f.result.current.at(-1)?.name).toBe("小吴");
  f.speak("第一位继续", 3);
  expect(f.result.current.at(-1)?.name).toBe("小陈");
});

it("sends intact caption tails, refreshes on a heartbeat and clears immediately on mute", () => {
  vi.useFakeTimers();
  try {
    const state = meeting();
    state.interim = "很长的发言😀" + "甲".repeat(499);
    const f = captionCall(state);
    expect(f.sendHuddleSignal).toHaveBeenCalledWith(
      "channel", "media",
      expect.objectContaining({ text: "甲".repeat(499), joinedAt: state.session.startedAt }),
      "b",
    );
    act(() => vi.advanceTimersByTime(1650));
    expect(f.sendHuddleSignal).toHaveBeenCalledOnce();
    act(() => vi.advanceTimersByTime(550));
    expect(f.sendHuddleSignal).toHaveBeenCalledTimes(2);
    f.rerender({ ...state, media: { ...state.media, mic: false } });
    expect(f.sendHuddleSignal).toHaveBeenLastCalledWith("channel", "media", expect.objectContaining({ text: "" }), "b");
  } finally {
    vi.useRealTimers();
  }
});

it("sends a draft promptly to a new attendee without repeating it to existing listeners", () => {
  vi.useFakeTimers();
  try {
    const state = meeting();
    state.interim = "大家好";
    const f = captionCall(state);
    const participants = [...state.session.participants, { ...state.session.participants[1]!, userId: "c" }];
    f.rerender({ ...state, session: { ...state.session, participants } });
    act(() => vi.advanceTimersByTime(550));
    expect(f.sendHuddleSignal.mock.calls.map((call) => call[3])).toEqual(["b", "c"]);
  } finally {
    vi.useRealTimers();
  }
});

function conversation() {
  const state = meeting();
  state.segments = ["今天评审 C++，迁移到 C++。", "C++ 有风险吗？", "我来跟进。"].map((text, i) => ({
    userId: i === 1 ? "b" : "a", segmentId: String(i),
    displayName: i === 1 ? "小陈" : "小林",
    sequence: i + 1, text, startMs: i * 1000, endMs: i * 1000 + 800,
  }));
  return state;
}

it("focuses finalized search, highlights literal matches and restores focus on Escape", () => {
  const state = conversation();
  state.interim = "C++ 草稿";
  render(panel("转录", state));
  const button = screen.getByLabelText("搜索转录");
  fireEvent.click(button);
  const input = screen.getByLabelText("搜索发言");
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: "c++" } });
  expect(screen.getByText("1 / 2 条")).toBeVisible();
  expect(screen.getByTestId("meeting-transcript").querySelectorAll("mark")).toHaveLength(3);
  expect(screen.queryByText("C++ 草稿")).not.toBeInTheDocument();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.getByLabelText("搜索转录")).toHaveFocus();
  expect(screen.getByText("C++ 草稿")).toBeVisible();
});

it("filters by speaker identity with per-person totals and clears just the keyword", () => {
  const state = conversation();
  state.segments[1]!.displayName = "小林";
  render(panel("转录", state));
  fireEvent.click(screen.getByLabelText("搜索转录"));
  expect(screen.getByRole("option", { name: "小林 · 2 条" })).toBeInTheDocument();
  expect(screen.getByRole("option", { name: "小林 (2) · 1 条" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("按发言人筛选"), { target: { value: "a" } });
  fireEvent.change(screen.getByLabelText("搜索发言"), { target: { value: "跟进" } });
  expect(screen.getByText("1 / 1 条")).toBeVisible();
  fireEvent.click(screen.getByLabelText("清除关键词"));
  expect(screen.getByLabelText("按发言人筛选")).toHaveValue("a");
  expect(screen.getByText("1 / 2 条")).toBeVisible();
  expect(screen.queryByText("C++ 有风险吗？")).not.toBeInTheDocument();
});

it("steps through search hits with keyboard and buttons, skipping IME confirmation", () => {
  render(panel("转录", conversation()));
  fireEvent.click(screen.getByLabelText("搜索转录"));
  const input = screen.getByLabelText("搜索发言");
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(screen.getByText("1 / 3 条")).toBeVisible();
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(screen.getByText("3 / 3 条")).toBeVisible();
  expect(screen.getByText("我来跟进。").closest("article")).toHaveAttribute("data-hit", "true");
  fireEvent.click(screen.getByLabelText("下一条匹配"));
  expect(screen.getByText("1 / 3 条")).toBeVisible();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByText("2 / 3 条")).toBeVisible();
  fireEvent.click(screen.getByLabelText("上一条匹配"));
  expect(screen.getByText("1 / 3 条")).toBeVisible();
});

it("pauses following without counting provisional updates and resumes at the latest final", () => {
  const state = conversation();
  const view = render(panel("转录", state));
  const list = screen.getByTestId("meeting-transcript");
  Object.defineProperty(list, "scrollHeight", { value: 700 });
  fireEvent.click(screen.getByLabelText("暂停跟随"));
  view.rerender(panel("转录", { ...state, interim: "新草稿" }));
  expect(list.scrollTop).toBe(0);
  expect(screen.getByText("回到最新")).toBeVisible();
  const segments = [...state.segments, { ...state.segments[0]!, segmentId: "4", text: "新定稿" }];
  view.rerender(panel("转录", { ...state, segments }));
  expect(list.scrollTop).toBe(0);
  fireEvent.click(screen.getByText("1 条新发言 · 回到最新"));
  expect(list.scrollTop).toBe(700);
  expect(screen.getByLabelText("暂停跟随")).toBeVisible();
});

it("copies only the requested final with speaker and timestamp and reports denied writes", async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("denied"));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  try {
    render(panel("转录", conversation()));
    fireEvent.click(screen.getByLabelText("复制发言 小陈 00:00:01"));
    expect(await screen.findByText("已复制")).toBeVisible();
    expect(writeText).toHaveBeenCalledWith("00:00:01 小陈  C++ 有风险吗？");
    fireEvent.click(screen.getByLabelText("复制发言 小林 00:00:02"));
    expect(await screen.findByText("复制失败")).toBeVisible();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("lists unresolved questions and speaker attribution in live notes", () => {
  render(panel("纪要", conversation()));
  expect(screen.getByText("待确认 · 1")).toBeVisible();
  expect(screen.getAllByText("小陈 · 00:00:01")).toHaveLength(2);
});
