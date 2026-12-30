import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MeetingAudio, MeetingPlayback } from "@/components/workspace-messaging/meeting/meeting-audio";
import { MicrophoneMeter } from "@/components/workspace-messaging/meeting/microphone-meter";

const microphone = () => Object.assign(new EventTarget(), { kind: "audio", readyState: "live" }) as MediaStreamTrack;

beforeEach(() => {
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

it("被浏览器拒绝后可手动恢复，旧音轨迟到的失败不覆盖当前声音", async () => {
  let reject!: (reason: Error) => void;
  vi.mocked(HTMLMediaElement.prototype.play)
    .mockReturnValueOnce(new Promise<void>((_, fail) => { reject = fail; }))
    .mockRejectedValueOnce(new DOMException("", "NotAllowedError"));
  const view = render(<MeetingAudio stream={new MediaStream([microphone()])} />);
  view.rerender(<MeetingAudio stream={new MediaStream([microphone()])} />);
  fireEvent.click(await screen.findByText("点击播放会议声音"));
  await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
  await act(async () => reject(new DOMException("", "NotAllowedError")));
  expect(screen.queryByRole("button")).toBeNull();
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
