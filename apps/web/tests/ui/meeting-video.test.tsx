import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MeetingVideo } from "@/components/workspace-messaging/meeting/meeting-video";
import type { MeetingMedia } from "@/lib/workspace-messaging/meeting-media";

function camera() {
  return Object.assign(new EventTarget(), {
    kind: "video", muted: false, readyState: "live",
  }) as MediaStreamTrack;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("MediaStream", class {
    constructor(public tracks: MediaStreamTrack[]) {}
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup() {
  const reconnectVideo = vi.fn();
  const media = { reconnectVideo, requestVideoState: vi.fn() } as unknown as MeetingMedia;
  const track = camera();
  const props = { media, track, userId: "other", mine: false, share: false };
  const view = render(<MeetingVideo {...props} />);
  const player = view.container.querySelector("video")!;
  return { ...view, player, reconnectVideo, props };
}

it("名册已开镜但未收到轨道时先同步状态，手动重连后收到轨道会取消超时", () => {
  const { props, reconnectVideo, rerender } = setup();
  rerender(<MeetingVideo {...props} track={undefined} />);
  act(() => vi.advanceTimersByTime(8000));
  expect(props.media.requestVideoState).toHaveBeenCalledWith("other", false);
  expect(reconnectVideo).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "重新接收视频" }));
  expect(reconnectVideo).toHaveBeenCalledWith("other", undefined, false);
  rerender(<MeetingVideo {...props} />);
  act(() => vi.advanceTimersByTime(3000));
  expect(props.media.requestVideoState).toHaveBeenCalledTimes(1);
});

it("没有首帧先重新绑定播放器再同步状态，保留语音，允许手动重连", () => {
  const { props, player, reconnectVideo, rerender } = setup();
  const first = player.srcObject;
  expect(screen.getByRole("status")).toHaveTextContent("正在加载视频");
  act(() => vi.advanceTimersByTime(3000));
  expect(player.srcObject).not.toBe(first);
  expect(reconnectVideo).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(5000));
  expect(props.media.requestVideoState).toHaveBeenCalledWith("other", false, props.track);
  rerender(<MeetingVideo {...props} track={undefined} />);
  const next = camera();
  rerender(<MeetingVideo {...props} track={next} share />);
  act(() => vi.advanceTimersByTime(30000));
  expect(reconnectVideo).not.toHaveBeenCalled();
  expect(props.media.requestVideoState).toHaveBeenLastCalledWith("other", true, next);
  fireEvent.click(screen.getByRole("button", { name: "重新接收共享画面" }));
  expect(reconnectVideo).toHaveBeenLastCalledWith("other", next, true);
});

it("只有播放且具有可用尺寸才移除占位，静音轨恢复时取消重连", () => {
  const { player, props, reconnectVideo, rerender, unmount } = setup();
  Object.defineProperties(player, { paused: { value: false }, readyState: { value: 4 } });
  fireEvent.playing(player);
  expect(screen.getByRole("status")).toBeVisible();
  Object.defineProperty(player, "videoWidth", { value: 480 });
  fireEvent.playing(player);
  expect(screen.queryByRole("status")).toBeNull();
  const bound = player.srcObject;
  rerender(<MeetingVideo {...props} mirror={false} />);
  expect(player.srcObject).toBe(bound);
  const mute = (muted: boolean) => act(() => {
    Object.assign(props.track, { muted });
    props.track.dispatchEvent(new Event(muted ? "mute" : "unmute"));
  });
  mute(true);
  expect(screen.getByRole("status")).toBeVisible();
  mute(false);
  expect(screen.queryByRole("status")).toBeNull();
  act(() => vi.advanceTimersByTime(9000));
  mute(true);
  unmount();
  act(() => vi.advanceTimersByTime(9000));
  expect(player.srcObject).toBeNull();
  expect(reconnectVideo).not.toHaveBeenCalled();
});

it("预览需收到可解码首帧，竖屏完整显示并随实际分辨率变化", () => {
  const track = camera();
  const { container } = render(<MeetingVideo mine share={false} track={track} />);
  const player = container.querySelector("video")!;
  expect(screen.getByText("正在预览摄像头…")).toBeVisible();
  expect(screen.queryByTestId("lobby-camera-size")).toBeNull();
  Object.defineProperties(player, {
    paused: { value: false }, readyState: { value: 4, configurable: true },
    videoWidth: { value: 720, configurable: true }, videoHeight: { value: 1280, configurable: true },
  });
  fireEvent.loadedData(player);
  expect(screen.getByTestId("lobby-camera-size")).toHaveTextContent("720 × 1280");
  expect(player).toHaveAttribute("data-portrait", "true");
  Object.defineProperties(player, { videoWidth: { value: 640 }, videoHeight: { value: 360 } });
  fireEvent(player, new Event("resize"));
  expect(screen.getByTestId("lobby-camera-size")).toHaveTextContent("640 × 360");
  expect(player).not.toHaveAttribute("data-portrait");
  Object.defineProperty(player, "readyState", { value: 1 });
  fireEvent.waiting(player);
  expect(screen.getByRole("status")).toHaveTextContent("正在预览摄像头");
  act(() => vi.advanceTimersByTime(8000));
  const bound = player.srcObject;
  fireEvent.click(screen.getByText("重新播放视频"));
  expect(player.srcObject).not.toBe(bound);
});

it("远端状态同步后仍无画面时，超时显示手动接收按钮，不自动重建连接", () => {
  const { reconnectVideo, props } = setup();
  act(() => vi.advanceTimersByTime(13000));
  expect(props.media.requestVideoState).toHaveBeenCalledOnce();
  expect(reconnectVideo).not.toHaveBeenCalled();
  expect(screen.getByText("重新接收视频")).toBeVisible();
});

it("标签页隐藏时暂停索取缺失轨道，回到前台才重新计时", () => {
  const { rerender, props, reconnectVideo } = setup();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  rerender(<MeetingVideo {...props} track={undefined} />);
  act(() => vi.advanceTimersByTime(10000));
  expect(props.media.requestVideoState).not.toHaveBeenCalled();
  expect(screen.queryByRole("button")).toBeNull();
  hidden.mockReturnValue(false);
  fireEvent(document, new Event("visibilitychange"));
  act(() => vi.advanceTimersByTime(3000));
  expect(props.media.requestVideoState).toHaveBeenCalledOnce();
  expect(reconnectVideo).not.toHaveBeenCalled();
});

it("播放后遇到解码错误或轨道结束，立即提供重试并在恢复后关闭提示", () => {
  const { player, props, reconnectVideo } = setup();
  Object.defineProperties(player, { paused: { value: false }, readyState: { value: 4 }, videoWidth: { value: 640 } });
  fireEvent.playing(player);
  fireEvent.error(player);
  expect(screen.getByText("重新播放视频")).toBeVisible();
  fireEvent.canPlay(player);
  expect(screen.queryByRole("button")).toBeNull();
  Object.assign(props.track, { readyState: "ended" });
  act(() => { props.track.dispatchEvent(new Event("ended")); });
  fireEvent.error(player);
  fireEvent.click(screen.getByText("重新接收视频"));
  expect(reconnectVideo).toHaveBeenCalledWith("other", props.track, false);
});

it("共享解码失败先重绑，重绑后仍失败则允许重新接收", () => {
  const { player, props, reconnectVideo, rerender } = setup();
  rerender(<MeetingVideo {...props} share />);
  const stream = player.srcObject;
  fireEvent.error(player);
  fireEvent.click(screen.getByText("重新播放共享画面"));
  expect(player.srcObject).not.toBe(stream);
  expect(reconnectVideo).not.toHaveBeenCalled();
  fireEvent.error(player);
  fireEvent.click(screen.getByText("重新接收共享画面"));
  expect(reconnectVideo).toHaveBeenCalledWith("other", props.track, true);
});

it("摄像头播放请求迟到的失败不遮挡已播放的画面", async () => {
  let fail!: (reason: DOMException) => void;
  vi.mocked(HTMLMediaElement.prototype.play)
    .mockReturnValueOnce(new Promise<void>((_, reject) => { fail = reject; }));
  const { player } = setup();
  Object.defineProperties(player, { paused: { value: false }, readyState: { value: 4 }, videoWidth: { value: 640 } });
  fireEvent.playing(player);
  await act(async () => fail(new DOMException("", "NotAllowedError")));
  expect(screen.queryByRole("status")).toBeNull();
});

it("共享尚无轨道时只请求对应的共享状态，手动重试后等待新画面", () => {
  const { props, rerender, reconnectVideo, container } = setup();
  rerender(<MeetingVideo {...props} track={undefined} share />);
  act(() => vi.advanceTimersByTime(8000));
  expect(props.media.requestVideoState).toHaveBeenCalledWith("other", true);
  expect(screen.queryByText("重新播放共享画面")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "重新接收共享画面" }));
  expect(reconnectVideo).toHaveBeenCalledWith("other", undefined, true);
  expect(screen.getByRole("status")).toHaveTextContent("正在加载共享画面");
  expect(screen.queryByRole("button")).toBeNull();
  rerender(<MeetingVideo {...props} share />);
  const player = container.querySelector("video")!;
  Object.defineProperties(player, { paused: { value: false }, readyState: { value: 4 }, videoWidth: { value: 640 } });
  fireEvent.playing(player);
  act(() => vi.advanceTimersByTime(20000));
  expect(screen.queryByRole("status")).toBeNull();
  expect(reconnectVideo).toHaveBeenCalledOnce();
  expect(props.media.requestVideoState).toHaveBeenCalledOnce();
});

it("自动播放受阻时在点击事件中直接解锁同一个共享播放器，首帧到达后才隐藏占位", async () => {
  const { props, rerender, player, reconnectVideo } = setup();
  const play = vi.mocked(HTMLMediaElement.prototype.play);
  play.mockRejectedValueOnce(new DOMException("", "NotAllowedError"));
  await act(async () => rerender(<MeetingVideo {...props} share />));
  const stream = player.srcObject;
  const button = screen.getByRole("button", { name: "播放共享画面" });
  play.mockClear();
  let playedInClick = false;
  document.addEventListener("click", () => { playedInClick = play.mock.calls.length === 1; }, { once: true });
  fireEvent.click(button);
  expect(playedInClick).toBe(true);
  expect(player.srcObject).toBe(stream);
  expect(reconnectVideo).not.toHaveBeenCalled();
  expect(screen.getByRole("status")).toHaveTextContent("正在加载共享画面");
  Object.defineProperties(player, { paused: { value: false }, readyState: { value: 4 }, videoWidth: { value: 640 } });
  fireEvent.playing(player);
  act(() => vi.advanceTimersByTime(20000));
  expect(screen.queryByRole("status")).toBeNull();
  expect(props.media.requestVideoState).not.toHaveBeenCalled();
});

it("解锁播放后仍无任何画面时改为重试接收，避免反复空播", async () => {
  const { props, rerender, reconnectVideo } = setup();
  vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(new DOMException("", "NotAllowedError"));
  await act(async () => rerender(<MeetingVideo {...props} share />));
  fireEvent.click(screen.getByRole("button", { name: "播放共享画面" }));
  act(() => vi.advanceTimersByTime(13000));
  fireEvent.click(screen.getByRole("button", { name: "重新接收共享画面" }));
  expect(reconnectVideo).toHaveBeenCalledWith("other", props.track, true);
  expect(reconnectVideo).toHaveBeenCalledOnce();
});
