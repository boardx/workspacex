import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AidtDictationBridge } from "@/features/aidt/components/aidt-dictation-bridge";
import { openAsrDraftStream, type AsrDraftStreamHandlers } from "@/lib/live-asr-draft";

vi.mock("@/lib/live-asr-draft", () => ({ openAsrDraftStream: vi.fn() }));
vi.mock("@/lib/edition", () => ({ useEdition: () => "cloud" }));
vi.mock("@/lib/use-audio-input-devices", () => ({ useAudioInputDevices: () => ({
  devices: [], selectedDeviceId: "mic1", refresh: vi.fn(), select: vi.fn(),
}) }));
let handlers: AsrDraftStreamHandlers;
const stop = vi.fn(async () => {});
const frame = React.createRef<HTMLIFrameElement>();
beforeEach(() => {
  stop.mockResolvedValue(undefined);
  vi.stubGlobal("AudioContext", class {});
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn() } });
  vi.mocked(openAsrDraftStream).mockImplementation(async h => { handlers = h; return { stop }; });
  render(<><AidtDictationBridge frame={frame} sessionToken="private-token" locale="zh" /><iframe ref={frame} /></>);
});
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks();
  Reflect.deleteProperty(navigator, "mediaDevices");
});

async function start(source = frame.current!.contentWindow, origin = window.location.origin) {
  const postMessage = vi.fn();
  const port = { postMessage, close: vi.fn(), onmessage: null } as unknown as MessagePort;
  await act(async () => {
    window.dispatchEvent(new MessageEvent("message", {
      data: { type: "wsx:aidt-dictation", action: "start" },
      ports: [port], source, origin,
    }));
  });
  return { postMessage, send: (data: string) => act(() => { port.onmessage!(new MessageEvent("message", { data })); }) };
}

it("uses Chat's realtime stream and selected mic, flushing the last turn before closing", async () => {
  const first = await start();
  expect(openAsrDraftStream).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ sessionToken: "private-token", deviceId: "mic1" }));
  const busy = await start();
  expect(busy.postMessage).toHaveBeenCalledWith({ type: "busy" });
  act(() => handlers.onPartial("组员"));
  expect(first.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ partialText: "组员", addition: "" }));
  act(() => handlers.onFinal("组员发言"));
  first.send("stop");
  expect(stop).toHaveBeenCalledTimes(1);
  expect(first.postMessage).not.toHaveBeenCalledWith({ type: "finished" });
  act(() => { handlers.onFinal("最后一句"); handlers.onFinished(); });
  expect(first.postMessage).toHaveBeenLastCalledWith({ type: "finished" });
  expect(first.postMessage.mock.calls.map(([m]) => m.addition).filter(Boolean)).toEqual(["组员发言", "最后一句"]);
  expect(JSON.stringify(first.postMessage.mock.calls)).not.toContain("private-token");
});

it("rejects other windows and origins, and ignores late results after cancellation", async () => {
  await start(window); await start(frame.current!.contentWindow, "https://example.com");
  expect(openAsrDraftStream).not.toHaveBeenCalled();
  const first = await start();
  const old = handlers;
  first.send("cancel");
  act(() => { old.onFinal("取消的段落"); old.onFinished(); });
  const second = await start();
  act(() => { old.onFinal("过期段落"); handlers.onFinal("新段落"); });
  expect(second.postMessage.mock.calls.map(([m]) => m.addition).filter(Boolean)).toEqual(["新段落"]);
});

it("reports repeated startup failures without leaving the next attempt busy", async () => {
  vi.stubGlobal("AudioContext", undefined);
  for (let i = 0; i < 2; i++) {
    const attempt = await start();
    expect(attempt.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: "error" }));
  }
  expect(openAsrDraftStream).not.toHaveBeenCalled();
});

it.each(["during", "after"])("requires review on stop %s recovery, without treating a partial as final", async phase => {
  vi.useFakeTimers();
  try {
    const recording = await start();
    act(() => { handlers.onFinal("已确认"); handlers.onPartial("临时猜测"); });
    act(() => handlers.onError("ASR_PROVIDER_UNAVAILABLE"));
    expect(recording.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: "connecting", reconnecting: true }));
    if (phase === "after") {
      await act(async () => vi.advanceTimersByTimeAsync(1000));
      act(() => handlers.onFinal("恢复后"));
    }
    recording.send("stop");
    if (phase === "after") act(() => { handlers.onFinal("尾句"); handlers.onFinished(); });
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(openAsrDraftStream).toHaveBeenCalledTimes(phase === "after" ? 2 : 1);
    expect(recording.postMessage.mock.calls.map(([m]) => m.addition).filter(Boolean))
      .toEqual(phase === "after" ? ["已确认", "恢复后", "尾句"] : ["已确认"]);
    expect(recording.postMessage).toHaveBeenLastCalledWith({ type: "error", error: expect.stringContaining("核对") });
    expect(recording.postMessage).not.toHaveBeenCalledWith({ type: "finished" });
  } finally {
    vi.useRealTimers();
  }
});

it("discards an unconfirmed preview on stop timeout while keeping confirmed words", async () => {
  const recording = await start();
  act(() => { handlers.onFinal("已确认"); handlers.onPartial("未确认"); });
  recording.send("stop");
  act(() => handlers.onError("ASR_PROVIDER_UNAVAILABLE"));
  expect(recording.postMessage.mock.calls.map(([m]) => m.addition).filter(Boolean)).toEqual(["已确认"]);
  expect(recording.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: "error" }));
});
