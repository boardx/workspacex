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
  expect(props.media.requestVideoState).toHaveBeenCalledWith("other");
  expect(reconnectVideo).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "重新播放视频" }));
  expect(reconnectVideo).toHaveBeenCalledWith("other", undefined);
  rerender(<MeetingVideo {...props} />);
  act(() => vi.advanceTimersByTime(3000));
  expect(props.media.requestVideoState).toHaveBeenCalledTimes(1);
});

it("没有首帧先重新绑定播放器，仍然无画面仅自动重连一次，允许手动再试", () => {
  const { props, player, reconnectVideo, rerender } = setup();
  const first = player.srcObject;
  expect(screen.getByRole("status")).toHaveTextContent("正在连接视频");
  act(() => vi.advanceTimersByTime(3000));
  expect(player.srcObject).not.toBe(first);
  expect(reconnectVideo).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(5000));
  expect(reconnectVideo).toHaveBeenCalledWith("other", props.track);
  rerender(<MeetingVideo {...props} track={undefined} />);
  const next = camera();
  rerender(<MeetingVideo {...props} track={next} share />);
  act(() => vi.advanceTimersByTime(30000));
  expect(reconnectVideo).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "重新播放共享画面" }));
  expect(reconnectVideo).toHaveBeenLastCalledWith("other", next);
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
  rerender(<MeetingVideo {...props} share />);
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
