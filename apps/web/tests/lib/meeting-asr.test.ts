import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as local from "@/lib/local-dictation";
import { MeetingAsr } from "@/lib/workspace-messaging/meeting-asr";

vi.mock("@/lib/api-client", () => ({
  apiWebSocketUrl: (path: string) => `ws://localhost${path}`,
  waitForSocketOpen: async () => {},
}));

class Socket extends EventTarget {
  static OPEN = 1;
  static instances: Socket[] = [];
  readyState = Socket.OPEN;
  bufferedAmount = 0;
  sent: unknown[] = [];
  constructor(readonly url: string, readonly protocols: string[]) {
    super();
    Socket.instances.push(this);
  }
  send(value: unknown) { this.sent.push(value); }
  receive(type: string, text?: string) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ type, text }) }));
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.dispatchEvent(new Event("close"));
  }
}

const START = JSON.stringify({ type: "asr.start" });
const FINISH = JSON.stringify({ type: "asr.finish" });
const sessions: MeetingAsr[] = [];

function setup() {
  const track = Object.assign(new EventTarget(), {
    kind: "audio", readyState: "live", muted: false, enabled: true, stop: vi.fn(),
  }) as unknown as MediaStreamTrack;
  const getUserMedia = vi.fn();
  const close = vi.fn(async () => {});
  const addModule = vi.fn(async () => {});
  const source = { connect: vi.fn(), disconnect: vi.fn() };
  const createMediaStreamSource = vi.fn(() => source);
  const port = {
    onmessage: null as null | ((event: { data: unknown }) => void),
    postMessage: vi.fn(() => port.onmessage?.({ data: { type: "flushed" } })),
    close: vi.fn(),
  };
  const frame = (pcm: Int16Array) => port.onmessage?.({ data: pcm.buffer });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("MediaStream", class {
    constructor(readonly tracks: MediaStreamTrack[]) {}
    getAudioTracks() { return this.tracks; }
  });
  vi.stubGlobal("AudioContext", vi.fn(() => ({
    state: "running", sampleRate: 48_000, audioWorklet: { addModule }, close,
    createMediaStreamSource,
    createGain: () => ({ gain: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() }),
  })));
  vi.stubGlobal("AudioWorkletNode", vi.fn(() => ({ port, connect: vi.fn(), disconnect: vi.fn() })));
  const onInterim = vi.fn();
  const onFinal = vi.fn();
  const onError = vi.fn();
  const asr = new MeetingAsr({ meetingId: "room", title: "项目例会", sessionToken: "test", onInterim, onFinal, onError });
  sessions.push(asr);
  return { asr, onInterim, onFinal, onError, frame, getUserMedia, close, addModule, createMediaStreamSource, track, port };
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_EDITION", "cloud");
  vi.stubGlobal("WebSocket", Socket);
});

afterEach(() => {
  sessions.splice(0).forEach((session) => session.destroy());
  Socket.instances = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("uses one borrowed mic, retains only confirmed text and waits for the PCM tail and server receipt", async () => {
  const f = setup();
  const opening = f.asr.start(f.track);
  expect(f.asr.start(f.track)).toBe(opening);
  await opening;
  const socket = Socket.instances[0]!;
  expect(socket.url).toBe("ws://localhost/chat/asr-draft");
  expect(socket.protocols).toEqual(["bearer.test"]);
  expect(f.getUserMedia).not.toHaveBeenCalled();
  expect(f.createMediaStreamSource).toHaveBeenCalledWith(expect.objectContaining({ tracks: [f.track] }));
  const pcm = new Int16Array(1280).fill(123);
  const tail = Int16Array.of(-7, 42);
  f.frame(pcm);
  socket.receive("asr.partial", "项目");
  expect(f.onInterim).toHaveBeenLastCalledWith("项目");
  expect(f.onFinal).not.toHaveBeenCalled();
  socket.receive("asr.final", "项目进展。");
  expect(f.onInterim).toHaveBeenLastCalledWith("");
  f.port.postMessage.mockImplementation(() => {
    f.frame(tail);
    f.port.onmessage?.({ data: { type: "flushed" } });
  });
  const stopped = f.asr.stop();
  // MeetingCall.finish releases the physical device immediately, before the ASR ACK.
  Object.assign(f.track, { readyState: "ended" });
  expect(f.asr.stop()).toBe(stopped);
  const done = vi.fn();
  void stopped.then(done);
  await vi.waitFor(() => expect(socket.sent).toEqual([START, pcm.buffer, tail.buffer, FINISH]));
  socket.receive("asr.final", "下周交付。");
  await Promise.resolve();
  expect(done).not.toHaveBeenCalled();
  socket.receive("asr.finished");
  await stopped;
  expect(f.onFinal).toHaveBeenCalledTimes(2);
  expect(f.onFinal).toHaveBeenLastCalledWith({ id: expect.any(String), text: "下周交付。", at: expect.any(Number) });
  expect(f.onFinal.mock.calls[0]![0].id).not.toBe(f.onFinal.mock.calls[1]![0].id);
  expect(f.onError).not.toHaveBeenCalled();
  expect(f.track.stop).not.toHaveBeenCalled();
  expect(f.close).toHaveBeenCalledOnce();
});

it.each([{ enabled: false }, { muted: true }, { readyState: "ended" }, { kind: "video" }])(
  "rejects inaccessible tracks without opening ASR or prompting again (%j)", async (state) => {
    const f = setup();
    Object.assign(f.track, state);
    await expect(f.asr.start(f.track)).rejects.toThrow("麦克风");
    expect(f.onError).toHaveBeenCalledOnce();
    expect(Socket.instances).toHaveLength(0);
    expect(f.getUserMedia).not.toHaveBeenCalled();
    expect(f.track.stop).not.toHaveBeenCalled();
  },
);

it("drops muted frames and serializes a quick restart behind the prior turn's final", async () => {
  const f = setup();
  await f.asr.start(f.track);
  const socket = Socket.instances[0]!;
  f.track.enabled = false;
  f.frame(Int16Array.of(99));
  await vi.waitFor(() => expect(socket.sent).toEqual([START, FINISH]));
  f.track.enabled = true;
  const restarted = f.asr.start(f.track);
  expect(Socket.instances).toHaveLength(1);
  socket.receive("asr.final", "上一句");
  socket.receive("asr.finished");
  await restarted;
  expect(Socket.instances).toHaveLength(2);
  expect(f.onFinal).toHaveBeenCalledOnce();
  f.asr.destroy();
  Socket.instances[1]!.receive("asr.final", "已离开");
  expect(f.onFinal).toHaveBeenCalledOnce();
  expect(f.track.stop).not.toHaveBeenCalled();
});

it("cancels worklet startup without sending audio or stopping the meeting track", async () => {
  const f = setup();
  f.addModule.mockReturnValue(new Promise(() => {}));
  const opening = f.asr.start(f.track);
  await vi.waitFor(() => expect(f.addModule).toHaveBeenCalledOnce());
  await f.asr.stop();
  await opening;
  expect(Socket.instances[0]!.sent).toEqual([]);
  expect(f.close).toHaveBeenCalledOnce();
  expect(f.track.stop).not.toHaveBeenCalled();
  expect(f.onError).not.toHaveBeenCalled();
});

it.each(["disconnect", "backpressure", "ended"])("reports %s once and releases the graph", async (reason) => {
  const f = setup();
  await f.asr.start(f.track);
  const socket = Socket.instances[0]!;
  if (reason === "backpressure") {
    socket.bufferedAmount = 32_000;
    f.frame(Int16Array.of(22));
    expect(socket.sent).toEqual([START]);
  } else if (reason === "ended") {
    f.track.dispatchEvent(new Event("ended"));
    await vi.waitFor(() => expect(socket.sent).toContain(FINISH));
    socket.receive("asr.final", "已收音");
    socket.receive("asr.finished");
    expect(f.onFinal).toHaveBeenCalledOnce();
  } else socket.close();
  await vi.waitFor(() => expect(f.onError).toHaveBeenCalledOnce());
  await f.asr.stop();
  expect(f.close).toHaveBeenCalledOnce();
  expect(f.track.stop).not.toHaveBeenCalled();
});

it("reports quota failure as personal to this transcriber and never retries without a request", async () => {
  const f = setup();
  await f.asr.start(f.track);
  const socket = Socket.instances[0]!;
  socket.dispatchEvent(new MessageEvent("message", {
    data: JSON.stringify({ type: "asr.error", reason: "CREDIT_REQUIRED" }),
  }));
  await vi.waitFor(() => expect(f.onError).toHaveBeenCalledWith(expect.stringContaining("我的转录因额度不足")));
  await f.asr.stop();
  expect(f.onFinal).not.toHaveBeenCalled();
  expect(f.track.stop).not.toHaveBeenCalled();
  expect(Socket.instances).toHaveLength(1);
});

it("destroy during graceful stop cancels the transport even before the stop microtask", async () => {
  const f = setup();
  await f.asr.start(f.track);
  const stopped = f.asr.stop();
  f.asr.destroy();
  await stopped;
  expect(Socket.instances[0]?.readyState).toBe(3);
  await vi.waitFor(() => expect(f.close).toHaveBeenCalledOnce());
  expect(f.onError).not.toHaveBeenCalled();
  expect(f.track.stop).not.toHaveBeenCalled();
});

it("stops on hardware mute and avoids sending queued samples even when the track remains live", async () => {
  const f = setup();
  await f.asr.start(f.track);
  Object.assign(f.track, { muted: true });
  f.track.dispatchEvent(new Event("mute"));
  f.frame(Int16Array.of(33));
  const socket = Socket.instances[0]!;
  await vi.waitFor(() => expect(socket.sent).toEqual([START, FINISH]));
  socket.receive("asr.finished");
  await f.asr.stop();
  expect(f.onError).toHaveBeenCalledOnce();
  expect(f.track.stop).not.toHaveBeenCalled();
});

it("bounds a stalled provider and never promotes a hypothesis to a final", async () => {
  vi.useFakeTimers();
  const f = setup();
  await f.asr.start(f.track);
  const socket = Socket.instances[0]!;
  socket.receive("asr.partial", "未确认");
  const stopped = f.asr.stop();
  await vi.advanceTimersByTimeAsync(20_000);
  await stopped;
  expect(f.onError).toHaveBeenCalledOnce();
  expect(f.onFinal).not.toHaveBeenCalled();
  expect(f.onInterim).toHaveBeenLastCalledWith("");
  expect(socket.readyState).toBe(3);
});

it("follows desktop policy for both preview and final, without any cloud fallback", async () => {
  vi.stubEnv("NEXT_PUBLIC_EDITION", "local");
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ transport: "local" }))
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(Response.json({ ok: true, text: "本地" }))
    .mockResolvedValueOnce(Response.json({ ok: true, text: "本地定稿" }));
  vi.stubGlobal("fetch", request);
  const f = setup();
  await f.asr.start(f.track);
  for (let i = 0; i < 10; i++) f.frame(new Int16Array(1280).fill(600));
  await vi.waitFor(() => expect(f.onInterim).toHaveBeenCalledWith("本地"));
  expect(f.onFinal).not.toHaveBeenCalled();
  await f.asr.stop();
  expect(f.onFinal).toHaveBeenCalledWith(expect.objectContaining({ text: "本地定稿" }));
  expect(f.onError).not.toHaveBeenCalled();
  expect(request.mock.calls.map(([url]) => url)).toEqual(["/_core/voice/route", ...Array(3).fill("/_core/audio/transcribe")]);
  expect(Socket.instances).toHaveLength(0);
  expect(f.track.stop).not.toHaveBeenCalled();
});

it.each(["missing", "unavailable"])("never sends local speech elsewhere when the route is %s", async (reason) => {
  vi.stubEnv("NEXT_PUBLIC_EDITION", "local");
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  vi.stubGlobal("fetch", vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ transport: reason === "missing" ? "local" : reason }))
    .mockResolvedValueOnce(Response.json({ ok: false, code: "SENSEVOICE_NOT_INSTALLED" })));
  const f = setup();
  await expect(f.asr.start(f.track)).rejects.toThrow(/模型/);
  expect(f.onError).toHaveBeenCalledOnce();
  expect(f.addModule).not.toHaveBeenCalled();
  expect(Socket.instances).toHaveLength(0);
});

it("coalesces repeated partials but keeps a correction and the next identical utterance", async () => {
  const f = setup();
  await f.asr.start(f.track);
  const socket = Socket.instances[0]!;
  for (const draft of ["预算", " 预算 ", "预审", "预审"]) socket.receive("asr.partial", draft);
  socket.receive("asr.final", "预审");
  socket.receive("asr.partial", "预审");
  expect(f.onInterim.mock.calls).toEqual([["预算"], ["预审"], [""], ["预审"]]);
  expect(f.onFinal).toHaveBeenCalledOnce();
});

it("resets the utterance anchor after the recognizer withdraws a draft", async () => {
  vi.useFakeTimers();
  const f = setup();
  await f.asr.start(f.track);
  const socket = Socket.instances[0]!;
  socket.receive("asr.partial", "误识别");
  socket.receive("asr.partial", " ");
  vi.advanceTimersByTime(6000);
  const at = Date.now();
  socket.receive("asr.partial", "下周");
  vi.advanceTimersByTime(900);
  socket.receive("asr.final", "下周上线。");
  expect(f.onFinal).toHaveBeenCalledWith(expect.objectContaining({ text: "下周上线。", at }));
});

it("warns that the last words are unconfirmed if disconnected mid-utterance", async () => {
  const f = setup();
  await f.asr.start(f.track);
  const socket = Socket.instances[0]!;
  socket.receive("asr.partial", "我来");
  socket.close();
  await vi.waitFor(() => expect(f.onError).toHaveBeenCalledWith(expect.stringContaining("最后一句尚未确认")));
  expect(f.onFinal).not.toHaveBeenCalled();
  expect(f.onInterim).toHaveBeenLastCalledWith("");
});

function localSetup() {
  vi.spyOn(local, "requiresLocalDictation").mockReturnValue(true);
  vi.spyOn(local, "desktopDictationRoute").mockResolvedValue("local");
  vi.spyOn(local, "prepareLocalDictation").mockResolvedValue("ready");
  return setup();
}

it("accepts a final during drain but rejects obsolete local callbacks after a restart", async () => {
  const f = localSetup();
  const provider = vi.spyOn(local, "localDictation").mockImplementation((_rate, _language, listener) => ({
    push: vi.fn(), cancel: vi.fn(), finish: async () => listener.transcript("末句", true),
  }));
  await f.asr.start(f.track);
  await f.asr.stop();
  await f.asr.start(f.track);
  provider.mock.calls[0]![2].transcript("旧回调", true);
  expect(f.onFinal).toHaveBeenCalledOnce();
  expect(f.onFinal).toHaveBeenCalledWith(expect.objectContaining({ text: "末句" }));
});

it("releases the borrowed PCM graph when the local engine fails to initialize", async () => {
  const f = localSetup();
  vi.spyOn(local, "localDictation").mockImplementation(() => { throw new Error("初始化失败"); });
  await expect(f.asr.start(f.track)).rejects.toThrow();
  expect(f.close).toHaveBeenCalledOnce();
  expect(f.track.stop).not.toHaveBeenCalled();
  expect(Socket.instances).toHaveLength(0);
});
