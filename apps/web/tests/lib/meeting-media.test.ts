import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MeetingMedia, type MeetingMediaState } from "@/lib/workspace-messaging/meeting-media";
import { captureMeetingTrack } from "@/lib/workspace-messaging/meeting-capture";
import * as speech from "@/lib/workspace-messaging/meeting-speech";
import type { WorkspaceMessagingEvent } from "@/lib/workspace-messaging/yjs-client";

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
  vi.stubGlobal("MediaStream", class extends EventTarget {
    constructor(private tracks: MediaStreamTrack[] = []) { super(); }
    getTracks() { return this.tracks; }
    getVideoTracks() { return this.tracks.filter((t) => t.kind === "video"); }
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Exercise real offer creation and device changes with controllable senders.
async function voicePeers(replace: (value: MediaStreamTrack | null) => Promise<void>) {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  const mic = track();
  const camera = track("video");
  const filtered = track("audio", "processed");
  const first = vi.fn(replace);
  const second = vi.fn(async (_value: MediaStreamTrack | null) => {});
  const video = vi.fn().mockResolvedValue(undefined);
  const closed = vi.fn();
  const senders = [first, second, first];
  const audioSenders: { track?: MediaStreamTrack }[] = [];
  vi.stubGlobal("RTCPeerConnection", class {
    private audio = senders.shift();
    getTransceivers = () => [
      { sender: { replaceTrack: video }, receiver: { track: { kind: "video" } } },
      this.voice,
    ];
    private voice = { sender: { replaceTrack: this.audio }, receiver: { track: { kind: "audio" } } };
    constructor() { audioSenders.push(this.voice.sender as { track?: MediaStreamTrack }); }
    addTransceiver() {}
    async createOffer() { return {}; }
    async setLocalDescription() {}
    close = closed;
  });
  vi.spyOn(speech, "processMeetingSpeech").mockImplementation((input, _, publish) => {
    if (input === mic) queueMicrotask(() => publish(filtered));
    return vi.fn();
  });
  let receive!: (event: WorkspaceMessagingEvent) => void;
  const client = {
    onEvent: (listener: typeof receive) => {
      receive = listener;
      return vi.fn();
    },
    onState: () => vi.fn(), connectionState: "connected" as const, sendHuddleSignal: vi.fn(),
  };
  media.bindSignaling(client, "room");
  await media.start(new MediaStream([mic, camera]), ["one", "two"]);
  const ready = (fromUserId: string) => receive({
    type: "huddle-signal", signalType: "media", roomId: "room", fromUserId,
    payload: { action: "ready", key: fromUserId, meetingId: "call" },
  });
  ready("one");
  ready("two");
  await vi.advanceTimersByTimeAsync(0);
  return { mic, filtered, camera, first, second, video, closed, ready, audioSenders };
}

it("摄像头和共享切换时保持已经发送的麦克风轨道", async () => {
  const peers = await voicePeers(async () => {});
  for (const sender of peers.audioSenders) sender.track = peers.filtered;
  await media.setCamera(false);
  const screen = track("video", "screen");
  Object.assign(navigator.mediaDevices, { getDisplayMedia: async () => new MediaStream([screen]) });
  await media.setShare(true);
  await media.setShare(false);
  expect(peers.first).toHaveBeenCalledOnce();
  expect(peers.second).toHaveBeenCalledOnce();
  await media.setMic(false);
  expect(peers.first).toHaveBeenLastCalledWith(null);
  expect(peers.second).toHaveBeenLastCalledWith(null);
});

it("换麦时只对明确未启用回声消除的设备重试，失败保留通话", async () => {
  const first = Object.assign(track(), {
    getSettings: () => ({ echoCancellation: true }), applyConstraints: vi.fn(),
  });
  const usb = Object.assign(track(), {
    getSettings: () => ({ echoCancellation: false }),
    getConstraints: () => ({ deviceId: { exact: "usb" } }),
    applyConstraints: vi.fn().mockRejectedValue(new DOMException("", "OverconstrainedError")),
  });
  await media.start(new MediaStream([first]), []);
  expect(first.applyConstraints).not.toHaveBeenCalled();
  capture.mockResolvedValueOnce(new MediaStream([usb]));
  await media.setMic(true, "usb");
  expect(usb.applyConstraints).toHaveBeenCalledOnce();
  expect(usb.applyConstraints).toHaveBeenCalledWith(expect.objectContaining({
    echoCancellation: { exact: true }, deviceId: { exact: "usb" }, noiseSuppression: true,
  }));
  expect(state.mic).toBe(true);
  expect(usb.stop).not.toHaveBeenCalled();
  expect(capture).toHaveBeenCalledOnce();
});

it("降噪轨被拒时只给该对端换回原生麦，刷新设备不再发送失败的轨道", async () => {
  const peers = await voicePeers(async (value) => {
    if (value?.getSettings().deviceId === "processed") throw new Error("unsupported");
  });
  const { first, second, mic, filtered, video, camera } = peers;
  expect(first.mock.calls).toEqual([[filtered], [mic]]);
  expect(second.mock.calls).toEqual([[filtered]]);
  expect(video.mock.calls).toEqual([[camera], [camera]]);
  await media.setCamera(false);
  expect(first).toHaveBeenLastCalledWith(mic);
  expect(second).toHaveBeenLastCalledWith(filtered);
  await vi.advanceTimersByTimeAsync(2200);
  expect(peers.closed).not.toHaveBeenCalled();
  expect(capture).not.toHaveBeenCalled();
});

it("处理轨和原生麦都被拒后才重建，重建时保留该对端的原生麦选择", async () => {
  let failures = 2;
  const { first, second, mic, filtered, ready, closed } = await voicePeers(async () => {
    if (failures-- > 0) throw new Error("rejected");
  });
  expect(first.mock.calls).toEqual([[filtered], [mic]]);
  await vi.advanceTimersByTimeAsync(2200);
  expect(closed).toHaveBeenCalledOnce();
  ready("one");
  await vi.advanceTimersByTimeAsync(0);
  expect(first.mock.calls).toEqual([[filtered], [mic], [mic]]);
  expect(second.mock.calls).toEqual([[filtered]]);
});

it.each(["关麦", "换麦", "并发更新", "硬件静音"])("处理中发生%s，迟到的发送错误不会恢复旧麦或重连", async (action) => {
  let reject!: (error: Error) => void;
  let pending = true;
  const { first, mic, filtered, closed } = await voicePeers(async () => {
    if (!pending) return;
    pending = false;
    await new Promise<void>((_, fail) => { reject = fail; });
  });
  const next = track("audio", "usb");
  if (action === "关麦") await media.setMic(false);
  if (action === "换麦") {
    capture.mockResolvedValueOnce(new MediaStream([next]));
    await media.setMic(true, "usb");
  }
  if (action === "并发更新") await media.setCamera(false);
  if (action === "硬件静音") Object.assign(mic, { muted: true });
  reject(new Error("late rejection"));
  await vi.advanceTimersByTimeAsync(2200);
  if (action === "硬件静音") expect(first).toHaveBeenCalledOnce();
  else expect(first.mock.calls).toEqual([[filtered], [action === "关麦" ? null : action === "换麦" ? next : filtered]]);
  expect(first).not.toHaveBeenCalledWith(mic);
  expect(closed).not.toHaveBeenCalled();
  expect(state.mic).toBe(action !== "关麦");
});

it.each([false, true])("硬件恢复时重试发送，但不能绕过主持人静音 %s", async (stopped) => {
  let reject!: (error: Error) => void;
  let initial = true;
  const { first, mic, filtered, closed } = await voicePeers(async (value) => {
    if (value?.getSettings().deviceId !== "processed") return;
    if (!initial) throw new Error("unsupported");
    initial = false;
    await new Promise<void>((_, fail) => { reject = fail; });
  });
  Object.assign(mic, { muted: true });
  reject(new Error("unsupported"));
  await vi.advanceTimersByTimeAsync(0);
  expect(first.mock.calls).toEqual([[filtered]]);
  if (stopped) await media.setMic(false);
  Object.assign(mic, { muted: false });
  mic.dispatchEvent(new Event("unmute"));
  await vi.advanceTimersByTimeAsync(2200);
  expect(first.mock.calls).toEqual(stopped ? [[filtered], [null]] : [[filtered], [filtered], [mic]]);
  expect(closed).not.toHaveBeenCalled();
});

it("原生麦回退未完成时主持人关麦，不继续发送或重建连接", async () => {
  let reject!: (error: Error) => void;
  const { first, mic, filtered, closed } = await voicePeers(async (value) => {
    if (value?.getSettings().deviceId === "processed") throw new Error("unsupported");
    if (value) await new Promise<void>((_, fail) => { reject = fail; });
  });
  await media.setMic(false);
  reject(new Error("late fallback error"));
  await vi.advanceTimersByTimeAsync(2200);
  expect(first.mock.calls).toEqual([[filtered], [mic], [null]]);
  expect(mic.stop).toHaveBeenCalledOnce();
  expect(closed).not.toHaveBeenCalled();
  expect(state.mic).toBe(false);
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

it("限制高分屏采集负载，优先共享其他标签页，保留文字细节且不采集系统声音", async () => {
  const screen = track("video", "display");
  const display = vi.fn().mockResolvedValue(new MediaStream([screen]));
  Object.assign(navigator.mediaDevices, { getDisplayMedia: display });
  await media.start(new MediaStream(), []);
  await media.setShare(true);
  expect(display).toHaveBeenCalledWith({
    audio: false,
    selfBrowserSurface: "exclude",
    video: {
      displaySurface: "browser",
      width: { max: 1600 },
      height: { max: 900 },
      frameRate: { ideal: 24, max: 24 },
    },
  });
  expect(screen.contentHint).toBe("detail");
  expect(state.localScreen?.getTracks()).toEqual([screen]);
  expect(state.cam).toBe(false);
});

it("共享时主持人关闭摄像头会立即释放镜头，停止共享时不会自动开镜", async () => {
  const camera = track("video", "camera");
  const screen = track("video", "screen");
  const mic = track();
  Object.assign(navigator.mediaDevices, { getDisplayMedia: async () => new MediaStream([screen]) });
  await media.start(new MediaStream([mic, camera]), []);
  await media.setShare(true);
  expect(camera.enabled).toBe(true);
  expect(state.local.getTracks()).toEqual([mic, camera]);
  const sharing = state.localScreen;
  expect(sharing?.getTracks()).toEqual([screen]);
  await media.setCamera(false);
  expect(camera.stop).toHaveBeenCalledOnce();
  expect(state.local.getTracks()).toEqual([mic]);
  expect(state.localScreen).toBe(sharing);
  expect(screen.stop).not.toHaveBeenCalled();
  await media.setShare(false);
  expect(state.local.getTracks()).toEqual([mic]);
  expect(state.localScreen).toBeUndefined();
  expect(screen.stop).toHaveBeenCalledOnce();
  expect(mic.stop).not.toHaveBeenCalled();
  expect(capture).not.toHaveBeenCalled();
});

it.each(["toolbar", "ended", "inactive"])("停止共享 (%s) 回收整组采集且镜头不中断，迟到事件不影响下次共享", async (via) => {
  const camera = track("video", "camera");
  const screen = track("video", "screen");
  const audio = track("audio", "tab");
  const extra = track("video", "extra");
  const next = track("video", "next");
  const stream = new MediaStream([audio, screen, extra]);
  const display = vi.fn().mockResolvedValueOnce(stream).mockResolvedValueOnce(new MediaStream([next]));
  Object.assign(navigator.mediaDevices, { getDisplayMedia: display });
  await media.start(new MediaStream([camera]), []);
  const preview = state.local;
  await media.setShare(true);
  expect(state.localScreen?.getTracks()).toEqual([screen]);
  expect(state.local).toBe(preview);
  expect(audio.stop).toHaveBeenCalledOnce();
  expect(extra.stop).toHaveBeenCalledOnce();
  expect(camera.enabled).toBe(true);
  if (via === "toolbar") await media.setShare(false);
  else if (via === "ended") screen.dispatchEvent(new Event("ended"));
  else stream.dispatchEvent(new Event("inactive"));
  expect(screen.stop).toHaveBeenCalledOnce();
  expect(state.sharing).toBe(false);
  expect(state.localScreen).toBeUndefined();
  expect(state.local).toBe(preview);
  expect(state.local.getTracks()).toEqual([camera]);
  expect(camera.enabled).toBe(true);
  await media.setShare(true);
  stream.dispatchEvent(new Event("inactive"));
  screen.dispatchEvent(new Event("ended"));
  expect(state.sharing).toBe(true);
  expect(next.stop).not.toHaveBeenCalled();
  media.dispose();
  expect(next.stop).toHaveBeenCalledOnce();
  expect(camera.stop).toHaveBeenCalledOnce();
});

it("V2 等待共享时不重复请求，取消后拒收迟到轨道", async () => {
  media.dispose();
  media = new MeetingMedia({
    client: { onEvent: vi.fn(() => vi.fn()), onState: vi.fn(() => vi.fn()), connectionState: "connected", sendHuddleSignal: vi.fn() },
    avatarV2: true, roomId: "room", meetingId: "call", selfId: "me", onChange: s => { state = s; },
  });
  await media.start(new MediaStream(), []);
  const screen = track("video");
  const picker = vi.fn().mockResolvedValue(new MediaStream([screen]));
  Object.assign(navigator.mediaDevices, { getDisplayMedia: picker });
  const first = media.setShare(true);
  expect(state.screenPending).toBe(true);
  const duplicate = media.setShare(true);
  const cancel = media.setShare(false);
  await Promise.all([first, duplicate, cancel]);
  expect(picker).toHaveBeenCalledOnce();
  expect(screen.stop).toHaveBeenCalledOnce();
  expect(state).toMatchObject({ screenPending: false, sharing: false });
});

it.each(["离会", "取消共享"])("%s 后授权才返回，不发布并停止所有共享轨道", async (action) => {
  const display = [track("video"), track("audio")];
  Object.assign(navigator.mediaDevices, { getDisplayMedia: async () => new MediaStream(display) });
  await media.start(new MediaStream(), []);
  const permission = media.setShare(true);
  if (action === "离会") media.dispose();
  else await media.setShare(false);
  await permission;
  expect(state.sharing).toBe(false);
  for (const item of display) expect(item.stop).toHaveBeenCalledOnce();
});

it("共享选择取消或返回失效画面时保留原镜头，不进入共享态", async () => {
  const camera = track("video", "camera");
  const ended = Object.assign(track("video"), { readyState: "ended" as const });
  const display = vi.fn().mockRejectedValueOnce(new DOMException("", "AbortError"))
    .mockResolvedValueOnce(new MediaStream([ended]));
  Object.assign(navigator.mediaDevices, { getDisplayMedia: display });
  await media.start(new MediaStream([camera]), []);
  await media.setShare(true);
  expect(state.sharing).toBe(false);
  await media.setShare(true);
  expect(state.sharing).toBe(false);
  expect(ended.stop).toHaveBeenCalledOnce();
  expect(camera.enabled).toBe(true);
  expect(state.local.getTracks()).toEqual([camera]);
});

async function connectPresenter(dual: boolean) {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  const camera = track("video", "camera");
  const screen = track("video", "screen");
  Object.assign(navigator.mediaDevices, { getDisplayMedia: async () => new MediaStream([screen]) });
  const slot = (kind: string) => ({
    receiver: { track: track(kind) },
    sender: {
      track: null as MediaStreamTrack | null,
      async replaceTrack(next: MediaStreamTrack | null) { this.track = next; },
    },
  });
  const slots: ReturnType<typeof slot>[] = [];
  const close = vi.fn();
  const createOffer = vi.fn(async () => ({}));
  vi.stubGlobal("RTCPeerConnection", class {
    connectionState = "connected";
    addTransceiver(kind: string) { slots.push(slot(kind)); }
    getTransceivers = () => slots;
    getReceivers = () => slots.map((t) => t.receiver).reverse();
    createOffer = createOffer;
    async setLocalDescription() {}
    close = close;
  });
  let receive!: (event: WorkspaceMessagingEvent) => void;
  const send = vi.fn();
  media.bindSignaling({
    onEvent: (fn) => { receive = fn; return vi.fn(); }, onState: () => vi.fn(),
    connectionState: "connected", sendHuddleSignal: send,
  }, "room");
  await media.start(new MediaStream([camera]), []);
  await media.setShare(true);
  media.syncPeers(["peer"], ["peer"]);
  const toKey = send.mock.calls[0]![2].key;
  const signal = async (action: string, sharing = true) => {
    receive({
      type: "huddle-signal", signalType: "media", roomId: "room", fromUserId: "peer",
      payload: {
        action, key: "theirs", toKey, meetingId: "call", audio: true, video: true,
        ...(dual && { camera: true, screen: sharing }),
      },
    });
    await vi.advanceTimersByTimeAsync(0);
  };
  await signal("ready");
  await signal("state");
  return { camera, screen, signal, send, close, createOffer, slots };
}

it("共享后加入时独立协商摄像头和屏幕，切换任一路不重协商、不复制音频", async () => {
  const { camera, screen, signal, send, close, createOffer, slots } = await connectPresenter(true);
  expect(slots.map((t) => t.sender.track)).toEqual([null, camera, screen]);
  const [mic, cam, share] = slots.map((t) => t.receiver.track);
  const remote = state.remote.get("peer");
  expect(remote?.getTracks()).toEqual([mic, cam]);
  expect(state.remoteScreens?.get("peer")?.getTracks()).toEqual([share]);
  expect(state.legacyScreenIds?.size).toBe(0);
  await media.setCamera(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(slots.map((t) => t.sender.track)).toEqual([null, null, screen]);
  expect(send.mock.lastCall?.[2]).toMatchObject({ camera: false, screen: true, video: true });
  await signal("state", false);
  expect(state.remote.get("peer")).toBe(remote);
  expect(state.remoteScreens?.has("peer")).toBe(false);
  media.reconnectVideo("peer", share, true);
  expect(close).not.toHaveBeenCalled();
  media.requestVideoState("peer", true);
  expect(send.mock.lastCall?.[2].action).toBe("ready");
  await signal("state");
  expect(state.remoteScreens?.get("peer")?.getTracks()).toEqual([share]);
  expect(createOffer).toHaveBeenCalledOnce();
  media.syncPeers([]);
  expect(state.remote.size).toBe(0);
  expect(state.remoteScreens?.size).toBe(0);
});

it("与单视频轨旧客户端互通时优先共享，停止后单独恢复摄像头", async () => {
  const { slots, camera, screen, createOffer } = await connectPresenter(false);
  expect(slots.map((t) => t.sender.track)).toEqual([null, screen]);
  const [mic, combined] = slots.map((t) => t.receiver.track);
  expect(state.legacyScreenIds?.has("peer")).toBe(true);
  expect(state.remote.get("peer")?.getTracks()).toEqual([mic]);
  expect(state.remoteScreens?.get("peer")?.getTracks()).toEqual([combined]);
  expect(state.local.getTracks()).toEqual([camera]);
  await media.setShare(false);
  media.syncPeers(["peer"], []);
  expect(slots.map((t) => t.sender.track)).toEqual([null, camera]);
  expect(state.remote.get("peer")?.getTracks()).toEqual([mic, combined]);
  expect(state.remoteScreens?.size).toBe(0);
  expect(state.legacyScreenIds?.size).toBe(0);
  expect(createOffer).toHaveBeenCalledOnce();
});

it("屏幕还在切换发送轨时立即停止，仍提交空轨，迟到的错误不会打断镜头", async () => {
  const { slots, camera, close } = await connectPresenter(true);
  await media.setShare(false);
  const next = track("video", "next");
  Object.assign(navigator.mediaDevices, { getDisplayMedia: async () => new MediaStream([next]) });
  let reject!: (error: Error) => void;
  const replace = vi.spyOn(slots[2]!.sender, "replaceTrack").mockImplementationOnce(
    () => new Promise<void>((_, fail) => { reject = fail; }),
  );
  const starting = media.setShare(true);
  await vi.advanceTimersByTimeAsync(0);
  await media.setShare(false);
  expect(replace.mock.calls).toEqual([[next], [null]]);
  reject(new Error("capture stopped"));
  await starting;
  await vi.advanceTimersByTimeAsync(2200);
  expect(next.stop).toHaveBeenCalledOnce();
  expect(slots[1]!.sender.track).toBe(camera);
  expect(close).not.toHaveBeenCalled();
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
