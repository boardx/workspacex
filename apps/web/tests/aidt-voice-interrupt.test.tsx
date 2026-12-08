// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useAidtVoiceInterrupt } from "../features/aidt/components/use-aidt-voice-interrupt";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("interrupts after sustained input and releases the mic when playback ends", async () => {
  vi.useFakeTimers();
  const stop = vi.fn();
  const close = vi.fn().mockResolvedValue(undefined);
  const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  let level = 0;
  vi.stubGlobal("AudioContext", class {
    close = close;
    resume = async () => {};
    createAnalyser() { return { fftSize: 1024, getFloatTimeDomainData: (data: Float32Array) => data.fill(level) }; }
    createMediaStreamSource() { return { connect: vi.fn() }; }
  });
  const interrupt = vi.fn();
  const unavailable = vi.fn();
  const hook = renderHook(({ active }) => useAidtVoiceInterrupt(active, interrupt, unavailable),
    { initialProps: { active: false } });
  expect(getUserMedia).not.toHaveBeenCalled();
  await act(async () => { hook.rerender({ active: true }); });
  await vi.advanceTimersByTimeAsync(200);
  expect(interrupt).not.toHaveBeenCalled();
  level = 0.1;
  await vi.advanceTimersByTimeAsync(500);
  expect(interrupt).toHaveBeenCalledTimes(1);
  hook.rerender({ active: false });
  expect(stop).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(1);
});
