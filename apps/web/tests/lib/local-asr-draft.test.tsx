import { afterEach, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useAsrDraft } from "@/lib/use-asr-draft";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setupLocalDraft(rate = 16_000, suspended = false) {
  const stopTrack = vi.fn();
  const track = { stop: stopTrack, onended: null as (() => void) | null };
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }));
  const close = vi.fn(async () => undefined);
  const processor = {
    connect: vi.fn(), disconnect: vi.fn(),
    onaudioprocess: null as ((event: { inputBuffer: { getChannelData: () => Float32Array } }) => void) | null,
  };
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("AudioContext", class {
    sampleRate = rate;
    state = suspended ? "suspended" : "running";
    resume = async () => {};
    createMediaStreamSource() { return { connect: vi.fn() }; }
    createScriptProcessor() { return processor; }
    createGain() { return { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }; }
    close = close;
  });
  const missing = () => Response.json({ ok: false, code: "SENSEVOICE_NOT_INSTALLED", error: "missing" }, { status: 503 });
  const fetchMock = vi.fn<typeof fetch>(async () => missing());
  const prepare = vi.fn<typeof fetch>(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) =>
    init?.body instanceof FormData && init.body.get("local_dictation") === "prepare"
      ? prepare(url, init)
      : fetchMock(url, init));
  const onTranscript = vi.fn();
  const { result } = renderHook(() => useAsrDraft({
    sessionToken: "guest-local-offline", getBaseText: () => "已有草稿", onTranscript, deviceId: "usb-mic",
  }));
  function speak(frames: number, rms = 0.1) {
    for (let i = 0; i < frames; i++) {
      processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(rms) } });
    }
  }
  return { result, track, stopTrack, getUserMedia, close, prepare, fetchMock, onTranscript, speak };
}

it("does not suppress speech played through an explicitly selected loopback", async () => {
  const { result, getUserMedia } = setupLocalDraft();
  Object.assign(navigator.mediaDevices, { enumerateDevices: async () => [
    { kind: "audioinput", deviceId: "usb-mic", label: "WeMeet Audio Device" },
  ] });
  await act(async () => result.current.start());
  expect(getUserMedia).toHaveBeenCalledWith({
    video: false,
    audio: { channelCount: 1, deviceId: { exact: "usb-mic" }, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  await act(async () => result.current.cancel());
});

it("rejects a substituted device before listening or transcribing", async () => {
  const { result, track, stopTrack, fetchMock, onTranscript } = setupLocalDraft();
  Object.assign(track, { getSettings: () => ({ deviceId: "different-mic" }) });
  await act(async () => result.current.start());
  expect(result.current.status).toBe("error");
  expect(stopTrack).toHaveBeenCalledOnce();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(onTranscript).not.toHaveBeenCalled();
});

it("finalizes local speech and reports a disconnected microphone", async () => {
  const { result, track, speak, fetchMock, onTranscript, close } = setupLocalDraft();
  fetchMock.mockImplementation(async () => Response.json({ ok: true, text: "测试尾句" }));
  await act(async () => result.current.start());
  await act(async () => { speak(3); track.onended?.(); });
  expect(result.current.status).toBe("error");
  expect(result.current.error).toContain("麦克风已断开");
  expect(onTranscript).toHaveBeenLastCalledWith("已有草稿 测试尾句");
  expect(close).toHaveBeenCalledOnce();
});

it("never switches a local session to browser speech when capture is unavailable", async () => {
  const { result, prepare } = setupLocalDraft();
  vi.stubGlobal("navigator", {});
  const recognition = vi.fn();
  vi.stubGlobal("SpeechRecognition", recognition);
  await act(async () => result.current.start());
  expect(result.current.status).toBe("unsupported");
  expect(recognition).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
});

it("prepares the local model without opening the mic and can cancel a cold start", async () => {
  const { result, getUserMedia, prepare, fetchMock } = setupLocalDraft();
  let resolve!: (value: Response) => void;
  prepare.mockImplementationOnce(() => new Promise<Response>((done) => { resolve = done; }));
  await act(async () => result.current.start());
  expect(result.current.status).toBe("connecting");
  expect(result.current.listening).toBe(false);
  expect(getUserMedia).not.toHaveBeenCalled();
  const [url, options] = prepare.mock.calls[0]!;
  expect(url).toBe("/_core/audio/transcribe");
  expect(Array.from((options!.body as FormData).keys()).sort()).toEqual(["language", "local_dictation"]);
  await act(async () => result.current.cancel());
  expect(options!.signal?.aborted).toBe(true);
  await act(async () => resolve(Response.json({ ok: true })));
  expect(getUserMedia).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(result.current.status).toBe("idle");
});

it("reports an unavailable model before recording and supports retry", async () => {
  const { result, getUserMedia, prepare } = setupLocalDraft();
  prepare.mockImplementationOnce(async () => Response.json({ ok: false, code: "SENSEVOICE_NOT_INSTALLED" }, { status: 503 }));
  await act(async () => result.current.start());
  expect(result.current.status).toBe("error");
  expect(result.current.errorReason).toBe("ASR_NOT_CONFIGURED");
  expect(getUserMedia).not.toHaveBeenCalled();
  await act(async () => result.current.start());
  expect(result.current.listening).toBe(true);
  await act(async () => result.current.cancel());
});

it("retains the last words when the final pass gives only punctuation", async () => {
  const { result, fetchMock, speak, onTranscript } = setupLocalDraft();
  fetchMock.mockImplementationOnce(async () => Response.json({ ok: true, text: "今天测试" }))
    .mockImplementationOnce(async () => Response.json({ ok: true, text: "。" }));
  await act(async () => result.current.start());
  await act(async () => speak(6, 0.008));
  expect(result.current.partialText).toBe("今天测试");
  await act(async () => result.current.stop());
  expect(result.current.committedText).toBe("今天测试");
  expect(onTranscript).toHaveBeenLastCalledWith("已有草稿 今天测试");
  expect(result.current.status).toBe("idle");
});

it.each(["stop", "live"])("surfaces a missing model on %s, releases the selected mic and allows a clean retry", async (when) => {
  const { result, stopTrack, getUserMedia, close, fetchMock, onTranscript, speak } = setupLocalDraft();
  await act(async () => result.current.start());
  expect(result.current.listening).toBe(true);
  act(() => {
    speak(when === "stop" ? 3 : 24);
    if (when === "stop") result.current.stop();
  });
  await waitFor(() => expect(result.current.status).toBe("error"));
  expect(result.current.errorReason).toBe("ASR_NOT_CONFIGURED");
  expect(result.current.error).toContain("模型管理");
  expect(result.current.partialText).toBe("");
  expect(onTranscript).not.toHaveBeenCalled();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(stopTrack).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(1);
  expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({
    audio: { channelCount: 1, deviceId: { exact: "usb-mic" }, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  }));
  fetchMock.mockImplementation(async () => Response.json({ ok: true, text: "新语音" }));
  await act(async () => result.current.start());
  act(() => { speak(3); result.current.stop(); });
  await waitFor(() => expect(result.current.status).toBe("idle"));
  expect(onTranscript).toHaveBeenCalledWith("已有草稿 新语音");
  expect(result.current.errorReason).toBeNull();
  expect(stopTrack).toHaveBeenCalledTimes(2);
});

it.each([16_000, 48_000, 96_000])("transcribes quiet speech on pause and stop at %i Hz", async (rate) => {
  const { result, fetchMock, onTranscript, speak } = setupLocalDraft(rate);
  fetchMock.mockImplementation(async () => Response.json({ ok: true, text: "轻声测试" }));
  await act(async () => result.current.start());
  const halfSecond = Math.ceil(rate * 0.5 / 2048);
  act(() => { speak(halfSecond, 0.008); speak(halfSecond, 0); });
  await waitFor(() => expect(onTranscript).toHaveBeenCalledWith("已有草稿 轻声测试"));
  expect(result.current.listening).toBe(true);
  act(() => { speak(halfSecond, 0.004); result.current.stop(); });
  await waitFor(() => expect(result.current.status).toBe("idle"));
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(onTranscript).toHaveBeenCalledTimes(2);
});

it("previews a phrase with brief pauses before the user stops", async () => {
  const { result, fetchMock, speak } = setupLocalDraft();
  fetchMock.mockImplementation(async () => Response.json({ ok: true, text: "测试" }));
  await act(async () => result.current.start());
  act(() => { for (let i = 0; i < 12; i++) { speak(1); speak(1, 0); } });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  expect(result.current.listening).toBe(true);
  await act(async () => result.current.stop());
});

it("shows a live no-input hint for a silent track and clears it when speech resumes", async () => {
  vi.useFakeTimers();
  const { result, fetchMock, speak } = setupLocalDraft();
  await act(async () => result.current.start());
  act(() => { speak(40, 0); vi.advanceTimersByTime(5000); });
  expect(result.current.error).toContain("麦克风");
  expect(fetchMock).not.toHaveBeenCalled();
  act(() => speak(2, 0.008));
  expect(result.current.error).toBeNull();
  await act(async () => result.current.cancel());
});

it.each(["silence", "punctuation", "no-frames", "suspended"])("rejects %s without overwriting a draft or leaving the mic on", async (caseName) => {
  vi.useFakeTimers();
  const { result, fetchMock, speak, stopTrack, close, onTranscript } = setupLocalDraft(48_000, caseName === "suspended");
  fetchMock.mockImplementation(async () => Response.json({ ok: true, text: "." }));
  await act(async () => result.current.start());
  if (caseName === "no-frames") {
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  } else if (caseName !== "suspended") {
    await act(async () => { speak(24, caseName === "silence" ? 0 : 0.05); result.current.stop(); });
  }
  expect(result.current.status).toBe("error");
  expect(result.current.error).toContain("麦克风");
  expect(fetchMock).toHaveBeenCalledTimes(caseName === "punctuation" ? 1 : 0);
  expect(onTranscript).not.toHaveBeenCalled();
  expect(stopTrack).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(1);
});

it("replaces provisional words in the input while listening, then finalizes without duplication", async () => {
  const { result, fetchMock, speak, onTranscript } = setupLocalDraft();
  const reply = (text: string) => Response.json({ ok: true, text });
  let resolveFinal!: (value: Response) => void;
  fetchMock
    .mockImplementationOnce(async () => reply("今天侧"))
    .mockImplementationOnce(async () => reply("今天测试"))
    .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveFinal = resolve; }));
  await act(async () => result.current.start());
  await act(async () => speak(6, 0.008));
  expect(result.current.listening).toBe(true);
  expect(result.current.partialText).toBe("今天侧");
  expect(result.current.committedText).toBe("");
  expect(onTranscript).toHaveBeenLastCalledWith("已有草稿 今天侧");
  await act(async () => speak(6, 0.008));
  expect(onTranscript).toHaveBeenLastCalledWith("已有草稿 今天测试");
  expect(result.current.partialText).toBe("今天测试");
  const form = fetchMock.mock.calls[0]?.[1]?.body as FormData;
  expect(form.get("local_dictation")).toBe("1");
  expect(form.get("language")).toBe("zh");
  await act(async () => { speak(3); result.current.stop(); });
  expect(result.current.stopping).toBe(true);
  expect(result.current.partialText).toBe("今天测试");
  await act(async () => resolveFinal(reply("今天测试麦克风。")));
  expect(result.current.status).toBe("idle");
  expect(result.current.partialText).toBe("");
  expect(result.current.committedText).toBe("今天测试麦克风。");
  expect(onTranscript).toHaveBeenLastCalledWith("已有草稿 今天测试麦克风。");
});

it("skips stale previews on a slow engine and cancels without a late write", async () => {
  const { result, fetchMock, speak, onTranscript } = setupLocalDraft();
  let resolve!: (value: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Response>((done) => { resolve = done; }));
  await act(async () => result.current.start());
  await act(async () => speak(40, 0.008));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await act(async () => result.current.cancel());
  expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  await act(async () => resolve(Response.json({ ok: true, text: "过期结果" })));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(onTranscript).toHaveBeenLastCalledWith("已有草稿");
  expect(result.current.status).toBe("idle");
});
