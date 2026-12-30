import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MeetingCamera } from "@/lib/workspace-messaging/meeting-camera";
import { MeetingMedia, type MeetingMediaState } from "@/lib/workspace-messaging/meeting-media";
import type { BackgroundVideo } from "@/lib/workspace-messaging/video-background";

const engine = vi.hoisted(() => ({ createVideoBackground: vi.fn(), validateBackgroundImage: vi.fn() }));
vi.mock("@/lib/workspace-messaging/video-background", () => engine);
vi.mock("@/lib/workspace-messaging/webrtc-voice-mesh", () => ({ resolveDefaultIceServers: () => [] }));

function video(id: string) {
  return Object.assign(new EventTarget(), {
    kind: "video", readyState: "live", enabled: true,
    stop: vi.fn(), clone: vi.fn(), getSettings: () => ({ deviceId: id }),
  }) as unknown as MediaStreamTrack;
}
function processor(): BackgroundVideo {
  const track = video("canvas");
  return { track, stop: vi.fn(() => track.stop()) };
}
const capture = vi.fn();
const display = vi.fn();
let camera: MeetingCamera;
let state: MeetingMediaState;
let media: MeetingMedia;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: capture, getDisplayMedia: display } });
  vi.stubGlobal("MediaStream", class {
    constructor(private tracks: MediaStreamTrack[] = []) {}
    getTracks() { return this.tracks; }
  });
  vi.stubGlobal("RTCPeerConnection", class {});
  camera = new MeetingCamera();
  media = new MeetingMedia({
    camera,
    client: { onEvent: vi.fn(() => vi.fn()), onState: vi.fn(() => vi.fn()), connectionState: "connected", sendHuddleSignal: vi.fn() },
    roomId: "room", meetingId: "call", selfId: "me",
    onChange: (current) => { state = current; },
  });
});
afterEach(() => {
  media.dispose();
  vi.unstubAllGlobals();
});

it("不开镜即可选择背景，入会和共享期间始终使用同一条处理后的视频", async () => {
  const source = video("front");
  const share = video("share");
  const output = processor();
  await camera.setBackground({ kind: "blur" });
  expect(capture).not.toHaveBeenCalled();
  capture.mockResolvedValueOnce(new MediaStream([source]));
  display.mockResolvedValueOnce(new MediaStream([share]));
  engine.createVideoBackground.mockResolvedValueOnce(output);
  await camera.setCamera(true);
  await media.start(new MediaStream(), []);
  camera.releasePreview();
  expect(state.local.getTracks()).toEqual([output.track]);
  expect(media.deviceId("cam")).toBe("front");
  const cameraStream = state.local;
  await media.setShare(true);
  expect(state.localScreen?.getTracks()).toEqual([share]);
  expect(state.local).toBe(cameraStream);
  expect(source.enabled && output.track.enabled).toBe(true);
  await media.setShare(false);
  expect(state.localScreen).toBeUndefined();
  expect(source.enabled).toBe(true);
  expect(state.local.getTracks()[0]).toBe(output.track);
  expect(source.stop).not.toHaveBeenCalled();
  expect(output.stop).not.toHaveBeenCalled();
  media.dispose();
  expect(source.stop).toHaveBeenCalledOnce();
  expect(output.stop).toHaveBeenCalledOnce();
});

it("从原画启用背景立即停发原画，处理失败时关闭摄像头，开镜重试也不回退到原画", async () => {
  const original = video("front");
  const input = video("clone");
  vi.mocked(original.clone).mockReturnValueOnce(input);
  await media.start(new MediaStream([original]), []);
  engine.createVideoBackground.mockRejectedValueOnce(new Error("model unavailable"));
  const change = camera.setBackground({ kind: "blur" });
  expect(original.stop).toHaveBeenCalledOnce();
  expect(state.local.getTracks()).toEqual([]);
  await change;
  expect(input.stop).toHaveBeenCalledOnce();
  expect(state.cam).toBe(false);
  expect(state.deviceErrors?.cam).toContain("已关闭摄像头");
  const next = video("next");
  const output = processor();
  capture.mockResolvedValueOnce(new MediaStream([next]));
  engine.createVideoBackground.mockResolvedValueOnce(output);
  await media.setCamera(true);
  expect(state.local.getTracks()[0]).toBe(output.track);
  output.track.dispatchEvent(new Event("ended"));
  expect(state.cam).toBe(false);
  expect(state.local.getTracks()).toEqual([]);
  expect(next.stop).toHaveBeenCalledOnce();
});

it("切换摄像头只替换成功合成的画面，取消或离会时释放迟到的输出", async () => {
  const first = video("front");
  const other = video("usb");
  const output = processor();
  const late = processor();
  await media.start(new MediaStream(), []);
  await camera.setBackground({ kind: "image", file: new File(["image"], "home.png") });
  capture.mockResolvedValueOnce(new MediaStream([first])).mockResolvedValueOnce(new MediaStream([other]));
  let release!: (value: BackgroundVideo) => void;
  engine.createVideoBackground.mockResolvedValueOnce(output)
    .mockReturnValueOnce(new Promise<BackgroundVideo>((resolve) => { release = resolve; }));
  await media.setCamera(true);
  const switching = media.setCamera(true, "usb");
  await vi.waitFor(() => expect(engine.createVideoBackground).toHaveBeenCalledTimes(2));
  expect(state.local.getTracks()[0]).toBe(output.track);
  camera.cancel();
  release(late);
  await switching;
  expect(late.stop).toHaveBeenCalledOnce();
  expect(other.stop).toHaveBeenCalledOnce();
  expect(first.stop).not.toHaveBeenCalled();
  expect(state.local.getTracks()[0]).toBe(output.track);
  await media.setCamera(false);
  expect(state.background).toBe("image");
  expect(state.local.getTracks()).toEqual([]);
  expect(first.stop).toHaveBeenCalledOnce();
});

it("无效图片不覆盖原背景，切至原画必须明确选择且不重启镜头", async () => {
  const source = video("front");
  const output = processor();
  capture.mockResolvedValueOnce(new MediaStream([source]));
  engine.createVideoBackground.mockResolvedValueOnce(output);
  await media.start(new MediaStream(), []);
  await camera.setBackground({ kind: "blur" });
  await media.setCamera(true);
  engine.validateBackgroundImage.mockRejectedValueOnce(new Error("图片损坏"));
  await camera.setBackground({ kind: "image", file: new File(["invalid"], "bad.png") });
  expect(camera.snapshot().warning).toBe("图片损坏");
  expect(state.local.getTracks()[0]).toBe(output.track);
  await camera.setBackground({ kind: "none" });
  expect(state.local.getTracks()[0]).toBe(source);
  expect(output.stop).toHaveBeenCalledOnce();
  expect(capture).toHaveBeenCalledOnce();
});
