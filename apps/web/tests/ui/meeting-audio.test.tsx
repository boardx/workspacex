import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MeetingAudio, MeetingPlayback } from "@/components/workspace-messaging/meeting/meeting-audio";
import { MicrophoneMeter } from "@/components/workspace-messaging/meeting/microphone-meter";
import { setMeetingPlaybackActive } from "@/lib/workspace-messaging/meeting-speech";

vi.mock("@/lib/workspace-messaging/meeting-speech", () => ({ setMeetingPlaybackActive: vi.fn() }));

const microphone = () => Object.assign(new EventTarget(), { kind: "audio", readyState: "live" }) as MediaStreamTrack;

beforeEach(() => {
  vi.mocked(setMeetingPlaybackActive).mockClear();
  vi.stubGlobal("MediaStream", class {
    constructor(private tracks: MediaStreamTrack[]) {}
    getAudioTracks() { return this.tracks.filter((track) => track.kind === "audio"); }
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("多人播放只保留在场的唯一远端音轨，留混音余量并立即响应主持人静音", async () => {
  const a = microphone();
  const b = microphone();
  const me = microphone();
  const local = new MediaStream([me]);
  const remote = new Map([
    ["a", new MediaStream([a])], ["b", new MediaStream([b])],
    ["self", new MediaStream([microphone()])], ["loop", local], ["duplicate", new MediaStream([a])],
    ["gone", new MediaStream([microphone()])], ["video", new MediaStream([])],
    ["stopped", new MediaStream([Object.assign(microphone(), { readyState: "ended" })])],
  ] as const);
  const renderMix = (muteB: boolean) => {
    const people = ["a", "b", "self", "loop", "duplicate", "video", "stopped"].map((userId) => ({
      userId, micVersion: 1, muted: userId === "b" && muteB,
    }));
    return <MeetingPlayback media={{ local, remote }} people={people} selfId="self" />;
  };
  const view = render(renderMix(false));
  const players = [...view.container.querySelectorAll("audio")];
  expect(players).toHaveLength(2);
  expect(players.map((p) => (p.srcObject as MediaStream).getAudioTracks()[0])).toEqual([a, b]);
  expect(players.reduce((power, p) => power + p.volume ** 2, 0)).toBeCloseTo(1);
  const bound = players[1]!.srcObject;
  await act(async () => view.rerender(renderMix(true)));
  expect(players[1]!.muted).toBe(true);
  expect(players[0]!.volume).toBe(1);
  await act(async () => view.rerender(renderMix(false)));
  expect(players[1]!.muted).toBe(false);
  expect(players[1]!.srcObject).toBe(bound);
  expect(players[1]!.volume).toBeCloseTo(Math.SQRT1_2);
  expect(players[1]!.play).toHaveBeenCalledTimes(2);
});

it("切换画面不重播远端声音，回前台或解除静音时唤醒暂停的播放器", async () => {
  const track = microphone();
  const view = render(<MeetingAudio stream={new MediaStream([track])} />);
  const player = view.container.querySelector("audio")!;
  const bound = player.srcObject;
  await act(async () => view.rerender(<MeetingAudio stream={new MediaStream([track, { kind: "video" } as MediaStreamTrack])} />));
  expect(player.srcObject).toBe(bound);
  expect(player.play).toHaveBeenCalledOnce();
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  await act(async () => { track.dispatchEvent(new Event("unmute")); });
  expect(player.play).toHaveBeenCalledTimes(3);
  view.unmount();
  expect(player.srcObject).toBeNull();
  track.dispatchEvent(new Event("unmute"));
  expect(player.play).toHaveBeenCalledTimes(3);
});

it("成员重排和摄像头切换不更换原生音频播放器，不重复播放或回放本地声音", async () => {
  const a = microphone();
  const b = microphone();
  const local = new MediaStream([microphone()]);
  const renderMix = (ids: string[], video: boolean) => {
    const remote = new Map([
      ["a", new MediaStream(video ? [a, { kind: "video" } as MediaStreamTrack] : [a])],
      ["b", new MediaStream([b])], ["self", local], ["loop", local],
    ]);
    const people = ids.map((userId) => ({ userId, muted: false }));
    return <MeetingPlayback media={{ local, remote }} people={people} selfId="self" />;
  };
  const view = render(renderMix(["a", "self", "b", "loop"], false));
  const players = [...view.container.querySelectorAll("audio")];
  const sources = players.map((player) => player.srcObject);
  await act(async () => view.rerender(renderMix(["loop", "b", "self", "a"], true)));
  const reordered = [...view.container.querySelectorAll("audio")];
  expect(reordered).toHaveLength(2);
  expect(reordered[0]).toBe(players[1]);
  expect(reordered[1]).toBe(players[0]);
  expect(reordered[0]!.srcObject).toBe(sources[1]);
  expect(reordered[1]!.srcObject).toBe(sources[0]);
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2);
});

it("前台暂停后提供手动恢复，不自动覆盖媒体键暂停或并发重试", async () => {
  const track = microphone();
  const view = render(<MeetingAudio stream={new MediaStream([track])} />);
  const player = view.container.querySelector("audio")!;
  fireEvent.playing(player);
  fireEvent.pause(player);
  fireEvent.pause(player);
  const button = screen.getByRole("button", { name: "点击播放会议声音" });
  await act(async () => {
    track.dispatchEvent(new Event("unmute"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(player.play).toHaveBeenCalledOnce();
  let resolve!: () => void;
  vi.mocked(player.play).mockReturnValueOnce(new Promise<void>((done) => { resolve = done; }));
  fireEvent.click(button);
  fireEvent.click(button);
  expect(player.play).toHaveBeenCalledTimes(2);
  await act(async () => resolve());
  expect(screen.queryByRole("button")).toBeNull();
  Object.assign(track, { readyState: "ended" });
  fireEvent.pause(player);
  expect(screen.queryByRole("button")).toBeNull();
});

it("被浏览器拒绝后可手动恢复，旧音轨迟到的失败不覆盖当前声音", async () => {
  let reject!: (reason: Error) => void;
  vi.mocked(HTMLMediaElement.prototype.play)
    .mockReturnValueOnce(new Promise<void>((_, fail) => { reject = fail; }))
    .mockRejectedValueOnce(new DOMException("", "NotAllowedError"));
  const view = render(<MeetingAudio stream={new MediaStream([microphone()])} />);
  view.rerender(<MeetingAudio stream={new MediaStream([microphone()])} />);
  const button = await screen.findByText("点击播放会议声音");
  expect(setMeetingPlaybackActive).not.toHaveBeenCalledWith(expect.anything(), true);
  fireEvent.click(button);
  await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
  await act(async () => reject(new DOMException("", "NotAllowedError")));
  expect(screen.queryByRole("button")).toBeNull();
});

it("播放长时间未返回也可重试，迟到的成功不会误报正在播放，换轨和播放成功清理超时", async () => {
  vi.useFakeTimers();
  let resolve!: () => void;
  vi.mocked(HTMLMediaElement.prototype.play)
    .mockReturnValueOnce(new Promise<void>((done) => { resolve = done; }))
    .mockImplementation(() => new Promise<void>(() => {}));
  const track = microphone();
  const view = render(<MeetingAudio stream={new MediaStream([track])} />);
  const player = view.container.querySelector("audio")!;
  await act(async () => vi.advanceTimersByTimeAsync(8000));
  const retry = screen.getByRole("button", { name: "点击播放会议声音" });
  await act(async () => resolve());
  expect(retry).toBeVisible();
  expect(setMeetingPlaybackActive).not.toHaveBeenCalledWith(track, true);
  await act(async () => { fireEvent.click(retry); });
  expect(player.play).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(1);
  await act(async () => view.rerender(<MeetingAudio stream={new MediaStream([microphone()])} />));
  expect(vi.getTimerCount()).toBe(1);
  fireEvent.playing(player);
  expect(vi.getTimerCount()).toBe(0);
  expect(screen.queryByRole("button")).toBeNull();
  await act(async () => view.rerender(<MeetingAudio stream={new MediaStream([microphone()])} />));
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("仅播放中的可听音轨参与回声参考，音量变化不重播，弱网暂停可在恢复后自动唤醒", async () => {
  const track = microphone();
  const stream = new MediaStream([track]);
  const view = render(<MeetingAudio stream={stream} />);
  const player = view.container.querySelector("audio")!;
  const paused = vi.spyOn(player, "paused", "get").mockReturnValue(false);
  const active = (value: boolean) => expect(setMeetingPlaybackActive).toHaveBeenLastCalledWith(track, value);
  fireEvent.playing(player);
  active(true);
  view.rerender(<MeetingAudio stream={stream} muted />);
  active(false);
  view.rerender(<MeetingAudio stream={stream} volume={0} />);
  active(false);
  view.rerender(<MeetingAudio stream={stream} volume={0.6} />);
  active(true);
  expect(player.play).toHaveBeenCalledOnce();
  Object.assign(track, { muted: true });
  act(() => { track.dispatchEvent(new Event("mute")); });
  active(false);
  paused.mockReturnValue(true);
  fireEvent.pause(player);
  expect(screen.queryByRole("button")).toBeNull();
  Object.assign(track, { muted: false });
  await act(async () => { track.dispatchEvent(new Event("unmute")); });
  expect(player.play).toHaveBeenCalledTimes(2);
  paused.mockReturnValue(false);
  fireEvent.playing(player);
  active(true);
  paused.mockReturnValue(true);
  fireEvent.pause(player);
  active(false);
  paused.mockReturnValue(false);
  fireEvent.playing(player);
  active(true);
  view.unmount();
  active(false);
});

it("本地音量表检测静音、过载与恢复，停止时断开分析器且不连接扬声器", () => {
  vi.useFakeTimers();
  let sample = 0;
  const analyser = {
    fftSize: 0,
    getFloatTimeDomainData: (values: Float32Array) => values.fill(sample),
    disconnect: vi.fn(),
  };
  const source = { connect: vi.fn(), disconnect: vi.fn() };
  const close = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("AudioContext", class {
    state = "running";
    sampleRate = 48000;
    createMediaStreamSource = () => source;
    createAnalyser = () => analyser;
    close = close;
  });
  const view = render(<MicrophoneMeter track={microphone()} />);
  expect(source.connect).toHaveBeenCalledOnce();
  expect(source.connect).toHaveBeenCalledWith(analyser);
  expect(analyser.fftSize).toBe(8192); // Cover the full interval, including short sounds.
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.getByRole("status")).toHaveTextContent("未检测到声音");
  sample = 1;
  act(() => vi.advanceTimersByTime(500));
  expect(screen.getByRole("status")).toHaveTextContent("音量过大");
  sample = 0.1;
  act(() => vi.advanceTimersByTime(125));
  expect(screen.getByRole("status")).toHaveTextContent(/^$/);
  expect(screen.getByLabelText("麦克风输入电平")).toHaveAttribute("value", "67");
  view.unmount();
  expect(source.disconnect).toHaveBeenCalledOnce();
  expect(analyser.disconnect).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
