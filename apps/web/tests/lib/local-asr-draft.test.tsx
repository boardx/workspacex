import { afterEach, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useAsrDraft } from "@/lib/use-asr-draft";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setupLocalDraft() {
  const stopTrack = vi.fn();
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] }));
  const close = vi.fn(async () => undefined);
  const processor = {
    connect: vi.fn(), disconnect: vi.fn(),
    onaudioprocess: null as ((event: { inputBuffer: { getChannelData: () => Float32Array } }) => void) | null,
  };
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("AudioContext", class {
    sampleRate = 16_000;
    createMediaStreamSource() { return { connect: vi.fn() }; }
    createScriptProcessor() { return processor; }
    createGain() { return { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }; }
    close = close;
  });
  const missing = () => Response.json({ ok: false, code: "SENSEVOICE_NOT_INSTALLED", error: "missing" }, { status: 503 });
  const fetchMock = vi.fn<typeof fetch>(async () => missing());
  vi.stubGlobal("fetch", fetchMock);
  const onTranscript = vi.fn();
  const { result } = renderHook(() => useAsrDraft({
    sessionToken: "guest-local-offline", getBaseText: () => "已有草稿", onTranscript, deviceId: "usb-mic",
  }));
  function speak(frames: number) {
    for (let i = 0; i < frames; i++) {
      processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(0.1) } });
    }
  }
  return { result, stopTrack, getUserMedia, close, fetchMock, onTranscript, speak };
}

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
    audio: expect.objectContaining({ deviceId: { exact: "usb-mic" } }),
  }));
  fetchMock.mockImplementation(async () => Response.json({ ok: true, text: "新语音" }));
  await act(async () => result.current.start());
  act(() => { speak(3); result.current.stop(); });
  await waitFor(() => expect(result.current.status).toBe("idle"));
  expect(onTranscript).toHaveBeenCalledWith("已有草稿 新语音");
  expect(result.current.errorReason).toBeNull();
  expect(stopTrack).toHaveBeenCalledTimes(2);
});
