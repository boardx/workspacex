import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Stage } from "@/components/workspace-messaging/meeting/stage";
import { readTicket } from "@/components/workspace-messaging/meeting/meeting-link";
import { meetingCode } from "@/components/workspace-messaging/meeting/meeting-code";
import { type MeetingCall, type CallState } from "@/lib/workspace-messaging/meeting-call";
import type { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";

vi.mock("@/lib/workspace-messaging/api", () => ({
  listRoomMessages: vi.fn(async () => ({ items: [] })),
}));

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
  const rename = vi.fn().mockResolvedValue(undefined);
  const moderate = vi.fn().mockResolvedValue(undefined);
  const retryConnections = vi.fn();
  const call = {
    rename, moderate,
    media: { retryConnections }, selfId: "a", subscribe: () => vi.fn(), snapshot: () => state,
  } as unknown as MeetingCall;
  const view = (mini = false) => (
    <Stage call={call} client={client} connected token="token" abandon={vi.fn()}
      mirror mini={mini} minimize={vi.fn()} />
  );
  const { rerender, container } = render(view());
  return { state, rename, moderate, retryConnections, container, update: (mini = false) => rerender(view(mini)) };
}

it("媒体断开时可单独重连，恢复后移除按钮", () => {
  const { state, retryConnections, update } = setup();
  expect(screen.queryByTestId("retry-meeting-media")).toBeNull();
  state.media = { ...state.media, error: "部分参会者的音视频未连接", reconnectNeeded: true };
  update();
  fireEvent.click(screen.getByRole("button", { name: "重新连接音视频" }));
  expect(retryConnections).toHaveBeenCalledOnce();
  state.media = { ...state.media, error: null, reconnectNeeded: false };
  update();
  expect(screen.queryByTestId("retry-meeting-media")).toBeNull();
});

it("主持人可关闭其他成员的麦克风和摄像头，不能远程开启，移交后立即撤去控制", async () => {
  const { state, moderate, update } = setup();
  const peer = state.session.participants[1]!;
  fireEvent.click(screen.getByTestId("meeting-members"));
  expect(screen.queryByTestId("host-mute-a")).toBeNull();
  expect(screen.getByTestId("host-mute-b")).toBeDisabled();
  expect(screen.getByTestId("host-camera-b")).toBeDisabled();
  expect(screen.getByTestId("host-mute-all")).toBeDisabled();
  expect(screen.getByTestId("host-camera-all")).toBeDisabled();
  peer.muted = false;
  peer.cameraOn = true;
  peer.screenSharing = true;
  update();
  fireEvent.click(screen.getByLabelText("静音 小陈"));
  expect(moderate).toHaveBeenCalledWith("mic", [peer]);
  await waitFor(() => expect(screen.getByTestId("host-camera-b")).toBeEnabled());
  fireEvent.click(screen.getByLabelText("关闭 小陈 的摄像头"));
  expect(moderate).toHaveBeenLastCalledWith("camera", [peer]);
  await waitFor(() => expect(screen.getByTestId("host-camera-all")).toBeEnabled());
  moderate.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByTestId("host-camera-all"));
  expect(await screen.findByRole("alert")).toHaveTextContent("操作未完成");
  state.session.hostUserId = peer.userId;
  update();
  expect(screen.queryByTestId("host-camera-all")).toBeNull();
  expect(screen.queryByTestId("host-mute-b")).toBeNull();
});

it("频道成员权限变化会立即隐藏原聊天内容并切回转录", () => {
  const { state, update } = setup();
  fireEvent.click(screen.getByTestId("meeting-chat"));
  expect(screen.getByRole("region", { name: "会话消息" })).toBeVisible();
  state.session = { ...state.session, roomName: "会议", roomId: state.session.huddleId, standalone: true };
  update();
  expect(screen.queryByRole("region", { name: "会话消息" })).toBeNull();
  expect(screen.queryByTestId("meeting-chat")).toBeNull();
  expect(screen.queryByText(/项目组/)).toBeNull();
  expect(screen.getByTestId("meeting-transcript")).toBeVisible();
});

it("独立会议在标题栏和邀请里展示可复制会议号与绑定场次的短链接", async () => {
  const copy = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText: copy } });
  const { state, update } = setup();
  state.session.standalone = true;
  state.session.huddleId = "53775e6a-f4b7-4024-a07e-2fd09ce04058";
  delete state.session.planId;
  state.session.roomId = state.session.huddleId;
  update();
  expect(screen.queryByTestId("meeting-chat")).toBeNull();
  const code = meetingCode(state.session.huddleId);
  expect(screen.getByTestId("stage-meeting-code")).toHaveTextContent(code);
  fireEvent.click(screen.getByTestId("stage-meeting-code"));
  const link = (screen.getByLabelText("会议链接") as HTMLInputElement).value;
  expect(new URL(link).pathname).toMatch(/^\/m\/[\w-]{22}$/);
  expect(readTicket(new URL(link).pathname.slice(3))).toEqual({ id: state.session.huddleId, standalone: true });
  fireEvent.click(screen.getByTestId("meeting-copy-code"));
  await screen.findByText("已复制");
  expect(copy).toHaveBeenCalledWith(code.replaceAll(" ", ""));
  fireEvent.click(screen.getByText("复制邀请文字"));
  await screen.findByText("邀请已复制");
  expect(copy).toHaveBeenCalledWith("例会\n会议号 " + code + "\n凭会议号或链接即可加入，无需登录\n" + link);
});

it("受保护预约的短链接保持不变，复制邀请仅提示向主持人索取密码", async () => {
  const copy = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText: copy } });
  const { state, update } = setup();
  const id = "53775e6a-f4b7-4024-a07e-2fd09ce04058";
  state.session = { ...state.session, standalone: true, huddleId: id, roomId: id, planId: id, passwordRequired: true };
  update();
  fireEvent.click(screen.getByTestId("stage-meeting-code"));
  const link = (screen.getByLabelText("会议链接") as HTMLInputElement).value;
  expect(new URL(link).search).toBe("");
  expect(readTicket(new URL(link).pathname.slice(3))).toEqual({ id, standalone: true });
  fireEvent.click(screen.getByText("复制邀请文字"));
  await screen.findByText("邀请已复制");
  expect(copy).toHaveBeenCalledWith("例会\n会议号 " + meetingCode(id) + "\n无需登录，入会密码请向主持人索取\n" + link);
});

it("主持人可以稍后改名，保留保存失败的草稿，移交主持权后撤去入口", async () => {
  const { state, rename, update } = setup();
  rename.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByTestId("meeting-rename"));
  const input = screen.getByLabelText("会议名称");
  const save = screen.getByTestId("meeting-title-save");
  expect(input).toHaveValue("例会");
  expect(input).toHaveAttribute("maxlength", "160");
  expect(save).toBeDisabled();
  fireEvent.change(input, { target: { value: "  " } });
  expect(save).toBeDisabled();
  fireEvent.change(input, { target: { value: " 产品同步  " } });
  fireEvent.click(save);
  expect(await screen.findByRole("alert")).toHaveTextContent(/未能保存/);
  expect(input).toHaveValue(" 产品同步  ");
  fireEvent.click(save);
  await waitFor(() => expect(input).not.toBeInTheDocument());
  expect(rename).toHaveBeenCalledWith("产品同步");
  fireEvent.click(screen.getByTestId("meeting-rename"));
  state.session.hostUserId = "b";
  update();
  expect(screen.queryByTestId("meeting-title-input")).toBeNull();
  expect(screen.queryByTestId("meeting-rename")).toBeNull();
});

it("最小化和恢复共用同一远端音轨，播放重试按钮可在当前窗口操作", async () => {
  vi.stubGlobal("MediaStream", class {
    constructor(private tracks: MediaStreamTrack[]) {}
    getAudioTracks() { return this.tracks; }
    getVideoTracks() { return []; }
  });
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue()
    .mockRejectedValueOnce(new DOMException("", "NotAllowedError"));
  const { state, update, container } = setup();
  const track = Object.assign(new EventTarget(), { kind: "audio" }) as MediaStreamTrack;
  state.media.remote = new Map([["b", new MediaStream([track])]]);
  update();
  const button = "点击播放会议声音";
  expect((await screen.findByText(button)).closest("dialog")).toBeTruthy();
  const player = container.querySelector("audio")!;
  const bound = player.srcObject;
  update(true);
  expect(screen.getByText(button).closest("dialog")).toBeNull();
  expect(container.querySelector("audio")).toBe(player);
  update(false);
  expect(screen.getByText(button).closest("dialog")).toBeTruthy();
  expect(player.srcObject).toBe(bound);
  expect(play).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText(button));
  await waitFor(() => expect(screen.queryByText(button)).toBeNull());
  expect(play).toHaveBeenCalledTimes(2);
});

it("keeps the scheduled meeting number while the invitation URL targets the active session", async () => {
  const copy = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText: copy } });
  setup();
  fireEvent.click(screen.getByTestId("meeting-invite"));
  expect(screen.getByLabelText("会议链接").getAttribute("value")).toContain("/m/c");
  fireEvent.click(screen.getByTestId("meeting-copy-code"));
  expect(await screen.findByText("已复制")).toBeVisible();
  expect(copy).toHaveBeenCalledWith(meetingCode("original").replaceAll(" ", ""));
  expect(copy).not.toHaveBeenCalledWith(meetingCode("meeting"));
  fireEvent.click(screen.getByText("复制邀请文字"));
  await screen.findByText("邀请已复制");
  expect(copy).toHaveBeenLastCalledWith(expect.stringContaining("会议号 " + meetingCode("original")));
  expect(copy).not.toHaveBeenCalledWith(expect.stringContaining("项目组"));
});

it("keeps both camera tiles mounted and adds an independent local screen", () => {
  const { state, update } = setup();
  const tiles = screen.getAllByTestId("meeting-tile");
  state.media.sharing = true;
  state.media.cam = true;
  update();
  const visible = screen.getAllByTestId("meeting-tile");
  expect(visible).toHaveLength(3);
  expect(visible[0]).toBe(tiles[0]);
  expect(visible[1]).toBe(tiles[1]);
  expect(visible[2]).toHaveAttribute("data-primary", "true");
  expect(visible[2]).toHaveAttribute("data-sharing", "true");
  expect(visible[0]).toHaveAttribute("data-sharing", "false");
  expect(visible[0]).toHaveAttribute("data-self", "true");
  expect(visible[0]).toBeVisible();
  expect(visible[1]).toBeVisible();
  expect(screen.getByTestId("meeting-sharing")).toHaveTextContent("摄像头已开启");
  expect(screen.getByTestId("meeting-transcript")).not.toBeVisible();
  fireEvent.click(screen.getByTestId("meeting-record"));
  expect(screen.getByTestId("meeting-transcript")).toBeVisible();
  state.media.sharing = false;
  update();
  expect(screen.queryByTestId("meeting-sharing")).toBeNull();
  expect(screen.getAllByTestId("meeting-tile")[1]).toBe(tiles[1]);
  expect(screen.getByTestId("meeting-transcript")).toBeVisible();
});

function sharingWithVideo() {
  vi.stubGlobal("MediaStream", class {
    constructor(private tracks: MediaStreamTrack[]) {}
    getVideoTracks() { return this.tracks; }
    getAudioTracks() { return []; }
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const video = (displaySurface?: string) => new MediaStream([Object.assign(new EventTarget(), {
    kind: "video", muted: false, readyState: "live", stop: vi.fn(), getSettings: () => ({ displaySurface }),
  }) as unknown as MediaStreamTrack]);
  const view = setup();
  Object.assign(view.state.media, { cam: true, local: video(), sharing: true, localScreen: video("monitor") });
  view.update();
  return { ...view, video };
}

it("整屏共享时只隐藏本机回显，能临时预览，浮窗和新轨道不重复捕获会议画面", () => {
  const { state, container, update, video } = sharingWithVideo();
  const camera = container.querySelector(".mt-tile[data-self=true] video");
  const preview = () => container.querySelector("video.share");
  const toggle = () => screen.getByTestId("meeting-screen-preview");
  expect(camera).toBeVisible();
  expect(preview()).toBeNull();
  expect(screen.queryByLabelText("放大共享画面")).toBeNull();
  expect(screen.getByText("停止我的共享")).toBeVisible();
  expect(toggle()).toHaveAccessibleName("显示本机预览");
  fireEvent.click(toggle());
  expect(preview()).toBeVisible();
  expect(toggle()).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByLabelText("放大共享画面")).toBeVisible();
  fireEvent.click(toggle());
  expect(preview()).toBeNull();
  expect(container.querySelector(".mt-tile[data-self=true] video")).toBe(camera);
  expect(state.media.localScreen!.getVideoTracks()[0]!.stop).not.toHaveBeenCalled();
  fireEvent.click(toggle());
  state.session.participants[1]!.cameraOn = true;
  state.media.remote = new Map([["b", video()]]);
  update(true);
  expect(preview()).toBeNull();
  expect(screen.getByTitle("小林").querySelector("video")).toBeVisible();
  update();
  expect(preview()).toBeVisible();
  state.media.localScreen = video("monitor");
  update();
  expect(toggle()).toHaveAttribute("aria-pressed", "false");
  expect(preview()).toBeNull();
  state.media.localScreen = video("browser");
  update();
  expect(screen.queryByTestId("meeting-screen-preview")).toBeNull();
  expect(preview()).toBeVisible();
});

it("隐藏整屏预览后仍可聚焦远端共享，浮窗显示远端画面", () => {
  const { state, update, container, video } = sharingWithVideo();
  state.session.participants[1]!.screenSharing = true;
  state.media.remoteScreens = new Map([["b", video("monitor")]]);
  update();
  const remote = container.querySelector("[data-self=false][data-sharing=true]");
  expect(remote).toHaveAttribute("data-primary", "true");
  expect(screen.getByTestId("meeting-share")).toHaveTextContent("停止我的共享");
  expect(screen.queryByLabelText("选择共享画面")).toBeNull();
  fireEvent.click(screen.getByText("显示本机预览"));
  expect(screen.getByLabelText("选择共享画面")).toHaveValue("a");
  fireEvent.click(screen.getByLabelText("固定 小林的共享画面"));
  fireEvent.click(screen.getByText("隐藏本机预览"));
  expect(remote).toHaveAttribute("data-primary", "true");
  expect(screen.queryByLabelText("选择共享画面")).toBeNull();
  expect(screen.getByLabelText("放大共享画面")).toBeVisible();
  update(true);
  expect(screen.getByTitle("小陈的共享画面")).toBeVisible();
  expect(screen.queryByTitle("小林的共享画面")).toBeNull();
});

it("restores a camera pin after sharing, follows the chosen source and resets zoom on handoff", () => {
  const { state, update } = setup();
  const tiles = screen.getAllByTestId("meeting-tile");
  const button = (name: string) => screen.getByRole("button", { name });
  fireEvent.click(button("固定 小林"));
  const mainShare = (name: string) =>
    screen.getByLabelText("固定 " + name + "的共享画面").closest(".mt-tile");
  const peer = state.session.participants[1]!;
  peer.screenSharing = true;
  update();
  expect(mainShare("小陈")).toHaveAttribute("data-primary", "true");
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
  expect(mainShare("小林")).toHaveAttribute("data-primary", "true");
  fireEvent.click(button("放大共享画面"));
  fireEvent.click(button("适应窗口"));
  expect(screen.queryByLabelText(/方向键滚动/)).toBeNull();
  fireEvent.click(button("固定 小林的共享画面"));
  state.media.sharing = false;
  update();
  expect(mainShare("小陈")).toHaveAttribute("data-primary", "true");
  fireEvent.click(button("切换到宫格视图"));
  fireEvent.click(button("查看共享"));
  expect(mainShare("小陈")).toHaveAttribute("data-primary", "true");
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

it("允许独立固定同一人的镜头和共享，旧版共享端不等待不存在的摄像头", () => {
  const { state, update } = setup();
  const peer = state.session.participants[1]!;
  peer.screenSharing = true;
  peer.cameraOn = true;
  update();
  const camera = screen.getByLabelText("固定 小陈");
  const share = screen.getByLabelText("固定 小陈的共享画面");
  fireEvent.click(screen.getByRole("button", { name: "查看视频" }));
  expect(camera.closest(".mt-tile")).toHaveAttribute("data-primary", "true");
  fireEvent.click(screen.getByRole("button", { name: "查看共享" }));
  expect(share.closest(".mt-tile")).toHaveAttribute("data-primary", "true");
  fireEvent.click(camera);
  expect(camera.closest(".mt-tile")).toHaveAttribute("data-primary", "true");
  expect(share).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(share);
  expect(share.closest(".mt-tile")).toHaveAttribute("data-primary", "true");
  expect(camera).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByText("正在连接视频…")).toBeVisible();
  state.media.legacyScreenIds = new Set(["b"]);
  update();
  expect(screen.queryByText("正在连接视频…")).toBeNull();
  expect(screen.getByText("正在连接共享画面…")).toBeVisible();
  fireEvent.click(screen.getByTestId("meeting-members"));
  expect(screen.getByText("镜头暂停")).toBeVisible();
  expect(screen.getByLabelText("关闭 小陈 的摄像头")).toBeEnabled();
});

it("单人共享时也保留自己的摄像头画面", () => {
  const { state, update } = setup();
  state.session.participants = state.session.participants.slice(0, 1);
  state.media.sharing = true;
  state.media.cam = true;
  update();
  expect(screen.getAllByTestId("meeting-tile")).toHaveLength(2);
  expect(screen.getByLabelText("固定 小林")).toBeVisible();
  expect(screen.getByLabelText("固定 小林的共享画面")).toBeVisible();
  expect(screen.getByLabelText("切换到宫格视图")).toBeEnabled();
});
