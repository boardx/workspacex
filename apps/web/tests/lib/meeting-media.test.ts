import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MeetingMedia, type MeetingMediaState } from "@/lib/workspace-messaging/meeting-media";
import { captureMeetingTrack } from "@/lib/workspace-messaging/meeting-capture";

vi.mock("@/lib/workspace-messaging/webrtc-voice-mesh", () => ({ resolveDefaultIceServers: () => [] }));

const capture = vi.fn();
const track = (kind = "audio", id = "default") => Object.assign(new EventTarget(), {
  kind, muted: false, enabled: true, readyState: "live", contentHint: "", stop: vi.fn(),
  getSettings: () => ({ deviceId: id }),
  getConstraints: () => ({ width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15 } }),
}) as unknown as MediaStreamTrack;

let media: MeetingMedia;
let state: MeetingMediaState;

beforeEach(() => {
  capture.mockReset();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: capture } });
  vi.stubGlobal("MediaStream", class {
    constructor(private tracks: MediaStreamTrack[] = []) {}
    getTracks() { return this.tracks; }
  });
  vi.stubGlobal("RTCPeerConnection", class {});
  media = new MeetingMedia({
    client: { onEvent: vi.fn(() => vi.fn()), onState: vi.fn(() => vi.fn()), connectionState: "connected", sendHuddleSignal: vi.fn() },
    roomId: "room", meetingId: "call", selfId: "me",
    onChange: (current) => { state = current; },
  });
});
afterEach(() => {
  media.dispose();
  vi.unstubAllGlobals();
});

it("切组只切换信令连接，麦克风、摄像头和对端握手密钥不变", async () => {
  vi.stubGlobal("window", { clearTimeout, setTimeout });
  const mic = track();
  const camera = track("video");
  const offEvent = vi.fn();
  const offState = vi.fn();
  const client = () => ({
    onEvent: vi.fn(() => offEvent), onState: vi.fn(() => offState),
    connectionState: "connected" as const, sendHuddleSignal: vi.fn(),
  });
  const first = client();
  const second = client();
  media.bindSignaling(first, "room");
  await media.start(new MediaStream([mic, camera]), ["peer"]);
  const stream = state.local;
  const key = first.sendHuddleSignal.mock.calls[0]![2].key;
  expect(key).toBeTruthy();
  offEvent.mockClear();
  offState.mockClear();
  media.bindSignaling(second, "call");
  expect(offEvent).toHaveBeenCalledTimes(1);
  expect(offState).toHaveBeenCalledTimes(1);
  expect(second.sendHuddleSignal).toHaveBeenCalledWith(
    "call", "media", expect.objectContaining({ meetingId: "call", key, action: "ready" }), "peer",
  );
  expect(state.local).toBe(stream);
  expect(stream.getTracks()).toEqual(expect.arrayContaining([mic, camera]));
  expect(mic.stop).not.toHaveBeenCalled();
  expect(camera.stop).not.toHaveBeenCalled();
  expect(capture).not.toHaveBeenCalled();
});

it("预览与会中共用通话采集参数，换麦也保留语音编码提示", async () => {
  const first = track();
  const second = track("audio", "earbuds");
  capture.mockResolvedValueOnce(new MediaStream([first])).mockResolvedValueOnce(new MediaStream([second]));
  const preview = await captureMeetingTrack("audio");
  await media.start(new MediaStream([preview]), []);
  expect(first.contentHint).toBe("speech");
  await media.setMic(true, "earbuds");
  const voice = {
    echoCancellation: true, noiseSuppression: true, autoGainControl: true,
    sampleRate: { ideal: 48000 }, channelCount: { ideal: 1 },
  };
  expect(capture).toHaveBeenNthCalledWith(1, { audio: voice });
  expect(capture).toHaveBeenNthCalledWith(2, { audio: { ...voice, deviceId: { exact: "earbuds" } } });
  expect(second.contentHint).toBe("speech");
  expect(first.stop).toHaveBeenCalledOnce();
});

it("输入暂停即时提示，恢复时只清掉麦克风提示并保留摄像头失败原因", async () => {
  const mic = track();
  await media.start(new MediaStream([mic]), []);
  capture.mockRejectedValueOnce(new DOMException("", "NotAllowedError"));
  await media.setCamera(true);
  Object.assign(mic, { muted: true });
  mic.dispatchEvent(new Event("mute"));
  expect(state.deviceErrors?.mic).toContain("麦克风输入暂停");
  Object.assign(mic, { muted: false });
  mic.dispatchEvent(new Event("unmute"));
  expect(state.deviceErrors?.mic).toBeUndefined();
  expect(state.deviceErrors?.cam).toContain("未获摄像头权限");
  expect(state.mic).toBe(true);
  expect(mic.stop).not.toHaveBeenCalled();
});

it("麦克风断开时提示重新连接，不取消正在进行的换麦", async () => {
  const first = track();
  const next = track("audio", "usb");
  await media.start(new MediaStream([first]), []);
  capture.mockResolvedValueOnce(new MediaStream([next]));
  const change = media.setMic(true, "usb");
  first.dispatchEvent(new Event("ended"));
  expect(state.deviceErrors?.mic).toContain("麦克风已断开");
  expect(state.mic).toBe(false);
  await change;
  expect(state.mic).toBe(true);
  expect(state.deviceErrors?.mic).toBeUndefined();
  expect(media.deviceId("mic")).toBe("usb");
  first.dispatchEvent(new Event("mute"));
  expect(state.deviceErrors?.mic).toBeUndefined();
});

it("会中重新开镜沿用预览低流量偏好，无有效画面时释放意外音轨并保留当前镜头", async () => {
  const initial = track("video");
  const next = track("video", "other");
  const extra = track();
  await media.start(new MediaStream([initial]), []);
  await media.setCamera(false);
  capture.mockResolvedValueOnce(new MediaStream([next])).mockResolvedValueOnce(new MediaStream([extra]));
  await media.setCamera(true);
  expect(capture).toHaveBeenCalledWith({
    video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15 } },
  });
  await expect(media.setCamera(true, "bad")).rejects.toMatchObject({ name: "AbortError" });
  expect(extra.stop).toHaveBeenCalledOnce();
  expect(next.stop).not.toHaveBeenCalled();
  expect(media.deviceId("cam")).toBe("other");
});
