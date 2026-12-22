/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditionProvider } from "@/lib/edition";
import { useChatDictation } from "@/lib/use-chat-dictation";
import { openAsrDraftStream, type AsrDraftStreamHandlers } from "@/lib/live-asr-draft";
import { MIC_DEVICE_STORAGE_KEY } from "@/lib/use-audio-input-devices";

vi.mock("@/lib/live-asr-draft", () => ({ openAsrDraftStream: vi.fn() }));

const browserRecognition = vi.fn();
const onTranscript = vi.fn();
const options = { sessionToken: "signed-in", getBaseText: () => "已有草稿", onTranscript };
let streams: AsrDraftStreamHandlers[];

beforeEach(() => {
  streams = [];
  vi.useFakeTimers();
  vi.stubGlobal("SpeechRecognition", browserRecognition);
  vi.stubGlobal("webkitSpeechRecognition", browserRecognition);
  vi.stubGlobal("AudioContext", class {});
  vi.stubGlobal("WebSocket", class {});
  vi.stubGlobal("navigator", { onLine: true, mediaDevices: { getUserMedia: vi.fn() } });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: false, code: "SENSEVOICE_NOT_INSTALLED" }, { status: 503 })));
  vi.mocked(openAsrDraftStream).mockImplementation(async (handlers) => {
    streams.push(handlers);
    return { stop: async () => handlers.onFinished() };
  });
  document.documentElement.dataset.edition = "cloud";
});

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.edition;
  window.localStorage.removeItem(MIC_DEVICE_STORAGE_KEY);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it.each([undefined, "usb"])("streams Chat drafts even in Web Speech browsers with input %s", async (deviceId) => {
  if (deviceId) window.localStorage.setItem(MIC_DEVICE_STORAGE_KEY, deviceId);
  const { result } = renderHook(() => useChatDictation(options));
  await act(async () => result.current.speech.start());
  expect(openAsrDraftStream).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
    sessionToken: options.sessionToken, deviceId,
  }));
  act(() => streams[0]!.onPartial("实时"));
  expect(onTranscript).toHaveBeenLastCalledWith("已有草稿 实时");
  act(() => streams[0]!.onFinal("实时文字"));
  expect(onTranscript).toHaveBeenLastCalledWith("已有草稿 实时文字");
  act(() => streams[0]!.onError("ASR_NOT_CONFIGURED"));
  expect(result.current.speech.errorReason).toBe("ASR_NOT_CONFIGURED");
  expect(browserRecognition).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps the selected microphone on reconnect and never falls back to Web Speech", async () => {
  window.localStorage.setItem(MIC_DEVICE_STORAGE_KEY, "usb");
  const { result } = renderHook(() => useChatDictation(options));
  await act(async () => result.current.speech.start());
  act(() => streams[0]!.onError("ASR_PROVIDER_UNAVAILABLE"));
  act(() => result.current.micDevices.select(null));
  await act(async () => vi.advanceTimersByTimeAsync(1_000));
  expect(openAsrDraftStream).toHaveBeenCalledTimes(2);
  expect(openAsrDraftStream).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ deviceId: "usb" }));
  expect(browserRecognition).not.toHaveBeenCalled();
  await act(async () => result.current.speech.stop());
  await act(async () => result.current.speech.start());
  expect(openAsrDraftStream).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ deviceId: undefined }));
});

it.each(["guest-local-offline", "signed-in"])("keeps %s on device when the local model is missing", async (sessionToken) => {
  const { result } = renderHook(() => useChatDictation({ ...options, sessionToken }), {
    wrapper: ({ children }) => <EditionProvider edition={sessionToken === "signed-in" ? "local" : "cloud"}>{children}</EditionProvider>,
  });
  await act(async () => result.current.speech.start());
  expect(result.current.speech.transport).toBe("local");
  expect(fetch).toHaveBeenCalledWith("/_core/audio/transcribe", expect.anything());
  expect(openAsrDraftStream).not.toHaveBeenCalled();
  expect(browserRecognition).not.toHaveBeenCalled();
  expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
});

it("labels the desktop shell as local even before an edition provider is mounted", async () => {
  document.documentElement.dataset.edition = "local";
  const { result } = renderHook(() => useChatDictation(options));
  expect(result.current.speech.transport).toBe("local");
  await act(async () => result.current.speech.start());
  expect(openAsrDraftStream).not.toHaveBeenCalled();
  expect(browserRecognition).not.toHaveBeenCalled();
});

it("finishes the draft on microphone loss without reconnecting to another input", async () => {
  const { result } = renderHook(() => useChatDictation(options));
  await act(async () => result.current.speech.start());
  act(() => streams[0]!.onPartial("测试"));
  vi.mocked(openAsrDraftStream).mockClear();
  await act(async () => streams[0]!.onInputEnded?.());
  await act(async () => vi.advanceTimersByTimeAsync(5_000));
  expect(result.current.speech.status).toBe("error");
  expect(result.current.speech.error).toContain("麦克风已断开");
  expect(onTranscript).toHaveBeenLastCalledWith("已有草稿 测试");
  expect(openAsrDraftStream).not.toHaveBeenCalled();
});

it("does not record without a valid cloud session", async () => {
  const { result } = renderHook(() => useChatDictation({ ...options, sessionToken: "" }));
  await act(async () => result.current.speech.start());
  expect(result.current.speech.error).toMatch(/登录/);
  expect(openAsrDraftStream).not.toHaveBeenCalled();
  expect(browserRecognition).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
