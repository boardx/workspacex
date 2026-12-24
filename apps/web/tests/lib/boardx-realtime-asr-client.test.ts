import { beforeEach, describe, expect, it, vi } from "vitest";
import { LiveRecordingError } from "@/lib/live-recording";
import { openBoardxRealtimeAsr } from "@/lib/BoardxRealtimeAsrClient";

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  readonly OPEN = 1;
  readyState = 0;
  bufferedAmount = 0;
  sent: unknown[] = [];
  binaryType = "";
  constructor(readonly url: string) { super(); }
  send(value: unknown) { this.sent.push(value); }
  close() { this.readyState = 3; this.dispatchEvent(new Event("close")); }
  open() { this.readyState = 1; this.dispatchEvent(new Event("open")); }
  message(value: unknown) { this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(value) })); }
}

describe("BoardxRealtimeAsrClient", () => {
  it("keeps graceful tail finalization after the startup signal is aborted during recording", async () => {
    const abort = new AbortController();
    let transport!: FakeSocket;
    const onFinal = vi.fn();
    const opening = openBoardxRealtimeAsr("session-1", {
      signal: abort.signal,
      issueTicket: async () => ({ captureId: "capture-1", ticket: "ticket", expiresAt: "2026-08-12T08:00:00Z", websocketPath: "/stream" }),
      createSocket: (url) => { transport = new FakeSocket(url); queueMicrotask(() => transport.open()); return transport as unknown as WebSocket; },
      capture: async () => capture,
      handlers: { onInterim: vi.fn(), onFinal, onState: vi.fn(), onError: vi.fn() },
    });
    await vi.waitFor(() => expect(transport.sent).toContain(JSON.stringify({ type: "start" })));
    transport.message({ type: "ready", captureId: "capture-1" });
    const handle = await opening;
    abort.abort();
    const stopped = handle.stop();
    void stopped.catch(() => undefined);
    await vi.waitFor(() => expect(transport.sent).toContain(JSON.stringify({ type: "stop" })));
    transport.message({ type: "final", captureId: "capture-1", segmentId: "tail", ordinal: 1, text: "最后一句", startMs: 0, endMs: 1000 });
    transport.message({ type: "completed", captureId: "capture-1" });
    await stopped;
    expect(onFinal).toHaveBeenCalledWith(expect.objectContaining({ text: "最后一句" }));
  });
  it("cancels a pending ticket without opening a late socket", async () => {
    const abort = new AbortController();
    let resolveTicket!: (value: { captureId: string; ticket: string; expiresAt: string; websocketPath: string }) => void;
    const createSocket = vi.fn();
    const released: string[] = [];
    const opening = openBoardxRealtimeAsr("session-1", {
      signal: abort.signal,
      issueTicket: () => new Promise((resolve) => { resolveTicket = resolve; }),
      createSocket,
      cleanupCapture: async (_session, _token, captureId) => { released.push(captureId!); },
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError: vi.fn() },
    });
    const rejection = expect(opening).rejects.toThrow("ASR_START_CANCELLED");
    abort.abort();
    await rejection;
    resolveTicket({ captureId: "late", ticket: "ticket", expiresAt: "2026-08-12T08:00:00Z", websocketPath: "/stream" });
    await vi.waitFor(() => expect(released).toEqual(["late"]));
    expect(createSocket).not.toHaveBeenCalled();
  });
  it("settles cancellation while microphone permission is pending and stops a late stream", async () => {
    const abort = new AbortController();
    let transport!: FakeSocket;
    let resolveCapture!: (value: { onFrame: () => void; stop: () => Promise<void>; sourceSampleRate: number }) => void;
    const lateStop = vi.fn(async () => undefined);
    const captureFactory = vi.fn(() => new Promise<{ onFrame: () => void; stop: () => Promise<void>; sourceSampleRate: number }>((resolve) => { resolveCapture = resolve; }));
    const opening = openBoardxRealtimeAsr("session-1", {
      signal: abort.signal,
      issueTicket: async () => ({ captureId: "capture-1", ticket: "ticket", expiresAt: "2026-08-12T08:00:00Z", websocketPath: "/stream" }),
      createSocket: (url) => { transport = new FakeSocket(url); queueMicrotask(() => transport.open()); return transport as unknown as WebSocket; },
      capture: captureFactory,
      cleanupCapture: async () => undefined,
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError: vi.fn() },
    });
    const rejection = expect(opening).rejects.toThrow();
    await vi.waitFor(() => expect(transport.sent).toContain(JSON.stringify({ type: "start" })));
    transport.message({ type: "ready", captureId: "capture-1" });
    await vi.waitFor(() => expect(captureFactory).toHaveBeenCalledOnce());
    abort.abort();
    await rejection;
    resolveCapture({ onFrame: () => undefined, stop: lateStop, sourceSampleRate: 48_000 });
    await vi.waitFor(() => expect(lateStop).toHaveBeenCalledOnce());
  });
  it("cancels provider startup before acquiring a microphone", async () => {
    const abort = new AbortController();
    let transport!: FakeSocket;
    const captureFactory = vi.fn();
    const opening = openBoardxRealtimeAsr("session-1", {
      signal: abort.signal,
      issueTicket: async () => ({ captureId: "capture-1", ticket: "ticket", expiresAt: "2026-08-12T08:00:00Z", websocketPath: "/stream" }),
      createSocket: (url) => { transport = new FakeSocket(url); queueMicrotask(() => transport.open()); return transport as unknown as WebSocket; },
      capture: captureFactory,
      cleanupCapture: () => new Promise(() => undefined),
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError: vi.fn() },
    });
    const rejection = expect(opening).rejects.toThrow();
    await vi.waitFor(() => expect(transport.sent).toContain(JSON.stringify({ type: "start" })));
    abort.abort();
    await rejection;
    expect(transport.readyState).toBe(3);
    expect(captureFactory).not.toHaveBeenCalled();
  });
  let socket: FakeSocket;
  const stopCapture = vi.fn().mockResolvedValue(undefined);
  const capture = { onFrame: vi.fn(), stop: stopCapture, sourceSampleRate: 48_000 };

  beforeEach(() => {
    stopCapture.mockReset().mockResolvedValue(undefined);
    capture.onFrame.mockClear();
  });

  async function openForStop(correction?: { from: string; to: string }) {
    return openBoardxRealtimeAsr("session-1", {
      correction,
      issueTicket: async () => ({ captureId: "capture-1", ticket: "ticket", expiresAt: "2026-08-12T08:00:00Z", websocketPath: "/stream" }),
      createSocket: (url) => { socket = new FakeSocket(url); queueMicrotask(() => { socket.open(); queueMicrotask(() => socket.message({ type: "ready", captureId: "capture-1" })); }); return socket as unknown as WebSocket; },
      capture: async () => capture,
      finishTimeoutMs: 50,
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError: vi.fn() },
    });
  }

  it("sends an explicit correction only in start and leaves the next capture unchanged", async () => {
    const handle = await openForStop({ from: "  Xy  ", to: "XY" });
    expect(socket.sent).toEqual([JSON.stringify({ type: "start", correction: { from: "Xy", to: "XY" } })]);
    expect(socket.url).not.toContain("Xy");
    socket.message({ type: "completed", captureId: "capture-1" });
    await handle.stop();
    const next = await openForStop();
    expect(socket.sent).toEqual([JSON.stringify({ type: "start" })]);
    socket.message({ type: "completed", captureId: "capture-1" });
    await next.stop();
  });

  it("rejects an invalid correction before reserving a capture", async () => {
    const issueTicket = vi.fn();
    await expect(openBoardxRealtimeAsr("session-1", {
      correction: { from: "  ", to: "XY" }, issueTicket,
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError: vi.fn() },
    })).rejects.toThrow();
    expect(issueTicket).not.toHaveBeenCalled();
  });

  it.each([["ticket", "cloud"], ["local-asr-test", "local"]])("reports the %s route before starting the microphone", async (ticket, expected) => {
    let transport!: FakeSocket;
    const onTransport = vi.fn();
    const captureFactory = vi.fn(async () => capture);
    const opening = openBoardxRealtimeAsr("session-1", {
      issueTicket: async () => ({ captureId: "capture-1", ticket, expiresAt: "2026-08-12T08:00:00Z", websocketPath: "/stream" }),
      createSocket: (url) => { transport = new FakeSocket(url); queueMicrotask(() => transport.open()); return transport as unknown as WebSocket; },
      capture: captureFactory,
      handlers: { onTransport, onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError: vi.fn() },
    });

    await vi.waitFor(() => expect(transport.sent).toContain(JSON.stringify({ type: "start" })));
    expect(onTransport).toHaveBeenCalledWith(expected);
    expect(captureFactory).not.toHaveBeenCalled();

    transport.message({ type: "ready", captureId: "capture-1" });
    const handle = await opening;
    expect(captureFactory).toHaveBeenCalledOnce();
    transport.message({ type: "completed", captureId: "capture-1" });
    await handle.stop();
  });

  it.each([
    { terminal: { type: "error", captureId: "capture-1", reason: "ASR_PROVIDER_UNAVAILABLE" }, expected: "ASR_PROVIDER_UNAVAILABLE" },
    { terminal: { type: "error", captureId: "capture-1", reason: "ASR_NOT_CONFIGURED" }, expected: "ASR_NOT_CONFIGURED" },
    { terminal: { type: "completed", captureId: "capture-1" }, expected: "completed before capture" },
    { terminal: null, expected: "CONNECTION_FAILED" },
  ])("stops a delayed microphone when the connection terminates during startup", async ({ terminal, expected }) => {
    let resolveCapture!: (value: typeof capture) => void;
    let currentSocket: FakeSocket | undefined;
    const captureFactory = vi.fn(() => new Promise<typeof capture>((resolve) => { resolveCapture = resolve; }));
    const onState = vi.fn();
    const opening = openBoardxRealtimeAsr("session-1", {
      issueTicket: async () => ({ captureId: "capture-1", ticket: "ticket", expiresAt: "2026-08-12T08:00:00Z", websocketPath: "/stream" }),
      createSocket: (url) => { currentSocket = socket = new FakeSocket(url); queueMicrotask(() => currentSocket?.open()); return currentSocket as unknown as WebSocket; },
      capture: captureFactory,
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState, onError: vi.fn() },
    });
    await vi.waitFor(() => expect(currentSocket?.sent).toContain(JSON.stringify({ type: "start" })));
    currentSocket?.message({ type: "ready", captureId: "capture-1" });
    await vi.waitFor(() => expect(captureFactory).toHaveBeenCalledOnce());
    if (terminal) currentSocket?.message(terminal); else currentSocket?.close();

    resolveCapture(capture);

    await expect(opening).rejects.toThrow(expected);
    expect(stopCapture).toHaveBeenCalledOnce();
    expect(onState).not.toHaveBeenCalledWith("recording");
  });

  it("preserves the startup terminal error when delayed microphone cleanup rejects", async () => {
    let resolveCapture!: (value: typeof capture) => void;
    let currentSocket: FakeSocket | undefined;
    const rejectingStop = vi.fn().mockRejectedValue(new Error("audio context closed"));
    const captureFactory = vi.fn(() => new Promise<typeof capture>((resolve) => { resolveCapture = resolve; }));
    const opening = openBoardxRealtimeAsr("session-1", {
      issueTicket: async () => ({ captureId: "capture-1", ticket: "ticket", expiresAt: "2026-08-12T08:00:00Z", websocketPath: "/stream" }),
      createSocket: (url) => { currentSocket = socket = new FakeSocket(url); queueMicrotask(() => currentSocket?.open()); return currentSocket as unknown as WebSocket; },
      capture: captureFactory,
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError: vi.fn() },
    });
    await vi.waitFor(() => expect(currentSocket?.sent).toContain(JSON.stringify({ type: "start" })));
    currentSocket?.message({ type: "ready", captureId: "capture-1" });
    await vi.waitFor(() => expect(captureFactory).toHaveBeenCalledOnce());
    currentSocket?.message({ type: "error", captureId: "capture-1", reason: "ASR_PROVIDER_UNAVAILABLE" });

    resolveCapture({ ...capture, stop: rejectingStop });

    await expect(opening).rejects.toThrow("ASR_PROVIDER_UNAVAILABLE");
    expect(rejectingStop).toHaveBeenCalledOnce();
  });

  it("accepts completion received before stop and does not send a second stop", async () => {
    const handle = await openForStop();
    socket.message({ type: "completed", captureId: "capture-1" });
    socket.close();
    await expect(handle.stop()).resolves.toBeUndefined();
    expect(socket.sent).not.toContain(JSON.stringify({ type: "stop" }));
    expect(stopCapture).toHaveBeenCalledOnce();
  });

  it("duplicate stops wait for the same server completion", async () => {
    const handle = await openForStop();
    const first = handle.stop();
    const second = handle.stop();
    expect(second).toBe(first);
    await Promise.resolve();
    socket.message({ type: "completed", captureId: "capture-1" });
    await Promise.all([first, second]);
    expect(stopCapture).toHaveBeenCalledOnce();
  });

  it("bounds an unresponsive stop and closes its resources", async () => {
    const handle = await openForStop();
    await expect(handle.stop()).rejects.toThrow("FINISH_TIMEOUT");
    expect(socket.readyState).toBe(3);
    expect(stopCapture).toHaveBeenCalledOnce();
  });

  it("does not convert an interrupted stop into success", async () => {
    const handle = await openForStop();
    const stopping = handle.stop();
    const rejected = expect(stopping).rejects.toThrow();
    socket.close();
    await rejected;
    expect(stopCapture).toHaveBeenCalledOnce();
  });

  it("closes the socket even when microphone shutdown rejects", async () => {
    const handle = await openForStop();
    stopCapture.mockRejectedValueOnce(new Error("audio context closed"));
    await expect(handle.stop()).rejects.toThrow("audio context closed");
    expect(socket.readyState).toBe(3);
    expect(stopCapture).toHaveBeenCalledOnce();
  });

  it("retains provider failure received before stop", async () => {
    const handle = await openForStop();
    socket.message({ type: "error", captureId: "capture-1", reason: "ASR_PROVIDER_UNAVAILABLE" });
    await expect(handle.stop()).rejects.toThrow("ASR_PROVIDER_UNAVAILABLE");
    expect(socket.readyState).toBe(3);
  });

  it("uses a one-time ticket, sends start, and only publishes BoardX events", async () => {
    const onInterim = vi.fn();
    const onFinal = vi.fn();
    const onLevel = vi.fn();
    let frameListener: ((frame: ArrayBuffer) => void) | undefined;
    const selectedCapture = {
      sourceSampleRate: 48_000,
      stop: stopCapture,
      onFrame: vi.fn((listener: (frame: ArrayBuffer) => void) => { frameListener = listener; }),
    };
    const captureFactory = vi.fn(async () => selectedCapture);
    const opening = openBoardxRealtimeAsr("session-1", {
      sessionToken: "jwt",
      deviceId: "mic-external",
      issueTicket: vi.fn().mockResolvedValue({
        captureId: "capture-1", ticket: "one-time", expiresAt: "2026-08-12T08:00:00Z",
        websocketPath: "/recording/realtime-asr/sessions/session-1/captures/capture-1/stream",
      }),
      createSocket: (url) => { socket = new FakeSocket(url); queueMicrotask(() => { socket.open(); queueMicrotask(() => socket.message({ type: "ready", captureId: "capture-1" })); }); return socket as unknown as WebSocket; },
      capture: captureFactory,
      handlers: { onInterim, onFinal, onLevel, onState: vi.fn(), onError: vi.fn() },
    });
    await vi.waitFor(() => expect(socket!.sent).toContain(JSON.stringify({ type: "start" })));
    const handle = await opening;
    expect(captureFactory).toHaveBeenCalledWith({ deviceId: "mic-external", signal: expect.any(AbortSignal) });
    expect(socket!.url).toContain("ticket=one-time");
    expect(socket!.sent[0]).toBe(JSON.stringify({ type: "start" }));

    socket!.message({ type: "interim", captureId: "capture-1", text: "正在" });
    socket!.message({ type: "final", captureId: "capture-1", segmentId: "segment-1", ordinal: 1,
      text: "正在转录", startMs: 0, endMs: 900 });
    expect(onInterim).toHaveBeenCalledWith("正在");
    expect(onFinal).toHaveBeenCalledWith(expect.objectContaining({ segmentId: "segment-1", text: "正在转录" }));

    const samples = new Int16Array([0x4000, -0x4000]);
    frameListener?.(samples.buffer);
    expect(onLevel).toHaveBeenCalledWith(1);
    expect(socket!.sent).toContain(samples.buffer);

    const stopping = handle.stop();
    expect(stopCapture).toHaveBeenCalled();
    await Promise.resolve();
    expect(socket!.sent).toContain(JSON.stringify({ type: "stop" }));
    socket!.message({ type: "completed", captureId: "capture-1" });
    await stopping;
  });

  it("fails fast instead of queueing more than one second of audio", async () => {
    const onError = vi.fn();
    let frameListener: ((frame: ArrayBuffer) => void) | undefined;
    const opening = openBoardxRealtimeAsr("session-1", {
      issueTicket: async () => ({ captureId: "capture-1", ticket: "ticket", expiresAt: "2026-08-12T08:00:00Z", websocketPath: "/stream" }),
      createSocket: (url) => { socket = new FakeSocket(url); queueMicrotask(() => { socket.open(); queueMicrotask(() => socket.message({ type: "ready", captureId: "capture-1" })); }); return socket as unknown as WebSocket; },
      capture: async () => ({
        sourceSampleRate: 48_000,
        stop: stopCapture,
        onFrame: (listener) => { frameListener = listener; },
      }),
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError },
    });
    await vi.waitFor(() => expect(socket.sent).toContain(JSON.stringify({ type: "start" })));
    await opening;
    socket.bufferedAmount = 32_001;

    const frame = new Uint8Array(2_560).buffer;
    frameListener?.(frame);

    expect(socket.sent).not.toContain(frame);
    expect(onError).toHaveBeenCalledWith("AUDIO_BACKPRESSURE");
    expect(socket.readyState).toBe(3);
  });

  it("clears the live level after capture flushes a nonzero tail frame during stop", async () => {
    const onLevel = vi.fn();
    let frameListener: ((frame: ArrayBuffer) => void) | undefined;
    const tail = new Int16Array([0x4000, -0x4000]).buffer;
    const selectedCapture = {
      sourceSampleRate: 48_000,
      onFrame: vi.fn((listener: (frame: ArrayBuffer) => void) => { frameListener = listener; }),
      stop: vi.fn(async () => { frameListener?.(tail); }),
    };
    const handle = await openBoardxRealtimeAsr("session-1", {
      issueTicket: async () => ({ captureId: "capture-1", ticket: "ticket", expiresAt: "2026-08-12T08:00:00Z", websocketPath: "/stream" }),
      createSocket: (url) => { socket = new FakeSocket(url); queueMicrotask(() => { socket.open(); queueMicrotask(() => socket.message({ type: "ready", captureId: "capture-1" })); }); return socket as unknown as WebSocket; },
      capture: async () => selectedCapture,
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onLevel, onState: vi.fn(), onError: vi.fn() },
    });

    const stopping = handle.stop();
    await vi.waitFor(() => expect(onLevel).toHaveBeenCalledWith(1));
    socket.message({ type: "completed", captureId: "capture-1" });
    await stopping;

    expect(onLevel).toHaveBeenLastCalledWith(0);
  });

  it("releases the microphone and socket when the server reports an error", async () => {
    const onError = vi.fn();
    const handlePromise = openBoardxRealtimeAsr("session-1", {
      issueTicket: vi.fn().mockResolvedValue({
        captureId: "capture-1", ticket: "one-time", expiresAt: "2026-08-12T08:00:00Z",
        websocketPath: "/recording/realtime-asr/sessions/session-1/captures/capture-1/stream",
      }),
      createSocket: (url) => { socket = new FakeSocket(url); queueMicrotask(() => { socket.open(); queueMicrotask(() => socket.message({ type: "ready", captureId: "capture-1" })); }); return socket as unknown as WebSocket; },
      capture: async () => capture,
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError },
    });
    await handlePromise;

    socket!.message({ type: "error", captureId: "capture-1", reason: "ASR_PROVIDER_UNAVAILABLE" });
    await vi.waitFor(() => expect(stopCapture).toHaveBeenCalledOnce());
    expect(socket!.readyState).toBe(3);
    expect(onError).toHaveBeenCalledWith("ASR_PROVIDER_UNAVAILABLE");
  });

  it("releases the microphone when the BoardX socket closes unexpectedly", async () => {
    const onError = vi.fn();
    const onState = vi.fn();
    await openBoardxRealtimeAsr("session-1", {
      issueTicket: vi.fn().mockResolvedValue({
        captureId: "capture-1", ticket: "one-time", expiresAt: "2026-08-12T08:00:00Z",
        websocketPath: "/recording/realtime-asr/sessions/session-1/captures/capture-1/stream",
      }),
      createSocket: (url) => { socket = new FakeSocket(url); queueMicrotask(() => { socket.open(); queueMicrotask(() => socket.message({ type: "ready", captureId: "capture-1" })); }); return socket as unknown as WebSocket; },
      capture: async () => capture,
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState, onError },
    });

    socket!.close();

    await vi.waitFor(() => expect(stopCapture).toHaveBeenCalledOnce());
    expect(onState).toHaveBeenCalledWith("error");
    expect(onError).toHaveBeenCalledWith("CONNECTION_FAILED");
  });

  it("cancels while failed-startup cleanup is already stalled", async () => {
    const abort = new AbortController();
    let cleaning = false;
    const opening = openBoardxRealtimeAsr("session-1", {
      signal: abort.signal,
      issueTicket: async () => ({ captureId: "capture-1", ticket: "ticket", expiresAt: "2026-08-12T08:00:00Z", websocketPath: "/stream" }),
      createSocket: (url) => {
        socket = new FakeSocket(url);
        queueMicrotask(() => socket.dispatchEvent(new Event("error")));
        return socket as unknown as WebSocket;
      },
      cleanupCapture: () => { cleaning = true; return new Promise(() => undefined); },
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError: vi.fn() },
    });
    const rejection = expect(opening).rejects.toThrow("personal_realtime_asr_handshake_failed");
    await vi.waitFor(() => expect(cleaning).toBe(true));
    abort.abort();
    await rejection;
    expect(socket!.readyState).toBe(3);
  });

  it("releases the capture reserved by a ticket when the WebSocket handshake fails", async () => {
    const cleanupCapture = vi.fn().mockResolvedValue(undefined);

    await expect(openBoardxRealtimeAsr("session-1", {
      sessionToken: "jwt",
      issueTicket: vi.fn().mockResolvedValue({
        captureId: "capture-1", ticket: "one-time", expiresAt: "2026-08-12T08:00:00Z",
        websocketPath: "/recording/realtime-asr/sessions/session-1/captures/capture-1/stream",
      }),
      createSocket: (url) => {
        socket = new FakeSocket(url);
        queueMicrotask(() => socket.dispatchEvent(new Event("error")));
        return socket as unknown as WebSocket;
      },
      cleanupCapture,
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError: vi.fn() },
    })).rejects.toThrow("personal_realtime_asr_handshake_failed");

    expect(cleanupCapture).toHaveBeenCalledOnce();
    expect(cleanupCapture).toHaveBeenCalledWith("session-1", "jwt", "capture-1");
    expect(socket!.readyState).toBe(3);
  });

  it("does not stop another active capture when ticket issuance is rejected", async () => {
    const cleanupCapture = vi.fn().mockResolvedValue(undefined);

    await expect(openBoardxRealtimeAsr("session-1", {
      sessionToken: "jwt",
      issueTicket: vi.fn().mockRejectedValue(new Error("CAPTURE_ALREADY_ACTIVE")),
      createSocket: vi.fn(),
      cleanupCapture,
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError: vi.fn() },
    })).rejects.toThrow("CAPTURE_ALREADY_ACTIVE");

    expect(cleanupCapture).not.toHaveBeenCalled();
  });

  it("releases the reserved capture when microphone startup fails", async () => {
    const cleanupCapture = vi.fn().mockResolvedValue(undefined);

    await expect(openBoardxRealtimeAsr("session-1", {
      sessionToken: "jwt",
      issueTicket: vi.fn().mockResolvedValue({
        captureId: "capture-1", ticket: "one-time", expiresAt: "2026-08-12T08:00:00Z",
        websocketPath: "/recording/sessions/session-1/asr-stream?captureId=capture-1",
      }),
      createSocket: (url) => { socket = new FakeSocket(url); queueMicrotask(() => { socket.open(); queueMicrotask(() => socket.message({ type: "ready", captureId: "capture-1" })); }); return socket as unknown as WebSocket; },
      capture: vi.fn().mockRejectedValue(new Error("microphone denied")),
      cleanupCapture,
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError: vi.fn() },
    })).rejects.toThrow("microphone denied");

    expect(cleanupCapture).toHaveBeenCalledOnce();
    expect(socket!.readyState).toBe(3);
  });

  it("preserves the handshake error when capture cleanup also fails", async () => {
    const cleanupCapture = vi.fn().mockRejectedValue(new Error("cleanup failed"));

    await expect(openBoardxRealtimeAsr("session-1", {
      issueTicket: vi.fn().mockResolvedValue({
        captureId: "capture-1", ticket: "one-time", expiresAt: "2026-08-12T08:00:00Z",
        websocketPath: "/recording/sessions/session-1/asr-stream?captureId=capture-1",
      }),
      createSocket: (url) => {
        socket = new FakeSocket(url);
        queueMicrotask(() => socket.dispatchEvent(new Event("error")));
        return socket as unknown as WebSocket;
      },
      cleanupCapture,
      handlers: { onInterim: vi.fn(), onFinal: vi.fn(), onState: vi.fn(), onError: vi.fn() },
    })).rejects.toThrow("personal_realtime_asr_handshake_failed");

    expect(cleanupCapture).toHaveBeenCalledOnce();
  });
});

// Exercise races at the transport boundary without using a real microphone or provider.
describe("personal ASR transport lifecycle", () => {
  const ticket = { captureId: "current", ticket: "once", expiresAt: "2026-12-18T08:00:00Z", websocketPath: "/stream" };
  const complete = { type: "completed", captureId: ticket.captureId };

  function setup(overrides: Partial<Parameters<typeof openBoardxRealtimeAsr>[1]> = {}, sendReady = true) {
    const socket = new FakeSocket("ws://localhost/stream");
    const handlers = {
      onError: vi.fn(), onState: vi.fn(), onInterim: vi.fn(), onFinal: vi.fn(), onFlow: vi.fn(),
    };
    const cleanup = vi.fn(async () => undefined);
    const stop = vi.fn(async () => undefined);
    let publish!: (frame: ArrayBuffer) => void;
    let failCapture!: (error: LiveRecordingError) => void;
    const capture = vi.fn(async () => ({
      sourceSampleRate: 48_000, stop,
      onFrame(listener: typeof publish) { publish = listener; },
      onError(listener: typeof failCapture) { failCapture = listener; },
    }));
    const createSocket = vi.fn(() => {
      queueMicrotask(() => {
        socket.open();
        if (sendReady) queueMicrotask(() => socket.message({ type: "ready", captureId: ticket.captureId }));
      });
      return socket as unknown as WebSocket;
    });
    const opening = openBoardxRealtimeAsr("personal", {
      sessionToken: "token",
      issueTicket: async () => ticket,
      createSocket, cleanupCapture: cleanup, handlers, capture, ...overrides,
    });
    return {
      opening, socket, handlers, stop, cleanup, createSocket, capture,
      frame: (bytes = 2_560) => publish(new ArrayBuffer(bytes)),
      failCapture: (error: LiveRecordingError) => failCapture(error),
    };
  }

  it("bounds a hung reservation and releases only its late capture", async () => {
    let resolveTicket!: (value: typeof ticket) => void;
    const { opening, cleanup, createSocket } = setup({
      handshakeTimeoutMs: 20,
      issueTicket: () => new Promise((resolve) => { resolveTicket = resolve; }),
    });
    await expect(opening).rejects.toThrow("START_TIMEOUT");
    resolveTicket(ticket);
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledWith("personal", "token", "current"));
    expect(createSocket).not.toHaveBeenCalled();
  });

  it("rejects cross-origin paths before disclosing the ticket or audio", async () => {
    const { opening, createSocket, cleanup } = setup({
      issueTicket: async () => ({ ...ticket, websocketPath: "//outside.invalid/stream" }),
    });
    await expect(opening).rejects.toThrow("PROTOCOL_ERROR");
    expect(createSocket).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledWith("personal", "token", "current");
  });

  it("releases a reservation if creating the socket throws and cleanup stalls", async () => {
    const cleanupCapture = vi.fn(() => new Promise<never>(() => undefined));
    const { opening } = setup({
      createSocket: () => { throw new Error("blocked"); },
      cleanupCapture, handshakeTimeoutMs: 20,
    });
    await expect(opening).rejects.toThrow("blocked");
    expect(cleanupCapture).toHaveBeenCalledWith("personal", "token", "current");
  });

  it("does not wait for the provider timer after early completion", async () => {
    const { opening, socket, capture } = setup({}, false);
    const rejection = expect(opening).rejects.toThrow("completed before capture");
    await vi.waitFor(() => expect(socket.sent).toHaveLength(1));
    socket.message(complete);
    await rejection;
    expect(capture).not.toHaveBeenCalled();
  });

  it("aborts unresolved capture when the provider fails without awaiting microphone permission", async () => {
    let signal: AbortSignal | undefined;
    const { opening, socket } = setup({
      capture: (options) => {
        signal = options?.signal;
        return new Promise<never>(() => undefined);
      },
    });
    const rejection = expect(opening).rejects.toThrow("ASR_PROVIDER_UNAVAILABLE");
    await vi.waitFor(() => expect(signal).toBeDefined());
    socket.message({ type: "error", reason: "ASR_PROVIDER_UNAVAILABLE", captureId: ticket.captureId });
    await rejection;
    expect(signal?.aborted).toBe(true);
  });

  it("refuses a ready event from another capture", async () => {
    const { opening, socket, capture } = setup({}, false);
    const rejection = expect(opening).rejects.toThrow("PROTOCOL_ERROR");
    await vi.waitFor(() => expect(socket.sent).toHaveLength(1));
    socket.message({ type: "ready", captureId: "other" });
    await rejection;
    expect(capture).not.toHaveBeenCalled();
  });

  it("keeps unrelated transcripts out of the current document", async () => {
    const { opening, socket, handlers } = setup();
    const handle = await opening;
    socket.message({ type: "final", captureId: "other", segmentId: "private", ordinal: 1,
      text: "unrelated", startMs: 0, endMs: 500 });
    expect(handlers.onFinal).not.toHaveBeenCalled();
    expect(handlers.onError).toHaveBeenCalledWith("PROTOCOL_ERROR");
    await expect(handle.stop()).rejects.toThrow("PROTOCOL_ERROR");
  });

  it("preserves the first terminal state across delayed messages and stop calls", async () => {
    const { opening, socket, handlers } = setup();
    const handle = await opening;
    socket.message(complete);
    socket.message({ type: "interim", captureId: ticket.captureId, text: "late" });
    socket.message({ type: "error", captureId: null, reason: "TICKET_INVALID" });
    await handle.stop();
    expect(handlers.onInterim).not.toHaveBeenCalled();
    expect(handlers.onError).not.toHaveBeenCalled();
    expect(handlers.onState.mock.calls.flat()).toEqual(["connecting", "recording", "idle"]);
  });

  it("surfaces microphone loss once and does not disguise it as a network error", async () => {
    const { opening, failCapture, handlers, stop, socket } = setup();
    const handle = await opening;
    failCapture(new LiveRecordingError({ kind: "no-microphone", message: "device disconnected" }));
    await expect(handle.stop()).rejects.toThrow("device disconnected");
    expect(handlers.onError.mock.calls.flat()).toEqual(["no-microphone"]);
    expect(handlers.onState).toHaveBeenLastCalledWith("error");
    expect(stop).toHaveBeenCalledOnce();
    expect(socket.readyState).toBe(3);
  });

  it.each(["write", "event"])("releases audio after a WebSocket %s failure", async (kind) => {
    const { opening, socket, frame, stop, handlers } = setup();
    const handle = await opening;
    if (kind === "write") {
      vi.spyOn(socket, "send").mockImplementation(() => { throw new Error("socket write failed"); });
      frame();
    } else {
      socket.dispatchEvent(new Event("error"));
    }
    await expect(handle.stop()).rejects.toThrow("CONNECTION_FAILED");
    expect(handlers.onError.mock.calls.flat()).toEqual(["CONNECTION_FAILED"]);
    expect(stop).toHaveBeenCalledOnce();
    expect(socket.readyState).toBe(3);
  });

  it("admits exactly one second and rejects a frame two bytes beyond the budget", async () => {
    const { opening, socket, frame, handlers } = setup();
    const handle = await opening;
    socket.bufferedAmount = 32_000 - 2_560;
    frame();
    expect(socket.sent).toHaveLength(2);
    socket.bufferedAmount += 2;
    frame();
    expect(socket.sent).toHaveLength(2);
    expect(handlers.onError).toHaveBeenCalledWith("AUDIO_BACKPRESSURE");
    await expect(handle.stop()).rejects.toThrow("AUDIO_BACKPRESSURE");
  });

  it("preserves actual backlog and source and only reports recovery of both queues", async () => {
    const { opening, socket, frame, handlers } = setup();
    await opening;
    socket.bufferedAmount = 12_800;
    frame();
    expect(handlers.onFlow).toHaveBeenLastCalledWith({ type: "flow", source: "browser", state: "slow", queuedMs: 400 });
    socket.message({ type: "flow", captureId: "current", source: "upstream", state: "slow", queuedMs: 444 });
    socket.bufferedAmount = 0;
    frame();
    expect(handlers.onFlow).toHaveBeenLastCalledWith(expect.objectContaining({ state: "slow" }));
    const recovered = { type: "flow", captureId: "current", source: "upstream", state: "normal", queuedMs: 120 };
    socket.message(recovered);
    expect(handlers.onFlow).toHaveBeenLastCalledWith(recovered);
    socket.message(complete);
  });

  it("keeps the first provider failure even if microphone shutdown stalls", async () => {
    const { opening, socket, stop, handlers } = setup({ finishTimeoutMs: 150 });
    stop.mockImplementation(() => new Promise<never>(() => undefined));
    const handle = await opening;
    const stopping = handle.stop();
    socket.message({ type: "error", reason: "ASR_PROVIDER_UNAVAILABLE", captureId: ticket.captureId });
    await expect(stopping).rejects.toThrow("ASR_PROVIDER_UNAVAILABLE");
    expect(handle.stop()).toBe(stopping);
    expect(handlers.onState).toHaveBeenLastCalledWith("error");
    expect(stop).toHaveBeenCalledOnce();
  });
});
