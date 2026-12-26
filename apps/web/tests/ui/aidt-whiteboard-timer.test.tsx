import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AidtWhiteboardTimer } from "@/features/aidt/components/aidt-whiteboard-timer";
import { MIC_DEVICE_STORAGE_KEY } from "@/lib/use-audio-input-devices";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiRequest: request }));

const props = { projectId: "project", entityId: "board", stageId: 4, sessionToken: "token" };
const stopped = { timer: null, canControl: true, nowMs: 100 };
const running = { ...stopped, timer: { remainingMs: 480000, endsAtMs: 480100 } };
const getUserMedia = vi.fn();
const track = { stop: vi.fn() };
const stream = { getTracks: () => [track] };
const download = vi.fn();
const record = vi.fn();
let interrupt: () => void;

beforeEach(() => {
  request.mockImplementation(async (_path: string, options: { body?: { action: string } }) =>
    options.body?.action === "start" ? running : stopped);
  getUserMedia.mockResolvedValue(stream);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
    getUserMedia,
    enumerateDevices: async () => [{ kind: "audioinput", deviceId: "usb", label: "USB Mic" }],
  } });
  vi.stubGlobal("MediaRecorder", class {
    state = "inactive";
    mimeType = "audio/webm";
    onerror?: () => void;
    onstop?: () => void;
    ondataavailable?: (event: { data: Blob }) => void;
    start() {
      this.state = "recording";
      interrupt = () => this.onerror?.();
      record();
    }
    stop() {
      this.state = "inactive";
      queueMicrotask(() => {
        this.ondataavailable?.({ data: new Blob(["words"]) });
        this.onstop?.();
      });
    }
  });
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL() { return "blob:discussion"; }
    static revokeObjectURL() {}
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    download(this.download);
  });
});

afterEach(() => {
  cleanup();
  localStorage.removeItem(MIC_DEVICE_STORAGE_KEY);
  Reflect.deleteProperty(navigator, "mediaDevices");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

async function start() {
  const view = render(<AidtWhiteboardTimer {...props} />);
  const timer = screen.getByRole("button", { name: /开始 8 分钟计时/ });
  await waitFor(() => expect(timer).toBeEnabled());
  fireEvent.click(timer);
  await waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce());
  return view;
}

it("keeps the device menu in the timer capsule without starting the clock or recording", async () => {
  render(<AidtWhiteboardTimer {...props} />);
  const timer = await screen.findByRole("button", { name: /开始 8 分钟计时/ });
  await waitFor(() => expect(timer).toBeEnabled());
  const picker = screen.getByTestId("aidt-whiteboard-mic-device-select");
  expect(picker.closest(".rounded-pill")).toContainElement(timer);
  fireEvent.click(picker);
  fireEvent.click(await screen.findByRole("option", { name: "USB Mic" }));
  expect(request.mock.calls.some(([, options]) => options.method === "POST")).toBe(false);
  expect(getUserMedia).not.toHaveBeenCalled();
  fireEvent.click(timer);
  fireEvent.click(await screen.findByRole("button", { name: "停止录音" }));
  await screen.findByText("本次录音已下载。");
  expect(getUserMedia).toHaveBeenCalledWith({ audio: expect.objectContaining({ deviceId: { exact: "usb" } }) });
});

it("retries on a chosen mic and downloads the clip without closing or restarting the shared timer", async () => {
  getUserMedia.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"));
  await start();
  const retry = await screen.findByRole("button", { name: "重试录音" });
  fireEvent.click(screen.getByTestId("aidt-whiteboard-mic-device-select"));
  fireEvent.click(await screen.findByRole("option", { name: "USB Mic" }));
  expect(getUserMedia).toHaveBeenCalledOnce();
  fireEvent.click(retry);
  fireEvent.click(await screen.findByRole("button", { name: "停止录音" }));
  await screen.findByText("本次录音已下载。");
  expect(getUserMedia).toHaveBeenLastCalledWith({ audio: expect.objectContaining({ deviceId: { exact: "usb" } }) });
  expect(track.stop).toHaveBeenCalledOnce();
  expect(download).toHaveBeenCalledWith("第4步-小组讨论.webm");
  expect(screen.getByRole("button", { name: /结束计时/ })).toBeEnabled();
  expect(request.mock.calls.filter(([, options]) => options.method === "POST").map(([, options]) => options.body))
    .toEqual([{ action: "start", durationMs: 480000 }]);
});

it("offers retry after a recorder error and downloads the replacement recording at timer close", async () => {
  await start();
  act(() => interrupt());
  await waitFor(() => expect(track.stop).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole("button", { name: "重试录音" }));
  await screen.findByRole("button", { name: "停止录音" });
  expect(record).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: /结束计时/ }));
  await screen.findByText("本次录音已下载。");
  expect(track.stop).toHaveBeenCalledTimes(2);
  expect(download).toHaveBeenCalledTimes(2);
});

it.each(["close", "cancel", "unmount"])("releases permission arriving after %s without capturing", async action => {
  let grant!: (value: typeof stream) => void;
  getUserMedia.mockReturnValueOnce(new Promise(resolve => { grant = resolve; }));
  const view = await start();
  if (action === "unmount") view.unmount();
  else if (action === "cancel") fireEvent.click(screen.getByRole("button", { name: "取消录音" }));
  else {
    fireEvent.click(screen.getByRole("button", { name: /结束计时/ }));
    await screen.findByRole("button", { name: /开始 8 分钟计时/ });
  }
  await act(async () => grant(stream));
  expect(track.stop).toHaveBeenCalledOnce();
  expect(record).not.toHaveBeenCalled();
  expect(download).not.toHaveBeenCalled();
});

it.each([true, false])("does not start local audio when joining a timer (canControl=%s)", async canControl => {
  request.mockResolvedValue({ ...running, canControl });
  render(<AidtWhiteboardTimer {...props} />);
  const timer = await screen.findByRole("button", { name: /结束计时/ });
  expect(timer.hasAttribute("disabled")).toBe(!canControl);
  expect(screen.queryByRole("button", { name: /录音/ })).toBeNull();
  expect(getUserMedia).not.toHaveBeenCalled();
});
