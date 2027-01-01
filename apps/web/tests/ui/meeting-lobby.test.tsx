import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Lobby } from "@/components/workspace-messaging/meeting/lobby";
import { meetingLink } from "@/components/workspace-messaging/meeting/meeting-link";
import { ApiError } from "@/lib/api-client";
import { Meetings } from "@/components/workspace-messaging/meeting/meetings";

const mocks = vi.hoisted(() => ({
  history: vi.fn(),
  preview: vi.fn(),
  active: vi.fn(),
  getUserMedia: vi.fn(),
  enumerateDevices: vi.fn(),
  join: vi.fn(),
  chime: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(location.search) }));
vi.mock("@/components/shell/edition-switch", () => ({ EditionSwitch: () => null }));
vi.mock("@/lib/workspace-messaging/api", () => ({ listActiveHuddles: mocks.active }));
vi.mock("@/lib/workspace-messaging/audio-cues", () => ({ playNotificationChime: mocks.chime }));
vi.mock("@/lib/workspace-messaging/meeting-api", () => ({ listMeetings: mocks.history, previewInstantMeeting: mocks.preview, joinMeeting: mocks.join }));
vi.mock("@/lib/workspace-messaging/meeting-call", () => ({ MeetingCall: vi.fn() }));
vi.mock("@/components/workspace-messaging/meeting/stage", () => ({ Stage: () => null }));
vi.mock("@/components/workspace-messaging/meeting/report", () => ({
  History: () => null,
  Report: ({ id }: { id: string }) => <div data-testid="report">{id}</div>,
}));

class Stream {
  constructor(private tracks: MediaStreamTrack[] = []) {}
  getTracks() { return this.tracks; }
  getAudioTracks() { return this.tracks.filter((t) => t.kind === "audio"); }
  getVideoTracks() { return this.tracks.filter((t) => t.kind === "video"); }
  clone() { return new Stream([...this.tracks]); }
}

function camera(deviceId: string) {
  return Object.assign(new EventTarget(), {
    kind: "video", label: deviceId, enabled: true, readyState: "live", stop: vi.fn(),
    getSettings: () => ({ deviceId }), getConstraints: () => ({ deviceId: { exact: deviceId } }),
    applyConstraints: vi.fn().mockResolvedValue(undefined),
  }) as unknown as MediaStreamTrack;
}

const intent = { roomId: "room", name: "产品周会", mode: "video" } as const;
const props = {
  token: "token", selfId: "me", name: "我", local: false, connected: true, client: null, blocked: false,
  selectLinkedRoom: vi.fn(), joinSpatial: vi.fn(), onRoom: vi.fn(), onShared: vi.fn(), beforeJoin: vi.fn(),
};
const start = () => render(<Lobby name="我" intent={intent} ready join={mocks.join} close={vi.fn()} />);

beforeEach(() => {
  vi.resetAllMocks();
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  vi.stubGlobal("RTCPeerConnection", class {});
  vi.stubGlobal("MediaStream", Stream);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.stubGlobal("navigator", { mediaDevices: {
    getUserMedia: mocks.getUserMedia, enumerateDevices: mocks.enumerateDevices,
  } });
  mocks.active.mockResolvedValue({ items: [] });
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("快速会议预览", () => {
  it("V2 默认不开镜，支持切换数字人并把形象交给会议", async () => {
    render(<Lobby name="我" intent={{ ...intent, roomId: "", avatarV2: true }}
      ready join={mocks.join} close={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "快速会议 V2" })).toBeTruthy();
    const chooser = await screen.findByLabelText("数字人形象", {}, { timeout: 5000 });
    fireEvent.change(chooser, { target: { value: "designer" } });
    expect(screen.queryByTestId("quick-video")).toBeNull();
    expect(screen.getByLabelText("本机表情捕捉").getAttribute("aria-pressed")).toBe("false");
    expect(mocks.getUserMedia).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId("join-meeting")); });
    expect(mocks.join.mock.calls[0]?.[4]).toMatchObject({ avatarV2: true, avatarPreset: "designer" });
  });

  it("V2 访客恢复空白称呼，回车定位密码，隐藏密码且阻止短密码", async () => {
    render(<Lobby name="访客" guestLogin="/login" ready join={mocks.join} close={vi.fn()}
      intent={{ ...intent, avatarV2: true, expectedId: "active", passwordRequired: true }} />);
    const name = screen.getByTestId("meeting-display-name");
    fireEvent.change(name, { target: { value: "  " } });
    fireEvent.blur(name);
    expect(name).toHaveValue("访客");
    fireEvent.keyDown(name, { key: "Enter" });
    const secret = screen.getByTestId("meeting-password");
    expect(document.activeElement).toBe(secret);
    fireEvent.change(secret, { target: { value: "123" } });
    expect(screen.getByTestId("join-meeting")).toBeDisabled();
    fireEvent.change(secret, { target: { value: "1234" } });
    expect(screen.getByTestId("join-meeting")).toBeEnabled();
    expect(secret).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByLabelText("显示入会密码"));
    expect(secret).toHaveAttribute("type", "text");
    expect(mocks.join).not.toHaveBeenCalled();
  });

  function lobby() {
    return <Lobby name="我" intent={{ ...intent, roomId: "", name: "快速会议" }}
      ready join={mocks.join} close={vi.fn()} />;
  }
  const click = (id: string) => fireEvent.click(screen.getByTestId(id));
  const fillPassword = (value: string) => fireEvent.change(screen.getByTestId("meeting-password"), { target: { value } });

  it("内置浏览器没有 WebRTC 时给出邀请链接的打开方式，不占用会议席位", async () => {
    vi.stubGlobal("RTCPeerConnection", undefined);
    render(<Lobby name="我" intent={{ ...intent, expectedId: "active" }} ready join={mocks.join} close={vi.fn()} />);
    click("join-meeting");
    expect(await screen.findByText(/Safari 或 Chrome 打开邀请链接/)).toBeVisible();
    expect(mocks.join).not.toHaveBeenCalled();
  });

  it("previews a custom name for this meeting and preserves it when switching modes", () => {
    render(lobby());
    const name = screen.getByLabelText("会议称呼");
    expect(name).toHaveValue("我");
    expect(name).not.toBeRequired();
    fireEvent.change(name, { target: { value: "  阿林  " } });
    expect(screen.getByText("阿林（我）")).toBeVisible();
    click("quick-audio");
    click("join-meeting");
    expect(mocks.join.mock.calls[0]?.[4]).toMatchObject({ mode: "audio", meetingDisplayName: "阿林" });
  });

  it("keeps the account name when the field is cleared and rejects hidden control characters", () => {
    render(lobby());
    const name = screen.getByTestId("meeting-display-name");
    fireEvent.change(name, { target: { value: "a\u202eb" } });
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("join-meeting")).toBeDisabled();
    fireEvent.change(name, { target: { value: "   " } });
    expect(screen.getByText("我（我）")).toBeVisible();
    click("join-meeting");
    expect(mocks.join.mock.calls[0]?.[4]).not.toHaveProperty("meetingDisplayName");
  });

  it("keeps emoji intact in the avatar and restores the default name in one click", () => {
    render(lobby());
    const name = screen.getByLabelText("会议称呼");
    fireEvent.change(name, { target: { value: "陈🌙月" } });
    expect(screen.getByText("陈🌙")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "恢复默认" }));
    expect(name).toHaveValue("我");
    click("join-meeting");
    expect(mocks.join.mock.calls[0]?.[4]).not.toHaveProperty("meetingDisplayName");
  });

  it.each([false, true])("only sends invitations to a conversation with explicit consent (%s)", (invite) => {
    render(<Lobby name="我" intent={{ ...intent, roomId: "", inviteRoomId: "private" }}
      ready join={mocks.join} close={vi.fn()} />);
    const toggle = screen.getByRole("switch", { name: "邀请当前会话成员" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    if (invite) fireEvent.click(toggle);
    click("join-meeting");
    const submitted = mocks.join.mock.calls[0]!;
    expect(submitted[1]).not.toContain(intent.name);
    expect(submitted[4]).not.toHaveProperty("inviteRoomId");
    expect(submitted[4]).toMatchObject({ roomId: invite ? "private" : "" });
  });

  it("does not put a private conversation name in a new meeting title", () => {
    start();
    const title = screen.getByLabelText<HTMLTextAreaElement>("会议主题").value;
    expect(title).toMatch(/^视频会议 \d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
    expect(title).not.toContain(intent.name);
  });

  it("uses a stable local timestamp and starts without a team, typing or device access", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 30, 9, 4, 5));
    const ui = render(lobby());
    const title = screen.getByLabelText("会议主题");
    expect(title).not.toBeRequired();
    expect(title).toHaveValue("视频会议 2026-12-30 09:04:05");
    expect(screen.queryByTestId("quick-invite")).toBeNull();
    expect(screen.queryByText(/通知会话成员/)).toBeNull();
    vi.setSystemTime(new Date(2027, 0, 1));
    ui.rerender(lobby());
    expect(screen.queryByTestId("quick-room")).toBeNull();
    click("join-meeting");
    expect(mocks.join).toHaveBeenCalledWith(
      expect.any(Stream), "视频会议 2026-12-30 09:04:05", false, true,
      expect.objectContaining({ roomId: "", mode: "video" }),
    );
    expect(mocks.getUserMedia).not.toHaveBeenCalled();
  });

  it("keeps custom titles and falls back to the automatic title after clearing", async () => {
    const cam = camera("前置摄像头");
    mocks.getUserMedia.mockResolvedValueOnce(new Stream([cam]));
    render(lobby());
    const title = screen.getByLabelText<HTMLTextAreaElement>("会议主题");
    const original = title.value;
    click("lobby-cam");
    await screen.findByText(cam.label);
    click("quick-audio");
    expect(cam.stop).toHaveBeenCalledOnce();
    expect(title).toHaveValue(original.replace("视频", "语音"));
    fireEvent.change(title, { target: { value: "设计讨论" } });
    click("quick-video");
    expect(title).toHaveValue("设计讨论");
    fireEvent.change(title, { target: { value: "   " } });
    click("join-meeting");
    expect(mocks.join.mock.calls[0]?.[1]).toBe(original);
  });

  it("starts without a password by default and erases a password when switched off", () => {
    render(lobby());
    expect(screen.queryByTestId("quick-invite")).toBeNull();
    expect(screen.getByTestId("meeting-password-toggle")).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByTestId("meeting-password")).toBeNull();
    click("meeting-password-toggle");
    expect(screen.getByTestId("meeting-password")).toHaveAttribute("type", "password");
    expect(screen.getByTestId("join-meeting")).toBeDisabled();
    for (const value of ["123", "   ", "a".repeat(33), "1234\u202e"]) {
      fillPassword(value);
      expect(screen.getByTestId("meeting-password-error")).toBeVisible();
      expect(screen.getByTestId("join-meeting")).toBeDisabled();
    }
    fillPassword("外部会议");
    expect(screen.getByTestId("join-meeting")).toBeEnabled();
    expect(document.body.innerHTML).not.toContain("外部会议");
    click("meeting-password-toggle");
    click("meeting-password-toggle");
    expect(screen.getByTestId("meeting-password")).toHaveValue("");
    click("meeting-password-toggle");
    click("join-meeting");
    expect(mocks.join.mock.calls[0]?.[4]).not.toHaveProperty("password");
  });

  it("sends the entered password only with confirmation, including a legacy channel start", () => {
    for (const view of [lobby(), <Lobby key="channel" intent={intent} ready name="我" join={mocks.join} close={vi.fn()} />]) {
      const ui = render(view);
      click("meeting-password-toggle");
      fillPassword("  2468  ");
      expect(mocks.join).not.toHaveBeenCalled();
      click("join-meeting");
      expect(mocks.join.mock.calls[0]?.[4]).toMatchObject({ password: "2468" });
      mocks.join.mockClear();
      ui.unmount();
    }
  });

  it("launches a password-protected personal plan without asking the host to re-enter a secret", () => {
    render(<Lobby name="我" ready join={mocks.join} close={vi.fn()}
      intent={{ ...intent, roomId: "", planId: "planned", passwordRequired: true }} />);
    expect(screen.getByLabelText("会议主题")).toHaveValue(intent.name);
    expect(screen.queryByTestId("meeting-password-toggle")).toBeNull();
    expect(screen.queryByTestId("meeting-password")).toBeNull();
    expect(screen.queryByTestId("quick-audio")).toBeNull();
    expect(screen.getByText(/主持人可直接开始/)).toBeVisible();
    click("join-meeting");
    expect(mocks.join.mock.calls[0]?.[4]).toMatchObject({ roomId: "", planId: "planned" });
    expect(mocks.join.mock.calls[0]?.[4]).not.toHaveProperty("password");
  });

  it("requires a password on joining, recovers from stale metadata and keeps the preview for retries", async () => {
    mocks.join.mockRejectedValueOnce(new ApiError(403, "MEETING_PASSWORD_REQUIRED", {}))
      .mockRejectedValueOnce(new ApiError(403, "MEETING_PASSWORD_INVALID", {}))
      .mockRejectedValueOnce(new ApiError(429, "MEETING_PASSWORD_THROTTLED", {}));
    render(<Lobby name="我" ready join={mocks.join} close={vi.fn()}
      intent={{ ...intent, expectedId: "live" }} />);
    fireEvent.change(screen.getByTestId("meeting-display-name"), { target: { value: "晓晓" } });
    click("join-meeting");
    expect(await screen.findByTestId("meeting-password-error")).toHaveTextContent("请输入入会密码");
    expect(screen.queryByTestId("meeting-password-toggle")).toBeNull();
    expect(screen.getByTestId("join-meeting")).toBeDisabled();
    for (const text of ["入会密码错误", "尝试次数过多"]) {
      fillPassword("重新输入");
      click("join-meeting");
      expect(await screen.findByTestId("meeting-password-error")).toHaveTextContent(text);
      expect(screen.getByTestId("meeting-password")).toHaveValue("");
      expect(screen.getByTestId("meeting-display-name")).toHaveValue("晓晓");
    }
    fillPassword("6789");
    click("join-meeting");
    expect(mocks.join.mock.calls.at(-1)?.[4]).toMatchObject({ roomId: "room", expectedId: "live",
      meetingDisplayName: "晓晓", password: "6789" });
  });
});

describe("meeting lobby", () => {
  it("opens a second-device guest seat without forwarding the preview microphone, camera or transcription", async () => {
    const mic = Object.assign(camera("麦克风 1"), { kind: "audio" });
    const cam = camera("前置镜头");
    mocks.getUserMedia.mockResolvedValueOnce(new Stream([mic])).mockResolvedValueOnce(new Stream([cam]));
    mocks.join.mockRejectedValueOnce(new ApiError(409, "MEETING_ALREADY_JOINED", {}));
    const view = render(<Lobby name="我" intent={{ ...intent, expectedId: "live" }} ready join={mocks.join} close={vi.fn()} />);
    fireEvent.click(screen.getByTestId("lobby-mic"));
    await screen.findByTestId("lobby-input-level");
    fireEvent.click(screen.getByTestId("lobby-cam"));
    await screen.findByText(cam.label);
    fireEvent.click(screen.getByTestId("lobby-record"));
    fireEvent.click(screen.getByTestId("join-meeting"));
    fireEvent.click(await screen.findByTestId("join-as-guest"));
    const second = mocks.join.mock.calls[1]!;
    expect(second).toHaveLength(5);
    expect(second[0].getTracks()).toHaveLength(0);
    expect(second[2]).toBe(false);
    expect(second[4]).toMatchObject({ asGuest: true, expectedId: "live" });
    view.unmount();
    expect(cam.stop).toHaveBeenCalledOnce();
    expect(mic.stop).toHaveBeenCalled();
  });

  it("explains empty titles, keeps preview private and joins muted without device access", async () => {
    start();
    const title = screen.getByLabelText("会议主题");
    const enter = screen.getByTestId("join-meeting");
    fireEvent.change(title, { target: { value: "    " } });
    expect(title).toHaveAccessibleDescription(/请输入会议主题/);
    expect(enter).toBeDisabled();
    expect(screen.getByText(/入会前仅本机预览/)).toBeVisible();
    expect(mocks.chime).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "测试扬声器" }));
    expect(mocks.chime).toHaveBeenCalledOnce();
    fireEvent.change(title, { target: { value: "  周会  " } });
    fireEvent.click(enter);
    await waitFor(() => expect(mocks.join).toHaveBeenCalledWith(expect.any(Stream), "周会", false, true, intent));
    expect(mocks.join.mock.calls[0]?.[0].getTracks()).toHaveLength(0);
    expect(mocks.getUserMedia).not.toHaveBeenCalled();
  });

  it("keeps the scheduled title and the same meeting number for the host and joiner", () => {
    const plan = { ...intent, roomName: "研发组", planId: "scheduled" };
    const view = render(<Lobby name="我" intent={plan} ready join={mocks.join} close={vi.fn()} />);
    expect(screen.getByLabelText("会议主题")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("会议主题")).toHaveValue(intent.name);
    expect(screen.getByText("研发组")).toBeVisible();
    const code = screen.getByTestId("lobby-meeting-code").textContent;
    expect(code).toMatch(/\d{3} \d{3} \d{3}/);
    view.rerender(
      <Lobby name="我" intent={{ ...intent, expectedId: "live", codeId: plan.planId }} ready join={mocks.join} close={vi.fn()} />,
    );
    expect(screen.getByTestId("lobby-meeting-code").textContent).toBe(code);
    expect(mocks.getUserMedia).not.toHaveBeenCalled();
  });

  it("retains each failed permission, clears only the recovered camera error and releases it", async () => {
    const track = camera("camera");
    mocks.getUserMedia
      .mockRejectedValueOnce(new DOMException("fixture", "NotAllowedError"))
      .mockRejectedValueOnce(new DOMException("fixture", "NotFoundError"))
      .mockResolvedValueOnce(new Stream([track]));
    const view = start();
    fireEvent.click(screen.getByTestId("lobby-mic"));
    expect(await screen.findByText(/未获麦克风权限/)).toHaveTextContent("站点设置");
    fireEvent.click(screen.getByTestId("lobby-cam"));
    await screen.findByText(/找不到摄像头/);
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(screen.getByTestId("join-meeting")).toBeEnabled();
    fireEvent.click(screen.getByTestId("lobby-cam"));
    await waitFor(() => expect(screen.getByTestId("lobby-cam")).toHaveAttribute("aria-pressed", "true"));
    expect(screen.queryByText(/找不到摄像头/)).toBeNull();
    expect(screen.getByTestId("lobby-mic")).toHaveAccessibleDescription(/未获麦克风权限/);
    fireEvent.click(screen.getByRole("button", { name: "镜像预览" }));
    expect(view.container.querySelector("video")).not.toHaveClass("mirror");
    view.unmount();
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it("selects the active camera, ignores redundant switches and preserves it on failure", async () => {
    const current = camera("cam2");
    mocks.getUserMedia.mockResolvedValueOnce(new Stream([current]))
      .mockRejectedValueOnce(new DOMException("fixture", "NotReadableError"));
    mocks.enumerateDevices.mockResolvedValue(["cam1", "cam2"].map((deviceId) => ({
      deviceId, kind: "videoinput", label: deviceId,
    })));
    start();
    fireEvent.click(screen.getByTestId("lobby-cam"));
    fireEvent.click(await screen.findByRole("button", { name: /选择摄像头，已开启 cam2/ }));
    const select = await screen.findByRole("combobox", { name: "摄像头" });
    expect(select).toHaveValue("cam2");
    const change = screen.getByRole("button", { name: "切换摄像头" });
    expect(change).toBeDisabled();
    fireEvent.change(select, { target: { value: "cam1" } });
    fireEvent.click(change);
    await waitFor(() => expect(mocks.getUserMedia).toHaveBeenCalledWith({
      video: {
        deviceId: { exact: "cam1" }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 },
      },
    }));
    expect(current.stop).not.toHaveBeenCalled();
    expect(screen.getByTestId("lobby-cam")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByText(/摄像头可能被占用/).length).toBeGreaterThan(0);
  });

  it("disposes a late preview after dismissal", async () => {
    const track = camera("late");
    let release!: (stream: Stream) => void;
    mocks.getUserMedia.mockReturnValue(new Promise<Stream>((resolve) => { release = resolve; }));
    const view = start();
    fireEvent.click(screen.getByTestId("lobby-cam"));
    expect(screen.getByTestId("join-meeting")).toBeDisabled();
    expect(screen.getByTestId("lobby-cam")).toBeDisabled();
    view.unmount();
    await act(async () => release(new Stream([track])));
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it("显示题目字数和开麦后转录提示，不主动访问设备", () => {
    start();
    fireEvent.change(screen.getByLabelText("会议主题"), { target: { value: "例会" } });
    expect(screen.getByText("2/160")).toBeVisible();
    fireEvent.click(screen.getByTestId("lobby-record"));
    expect(screen.getByText(/开麦后转录/)).toBeVisible();
    expect(mocks.getUserMedia).not.toHaveBeenCalled();
  });

  it("复制连续九位会议号，剪贴板被拒绝时保留可选号码", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error());
    Object.assign(navigator, { clipboard: { writeText } });
    render(<Lobby name="我" intent={{ ...intent, planId: "plan" }} ready join={mocks.join} close={vi.fn()} />);
    const digits = screen.getByTestId("lobby-meeting-code").textContent?.replace(/\D/g, "");
    fireEvent.click(screen.getByTestId("lobby-code-copy"));
    expect(await screen.findByText("已复制")).toBeVisible();
    expect(writeText).toHaveBeenCalledWith(digits);
    fireEvent.click(screen.getByTestId("lobby-code-copy"));
    expect(await screen.findByText("请手动复制")).toBeVisible();
    expect(screen.getByTestId("lobby-meeting-code")).toBeVisible();
  });

  it("跳过挂起的摄像头请求，迟到授权不能打开摄像头", async () => {
    let release!: (stream: Stream) => void;
    const late = camera("late");
    mocks.getUserMedia.mockReturnValue(new Promise<Stream>((resolve) => { release = resolve; }));
    start();
    fireEvent.click(screen.getByTestId("lobby-cam"));
    fireEvent.click(screen.getByTestId("lobby-skip-request"));
    expect(screen.getByTestId("join-meeting")).toBeEnabled();
    await act(async () => release(new Stream([late])));
    expect(late.stop).toHaveBeenCalledOnce();
    expect(screen.getByTestId("lobby-cam")).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByTestId("join-meeting"));
    expect(mocks.join.mock.calls[0]?.[0].getTracks()).toHaveLength(0);
  });

  it("设备重扫可找回同名摄像头，取消切换后迟到的流不覆盖原设备", async () => {
    const current = camera("USB 摄像头");
    const late = camera("2");
    let release!: (stream: Stream) => void;
    mocks.enumerateDevices.mockResolvedValueOnce([]).mockResolvedValueOnce([
      { kind: "videoinput", deviceId: current.label, label: "USB" },
      { kind: "videoinput", deviceId: "2", label: "USB" },
    ]);
    mocks.getUserMedia.mockResolvedValueOnce(new Stream([current]))
      .mockReturnValueOnce(new Promise<Stream>((resolve) => { release = resolve; }));
    start();
    fireEvent.click(screen.getByTestId("lobby-cam"));
    fireEvent.click(await screen.findByText(current.label));
    expect(await screen.findByText(/请先连接设备/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "重新检测" }));
    const select = await screen.findByRole("combobox", { name: "摄像头" });
    expect(screen.getByRole("option", { name: "USB 1（使用中）" })).toBeDefined();
    expect(screen.getByRole("option", { name: "USB 2" })).toBeDefined();
    fireEvent.change(select, { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "切换摄像头" }));
    fireEvent.click(screen.getAllByRole("button", { name: "取消" }).at(-1)!);
    await act(async () => release(new Stream([late])));
    expect(late.stop).toHaveBeenCalledOnce();
    expect(current.stop).not.toHaveBeenCalled();
    expect(screen.getByText(current.label)).toBeVisible();
  });

  it("按设备重试，在同一摄像头切低流量，不因开麦重播预览", async () => {
    const current = camera("前置摄像头");
    const mic = Object.assign(camera("耳麦"), { kind: "audio" });
    mocks.getUserMedia.mockRejectedValueOnce(new DOMException("", "AbortError"))
      .mockResolvedValueOnce(new Stream([current])).mockResolvedValueOnce(new Stream([mic]));
    const view = start();
    fireEvent.click(screen.getByTestId("lobby-cam"));
    fireEvent.click(await screen.findByRole("button", { name: "重试摄像头" }));
    const quality = await screen.findByTestId("lobby-video-quality");
    const player = view.container.querySelector("video")!;
    const bound = player.srcObject;
    fireEvent.change(quality, { target: { value: "economy" } });
    await waitFor(() => expect(quality).toHaveValue("economy"));
    expect(current.applyConstraints).toHaveBeenCalledWith({
      width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15 },
      deviceId: { exact: current.label },
    });
    fireEvent.click(screen.getByTestId("lobby-mic"));
    expect(await screen.findByText("耳麦")).toBeVisible();
    expect(view.container.querySelector("video")?.srcObject).toBe(bound);
    expect(screen.getByText(/开麦 · 开启视频入会/)).toBeVisible();
  });

  it("浏览器不支持采集时说明原因，仍能听会", async () => {
    vi.stubGlobal("navigator", {});
    start();
    fireEvent.click(screen.getByTestId("lobby-mic"));
    expect(await screen.findByText(/当前浏览器不支持访问麦克风|HTTPS 安全连接/)).toBeVisible();
    expect(screen.getByTestId("join-meeting")).toBeEnabled();
  });
});

describe("meeting invitation", () => {
  const outsideId = "53775e6a-f4b7-4024-a07e-2fd09ce04058";
  const outsideRoom = "89b418a3-a9b6-43e5-98c8-aaba12802ddb";
  const outsideUrl = "/workspace/meetings?invite=" + new URL(meetingLink(outsideId, false)).pathname.slice(3);
  const linked = { huddleId: outsideId, roomId: outsideRoom, mode: "video", active: true, title: "评审会",
    meeting: true, roomName: "私聊", participants: [] };

  it.each([outsideUrl, "/workspace/messages?room=" + outsideRoom + "&meeting=" + outsideId])(
    "previews a linked meeting as a guest without accessing its conversation for %s", async (url) => {
      window.history.replaceState(null, "", url);
      mocks.preview.mockResolvedValueOnce({ ...linked, roomId: outsideId, roomName: "会议", standalone: true });
      render(<Meetings {...props} />);
      await screen.findByTestId("join-meeting");
      expect(screen.queryByText(/私聊/)).toBeNull();
      expect(props.selectLinkedRoom).not.toHaveBeenCalled();
      expect(mocks.preview).toHaveBeenCalledWith("token", outsideId, expect.any(AbortSignal));
      expect(location.search).toBe("");
      expect(mocks.getUserMedia).not.toHaveBeenCalled();
    },
  );

  it("retains the original room for an authorized participant", async () => {
    window.history.replaceState(null, "", outsideUrl);
    mocks.active.mockResolvedValue({ items: [linked] });
    render(<Meetings {...props} />);
    await screen.findByTestId("join-meeting");
    expect(props.selectLinkedRoom).toHaveBeenCalledWith(outsideRoom);
    expect(mocks.preview).not.toHaveBeenCalled();
  });
});

describe("expired invitation", () => {
  beforeEach(() => window.history.replaceState(null, "", "/workspace/messages?room=room&meeting=first"));

  it("keeps a legacy invitation through a stripped 404 and retries without asking to paste again", async () => {
    const id = "53775e6a-f4b7-4024-a07e-2fd09ce04058";
    const url = "/workspace/meetings?room=" + id + "&meeting=" + id;
    window.history.replaceState(null, "", url);
    mocks.preview.mockRejectedValueOnce(new ApiError(404, null, { error: "not_found" }))
      .mockResolvedValueOnce({ roomId: id, huddleId: id, title: "独立会议", mode: "video", active: true,
        meeting: true, standalone: true, participants: [] });
    mocks.history.mockResolvedValueOnce([]);
    render(<Meetings {...props} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("会议已结束或邀请已失效");
    expect(location.href).toContain(url);
    fireEvent.click(screen.getByText("重新加载邀请"));
    await screen.findByTestId("join-meeting");
    expect(mocks.preview).toHaveBeenCalledTimes(2);
    expect(location.search).toBe("");
    expect(mocks.join).not.toHaveBeenCalled();
  });

  it("requires a click to open the attendee's matching report and never joins a replacement", async () => {
    mocks.active.mockResolvedValue({ items: [{ roomId: "room", huddleId: "second", active: true }] });
    mocks.history.mockResolvedValue([{ roomId: "room", huddleId: "first", endedAt: "2026-12-29" }]);
    render(<Meetings {...props} />);
    const open = await screen.findByRole("button", { name: "查看会议报告" });
    expect(screen.queryByTestId("report")).toBeNull();
    fireEvent.click(open);
    expect(screen.getByTestId("report")).toHaveTextContent("first");
    expect(mocks.join).not.toHaveBeenCalled();
  });

  it.each([
    [],
    [{ roomId: "other", huddleId: "first", endedAt: "2026-12-29" }],
    [{ roomId: "room", huddleId: "second", endedAt: "2026-12-29" }],
    [{ roomId: "room", huddleId: "first", endedAt: null }],
  ].map((items) => ({ items })))("keeps the generic prompt without a matching ended meeting ($items)", async ({ items }) => {
    mocks.history.mockResolvedValue(items);
    render(<Meetings {...props} />);
    expect(await screen.findByText(/会议已结束或邀请已失效/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "查看会议报告" })).toBeNull();
    expect(screen.queryByTestId("join-meeting")).toBeNull();
  });
});
