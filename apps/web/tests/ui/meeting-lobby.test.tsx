import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Lobby } from "@/components/workspace-messaging/meeting/lobby";
import { Meetings } from "@/components/workspace-messaging/meeting/meetings";

const mocks = vi.hoisted(() => ({
  history: vi.fn(),
  active: vi.fn(),
  getUserMedia: vi.fn(),
  enumerateDevices: vi.fn(),
  join: vi.fn(),
  chime: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(location.search) }));
vi.mock("@/components/shell/edition-switch", () => ({ EditionSwitch: () => null }));
vi.mock("@/lib/workspace-messaging/api", () => ({ listActiveHuddles: mocks.active }));
vi.mock("@/lib/workspace-messaging/audio-cues", () => ({ playNotificationChime: mocks.chime }));
vi.mock("@/lib/workspace-messaging/meeting-api", () => ({ listMeetings: mocks.history, joinMeeting: mocks.join }));
vi.mock("@/lib/workspace-messaging/meeting-call", () => ({ MeetingCall: vi.fn() }));
vi.mock("@/components/workspace-messaging/meeting/stage", () => ({ Stage: () => null }));
vi.mock("@/components/workspace-messaging/meeting/report", () => ({
  History: () => null,
  Report: ({ id }: { id: string }) => <div data-testid="report">{id}</div>,
}));

class Stream {
  constructor(private tracks: MediaStreamTrack[] = []) {}
  getTracks() { return this.tracks; }
  getAudioTracks() { return this.tracks.filter((t) => t.kind === "audio"); }
  getVideoTracks() { return this.tracks.filter((t) => t.kind === "video"); }
  clone() { return new Stream([...this.tracks]); }
}

function camera(deviceId: string) {
  return {
    kind: "video", label: deviceId, stop: vi.fn(), getSettings: () => ({ deviceId }),
  } as unknown as MediaStreamTrack;
}

const intent = { roomId: "room", name: "产品周会", mode: "video" } as const;
const props = {
  token: "token", selfId: "me", name: "我", local: false, connected: true, client: null, blocked: false,
  selectLinkedRoom: vi.fn(), joinSpatial: vi.fn(), onRoom: vi.fn(), onShared: vi.fn(), beforeJoin: vi.fn(),
};
const start = () => render(<Lobby name="我" intent={intent} ready join={mocks.join} close={vi.fn()} />);

beforeEach(() => {
  vi.resetAllMocks();
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  vi.stubGlobal("RTCPeerConnection", class {});
  vi.stubGlobal("MediaStream", Stream);
  vi.stubGlobal("navigator", { mediaDevices: {
    getUserMedia: mocks.getUserMedia, enumerateDevices: mocks.enumerateDevices,
  } });
  mocks.active.mockResolvedValue({ items: [] });
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

describe("meeting lobby", () => {
  it("explains empty titles, keeps preview private and joins muted without device access", async () => {
    start();
    const title = screen.getByLabelText("会议主题");
    const enter = screen.getByTestId("join-meeting");
    fireEvent.change(title, { target: { value: "    " } });
    expect(title).toHaveAccessibleDescription(/请输入会议主题/);
    expect(enter).toBeDisabled();
    expect(screen.getByText(/入会前仅本机预览/)).toBeVisible();
    expect(mocks.chime).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "测试扬声器" }));
    expect(mocks.chime).toHaveBeenCalledOnce();
    fireEvent.change(title, { target: { value: "  周会  " } });
    fireEvent.click(enter);
    await waitFor(() => expect(mocks.join).toHaveBeenCalledWith(expect.any(Stream), "周会", false, true));
    expect(mocks.join.mock.calls[0]?.[0].getTracks()).toHaveLength(0);
    expect(mocks.getUserMedia).not.toHaveBeenCalled();
  });

  it("keeps the scheduled title and the same meeting number for the host and joiner", () => {
    const plan = { ...intent, roomName: "研发组", planId: "scheduled" };
    const view = render(<Lobby name="我" intent={plan} ready join={mocks.join} close={vi.fn()} />);
    expect(screen.getByLabelText("会议主题")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("会议主题")).toHaveValue(intent.name);
    expect(screen.getByText("研发组")).toBeVisible();
    const code = screen.getByTestId("lobby-meeting-code").textContent;
    expect(code).toMatch(/\d{3} \d{3} \d{3}/);
    view.rerender(
      <Lobby name="我" intent={{ ...intent, expectedId: "live", codeId: plan.planId }} ready join={mocks.join} close={vi.fn()} />,
    );
    expect(screen.getByTestId("lobby-meeting-code").textContent).toBe(code);
    expect(mocks.getUserMedia).not.toHaveBeenCalled();
  });

  it("retains each failed permission, clears only the recovered camera error and releases it", async () => {
    const track = camera("camera");
    mocks.getUserMedia
      .mockRejectedValueOnce(new DOMException("fixture", "NotAllowedError"))
      .mockRejectedValueOnce(new DOMException("fixture", "NotFoundError"))
      .mockResolvedValueOnce(new Stream([track]));
    const view = start();
    fireEvent.click(screen.getByTestId("lobby-mic"));
    expect(await screen.findByText(/未获麦克风权限/)).toHaveTextContent("站点设置");
    fireEvent.click(screen.getByTestId("lobby-cam"));
    await screen.findByText(/找不到摄像头/);
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(screen.getByTestId("join-meeting")).toBeEnabled();
    fireEvent.click(screen.getByTestId("lobby-cam"));
    await waitFor(() => expect(screen.getByTestId("lobby-cam")).toHaveAttribute("aria-pressed", "true"));
    expect(screen.queryByText(/找不到摄像头/)).toBeNull();
    expect(screen.getByTestId("lobby-mic")).toHaveAccessibleDescription(/未获麦克风权限/);
    fireEvent.click(screen.getByRole("button", { name: "镜像预览" }));
    expect(view.container.querySelector("video")).not.toHaveClass("mirror");
    view.unmount();
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it("selects the active camera, ignores redundant switches and preserves it on failure", async () => {
    const current = camera("cam2");
    mocks.getUserMedia.mockResolvedValueOnce(new Stream([current]))
      .mockRejectedValueOnce(new DOMException("fixture", "NotReadableError"));
    mocks.enumerateDevices.mockResolvedValue(["cam1", "cam2"].map((deviceId) => ({
      deviceId, kind: "videoinput", label: deviceId,
    })));
    start();
    fireEvent.click(screen.getByTestId("lobby-cam"));
    fireEvent.click(await screen.findByRole("button", { name: /选择摄像头，已开启 cam2/ }));
    const select = await screen.findByRole("combobox");
    expect(select).toHaveValue("cam2");
    const change = screen.getByRole("button", { name: "切换摄像头" });
    expect(change).toBeDisabled();
    fireEvent.change(select, { target: { value: "cam1" } });
    fireEvent.click(change);
    await waitFor(() => expect(mocks.getUserMedia).toHaveBeenCalledWith({ video: { deviceId: { exact: "cam1" } } }));
    expect(current.stop).not.toHaveBeenCalled();
    expect(screen.getByTestId("lobby-cam")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByText(/摄像头可能被占用/).length).toBeGreaterThan(0);
  });

  it("disposes a late preview after dismissal", async () => {
    const track = camera("late");
    let release!: (stream: Stream) => void;
    mocks.getUserMedia.mockReturnValue(new Promise<Stream>((resolve) => { release = resolve; }));
    const view = start();
    fireEvent.click(screen.getByTestId("lobby-cam"));
    expect(screen.getByTestId("join-meeting")).toBeDisabled();
    expect(screen.getByTestId("lobby-cam")).toBeDisabled();
    view.unmount();
    await act(async () => release(new Stream([track])));
    expect(track.stop).toHaveBeenCalledOnce();
  });
});

describe("expired invitation", () => {
  beforeEach(() => window.history.replaceState(null, "", "/workspace/messages?room=room&meeting=first"));

  it("requires a click to open the attendee's matching report and never joins a replacement", async () => {
    mocks.active.mockResolvedValue({ items: [{ roomId: "room", huddleId: "second", active: true }] });
    mocks.history.mockResolvedValue([{ roomId: "room", huddleId: "first", endedAt: "2026-12-29" }]);
    render(<Meetings {...props} />);
    const open = await screen.findByRole("button", { name: "查看会议报告" });
    expect(screen.queryByTestId("report")).toBeNull();
    fireEvent.click(open);
    expect(screen.getByTestId("report")).toHaveTextContent("first");
    expect(mocks.join).not.toHaveBeenCalled();
  });

  it.each([
    [],
    [{ roomId: "other", huddleId: "first", endedAt: "2026-12-29" }],
    [{ roomId: "room", huddleId: "second", endedAt: "2026-12-29" }],
    [{ roomId: "room", huddleId: "first", endedAt: null }],
  ].map((items) => ({ items })))("keeps the generic prompt without a matching ended meeting ($items)", async ({ items }) => {
    mocks.history.mockResolvedValue(items);
    render(<Meetings {...props} />);
    expect(await screen.findByText("会议已结束或你没有此会话的访问权限。")).toBeVisible();
    expect(screen.queryByRole("button", { name: "查看会议报告" })).toBeNull();
    expect(screen.queryByTestId("join-meeting")).toBeNull();
  });
});
