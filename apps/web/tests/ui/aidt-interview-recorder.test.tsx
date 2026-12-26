import * as React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AidtInterviewRecorder, type AidtInterviewRecorderActions } from "@/features/aidt/components/aidt-interview-recorder";
import { MIC_DEVICE_STORAGE_KEY } from "@/lib/use-audio-input-devices";

const mocks = vi.hoisted(() => ({ start: vi.fn(), asr: vi.fn(), upload: vi.fn(), read: vi.fn(), stop: vi.fn() }));
vi.mock("@/lib/live-recording", async original => ({ ...await original<typeof import("@/lib/live-recording")>(), startCapture: mocks.start }));
vi.mock("@/lib/live-asr-draft", () => ({ openAsrDraftStream: mocks.asr }));
vi.mock("@/features/aidt/lib/aidt-research-materials", () => ({
  readAidtResearchMaterial: mocks.read,
  uploadAidtResearchMaterial: mocks.upload,
}));

let feed: (frame: Int16Array) => void;
const source = { projectId: "group-a", runId: "run-a", artifactId: "artifact", versionId: "version", mime: "audio/wav", name: "U01.wav", sha256: "a".repeat(64), bytes: 52 };
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("URL", class extends URL { static createObjectURL() { return "blob:recorded"; } static revokeObjectURL() {} });
  mocks.start.mockResolvedValue({ sourceSampleRate: 48000, onFrame: (listener: typeof feed) => { feed = listener; }, stop: mocks.stop });
  mocks.stop.mockResolvedValue(undefined);
  mocks.upload.mockResolvedValue(source);
  mocks.read.mockResolvedValue({ reference: source });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.removeItem(MIC_DEVICE_STORAGE_KEY); });

it("retries the chosen microphone without starting capture on selection or opening a second stream", async () => {
  const enumerateDevices = vi.fn().mockResolvedValue([{ kind: "audioinput", deviceId: "usb", label: "USB mic" }]);
  vi.stubGlobal("navigator", { mediaDevices: { enumerateDevices } });
  mocks.start.mockRejectedValueOnce(new Error("permission denied"));
  render(<AidtInterviewRecorder projectId="p" participantCode="U01" sessionToken="s" asrAllowed={false} disabled={false} onAttached={vi.fn()} />);
  const picker = screen.getByTestId("aidt-interview-mic-device-select");
  expect(picker.closest(".rounded-pill")).toContainElement(screen.getByRole("button", { name: "开始录音" }));
  expect(picker.querySelectorAll("svg")).toHaveLength(1);
  fireEvent.click(picker);
  fireEvent.click(await screen.findByRole("option", { name: "USB mic" }));
  expect(mocks.start).not.toHaveBeenCalled();
  const start = screen.getByRole("button", { name: "开始录音" });
  fireEvent.click(start);
  expect(picker).toBeDisabled();
  await screen.findByText(/无法开始录音/);
  expect(mocks.start).toHaveBeenCalledWith({ deviceId: "usb" });
  expect(picker).toBeEnabled();
  fireEvent.click(start);
  await screen.findByText("正在录音 · U01");
  expect(mocks.start).toHaveBeenCalledTimes(2);
  expect(mocks.start).toHaveBeenLastCalledWith({ deviceId: "usb" });
  expect(enumerateDevices).toHaveBeenCalledTimes(2);
  expect(picker).toBeDisabled();
  expect(mocks.asr).not.toHaveBeenCalled();
});

it("uses the remembered Chat input for observations started from the conversation", async () => {
  localStorage.setItem(MIC_DEVICE_STORAGE_KEY, "usb");
  const actions = React.createRef<AidtInterviewRecorderActions>();
  render(<AidtInterviewRecorder actionsRef={actions} conversationOnly observation projectId="p" participantCode="O1"
    sessionToken="s" asrAllowed={false} disabled={false} onAttached={vi.fn()} />);
  expect(screen.getByTestId("aidt-interview-mic-device-select")).toHaveAttribute("data-selected-device", "usb");
  expect(screen.queryByRole("button", { name: "开始录音" })).toBeNull();
  expect(mocks.start).not.toHaveBeenCalled();
  await act(async () => { await actions.current!.start(true); });
  expect(mocks.start).toHaveBeenCalledWith({ deviceId: "usb" });
  expect(mocks.asr).not.toHaveBeenCalled();
});

it("never opens the microphone without permission and stops it when leaving the recipient", async () => {
  const onAttached = vi.fn();
  const props = { projectId: "group-a", participantCode: "U01", sessionToken: "session", asrAllowed: false, onAttached };
  const view = render(<AidtInterviewRecorder {...props} disabled />);
  fireEvent.click(screen.getByRole("button", { name: "开始录音" }));
  expect(mocks.start).not.toHaveBeenCalled();
  view.rerender(<AidtInterviewRecorder {...props} disabled={false} />);
  fireEvent.click(screen.getByRole("button", { name: "开始录音" }));
  await screen.findByText("正在录音 · U01");
  view.unmount();
  expect(mocks.stop).toHaveBeenCalledOnce();
  expect(mocks.upload).not.toHaveBeenCalled();
});

it("keeps the WAV when live transcription fails and retries a stored receipt without another upload", async () => {
  mocks.asr.mockRejectedValue(new Error("supplier unavailable"));
  mocks.read.mockRejectedValueOnce(new Error("temporary read failure"));
  const onAttached = vi.fn();
  render(<AidtInterviewRecorder projectId="group-a" participantCode="U01" sessionToken="session" asrAllowed disabled={false} onAttached={onAttached} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "本次录音同时请求实时转写" }));
  fireEvent.click(screen.getByRole("button", { name: "开始录音" }));
  await screen.findByText("正在录音 · U01");
  act(() => feed(new Int16Array(16000).fill(141)));
  fireEvent.click(screen.getByRole("button", { name: "停止录音" }));
  expect(await screen.findByText(/转写服务未返回完整结果/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "保存本次录音原件" }));
  await screen.findByText(/录音保存或回读未通过/);
  expect(onAttached).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "重试录音回读" }));
  await waitFor(() => expect(onAttached).toHaveBeenCalledOnce());
  expect(mocks.upload).toHaveBeenCalledOnce();
  expect(mocks.read).toHaveBeenCalledTimes(2);
  expect(mocks.upload.mock.calls[0]?.[1]).toMatchObject({ type: "audio/wav", size: 32044 });
  expect(onAttached).toHaveBeenCalledWith(expect.objectContaining({ source, durationMs: 1000, draftTranscript: "" }));
});

it("shows in-progress transcription and saves only finalized text for review", async () => {
  let streamHandlers: {
    onPartial: (text: string) => void;
    onFinal: (text: string) => void;
    onFinished: () => void;
  } | undefined;
  mocks.asr.mockImplementation(async (handlers) => {
    streamHandlers = handlers;
    return {
      stop: async () => {
        handlers.onFinal("学生先看排队人数");
        handlers.onFinished();
      },
    };
  });
  const onAttached = vi.fn();
  render(<AidtInterviewRecorder projectId="group-a" participantCode="U01" sessionToken="session" asrAllowed disabled={false} onAttached={onAttached} />);
  expect(screen.getByRole("button", { name: "开始录音" })).toHaveTextContent("仅录音");
  fireEvent.click(screen.getByRole("checkbox", { name: "本次录音同时请求实时转写" }));
  expect(screen.getByRole("button", { name: "开始录音" })).toHaveTextContent("语音输入");
  fireEvent.click(screen.getByRole("button", { name: "开始录音" }));
  const field = await screen.findByRole("textbox", { name: "录音转写" });
  expect(field).toHaveValue("");
  act(() => {
    feed(new Int16Array(16_000).fill(141));
    streamHandlers?.onPartial("早上");
    streamHandlers?.onFinal("早上好。");
    streamHandlers?.onPartial("还在");
    streamHandlers?.onPartial("还在识别");
  });
  expect(field).toHaveValue("早上好。 还在识别");
  expect(screen.queryByText("还在识别")).toBeNull();
  expect(mocks.upload).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "停止录音" }));
  await waitFor(() => expect(field).toHaveValue("早上好。 学生先看排队人数"));
  expect(screen.getByRole("textbox", { name: "录音转写" })).toBe(field);
  fireEvent.click(screen.getByRole("button", { name: "保存本次录音原件" }));
  await waitFor(() => expect(onAttached).toHaveBeenCalledWith(expect.objectContaining({
    source,
    draftTranscript: "[00:01] 早上好。 [00:01] 学生先看排队人数",
  })));
});

it("removes the provisional tail immediately on disconnect and keeps confirmed speech only", async () => {
  const onAttached = vi.fn();
  mocks.asr.mockResolvedValue({ stop: async () => {} });
  render(<AidtInterviewRecorder projectId="group-a" participantCode="U01" sessionToken="session" asrAllowed disabled={false} onAttached={onAttached} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "本次录音同时请求实时转写" }));
  fireEvent.click(screen.getByRole("button", { name: "开始录音" }));
  const field = await screen.findByRole("textbox", { name: "录音转写" });
  const callbacks = mocks.asr.mock.calls[0]![0];
  act(() => {
    feed(new Int16Array(16_000));
    callbacks.onFinal("大厅\n人多。");
    callbacks.onPartial("未确认");
  });
  expect(field).toHaveValue("大厅 人多。 未确认");
  act(() => callbacks.onError());
  expect(field).toHaveValue("大厅 人多。");
  fireEvent.click(screen.getByRole("button", { name: "停止录音" }));
  fireEvent.click(await screen.findByRole("button", { name: "保存本次录音原件" }));
  await waitFor(() => expect(onAttached).toHaveBeenCalledWith(expect.objectContaining({
    draftTranscript: "[00:01] 大厅 人多。", transcriptionStatus: "incomplete",
  })));
});

it("stops a timed interview once and preserves the audio for review", async () => {
  vi.useFakeTimers();
  try {
    render(<AidtInterviewRecorder projectId="p" participantCode="U01" sessionToken="s" asrAllowed={false} disabled={false} onAttached={vi.fn()} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "8 分钟录音访谈" })); });
    expect(screen.getByRole("timer")).toHaveTextContent("08:00");
    act(() => feed(new Int16Array(16000)));
    await act(async () => { await vi.advanceTimersByTimeAsync(479_000); });
    expect(screen.getByRole("timer")).toHaveTextContent("00:01");
    expect(mocks.stop).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(mocks.stop).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("本页录音预览")).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});
