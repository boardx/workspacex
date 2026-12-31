import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MeetingQuality } from "@/lib/workspace-messaging/meeting-quality";

const good = { currentRoundTripTime: 0.04, availableOutgoingBitrate: 4_000_000 };
function report(pair: Partial<RTCIceCandidatePairStats> = good, loss?: number, cpu = false) {
  return new Map([
    ["transport", { type: "transport", selectedCandidatePairId: "active" }],
    ["old", { type: "candidate-pair", state: "succeeded", nominated: true, currentRoundTripTime: 1.8 }],
    ["active", { type: "candidate-pair", state: "succeeded", ...pair }],
    ["remote", { type: "remote-inbound-rtp", id: "remote", fractionLost: loss, timestamp: Date.now() }],
    ["out", { type: "outbound-rtp", kind: "video", qualityLimitationReason: cpu ? "cpu" : "none" }],
  ] as [string, object][]) as RTCStatsReport;
}

function sender(kind: string) {
  let params = { encodings: [{ active: true, rid: "one" }] } as RTCRtpSendParameters;
  return {
    receiver: { track: { kind } },
    sender: {
      track: { kind, getSettings: () => ({ width: 1280, height: 720 }) } as MediaStreamTrack | null,
      getParameters: () => structuredClone(params),
      setParameters: vi.fn(async (next: RTCRtpSendParameters) => { params = next; }),
    },
    encoding: () => params.encodings[0]!,
  };
}
const links: MeetingQuality[] = [];
function setup() {
  const [audio, camera, screen] = [sender("audio"), sender("video"), sender("video")] as const;
  const stats = vi.fn(async () => report());
  const pc = { getTransceivers: () => [audio, camera, screen], getStats: stats };
  const link = new MeetingQuality(pc as unknown as RTCPeerConnection);
  links.push(link);
  link.update(1);
  return { link, stats, audio, camera, screen };
}
const sample = (n = 1) => vi.advanceTimersByTimeAsync(n * 2000);
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
});
afterEach(() => {
  for (const link of links.splice(0)) link.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("按发送份数收紧总视频预算，共享优先于摄像头，离会释放预算", async () => {
  const { link, audio, camera, screen } = setup();
  await sample(0);
  const total = () => camera.encoding().maxBitrate! + screen.encoding().maxBitrate!;
  const initial = total();
  expect(screen.encoding().maxBitrate).toBeGreaterThan(camera.encoding().maxBitrate!);
  expect(audio.encoding()).toMatchObject({ active: true, priority: "high", rid: "one" });
  for (const count of [4, 10, 31]) {
    link.update(count);
    await sample(0);
    expect(total() * count).toBeLessThan(6_000_000);
    expect(total()).toBeLessThan(initial);
    expect(screen.encoding().active).toBe(true);
  }
  link.update(1);
  await sample(0);
  expect(total()).toBe(initial);
  screen.sender.track = null;
  link.update(1);
  await sample(0);
  expect(camera.encoding().maxBitrate).toBeGreaterThan(initial / 3);
});

it("持续丢包才降档，稳定后逐级回升，不影响其他人或音频", async () => {
  const poor = setup(), healthy = setup();
  await sample(0);
  const initial = healthy.screen.encoding().maxBitrate!;
  const initialCam = healthy.camera.encoding().maxBitrate!;
  poor.stats.mockImplementation(async () => report(good, 0.22));
  await sample();
  expect(poor.screen.encoding().maxBitrate).toBe(initial);
  await sample();
  const reduced = poor.screen.encoding().maxBitrate!;
  expect(reduced).toBeLessThan(initial);
  expect(poor.camera.encoding().maxBitrate).toBeLessThan(initialCam);
  expect(poor.audio.encoding()).toEqual(healthy.audio.encoding());
  expect(healthy.screen.encoding().maxBitrate).toBe(initial);
  expect(healthy.screen.sender.setParameters).toHaveBeenCalledTimes(1);
  poor.stats.mockImplementation(async () => report(good, 0));
  await sample(3);
  expect(poor.screen.encoding().maxBitrate).toBe(reduced);
  await sample();
  expect(poor.screen.encoding().maxBitrate).toBeGreaterThan(reduced);
  expect(poor.screen.encoding().maxBitrate).toBeLessThan(initial);
  await sample(4);
  expect(poor.screen.encoding().maxBitrate).toBe(initial);
});

it.each(["rtt", "uplink", "cpu"])("持续 %s 瓶颈限制视频，突发异常和旧候选不会误降", async (source) => {
  const { stats, screen } = setup();
  const weak = () => report(source === "rtt" ? { currentRoundTripTime: 0.84 } :
    source === "uplink" ? { availableOutgoingBitrate: 220_000 } : good, 0, source === "cpu");
  stats.mockResolvedValueOnce(weak());
  await sample(4);
  expect(screen.sender.setParameters).toHaveBeenCalledTimes(1);
  stats.mockImplementation(async () => weak());
  await sample(2);
  expect(screen.sender.setParameters).toHaveBeenCalledTimes(2);
});

it("采样不重叠，断开后丢弃迟到的反馈，不再调节发送器", async () => {
  const { stats, link, screen } = setup();
  let resolve!: (s: RTCStatsReport) => void;
  stats.mockImplementation(() => new Promise((done) => { resolve = done; }));
  await sample(4);
  expect(stats).toHaveBeenCalledOnce();
  link.dispose();
  resolve(report(good, 0.5));
  await sample(2);
  expect(stats).toHaveBeenCalledOnce();
  expect(screen.sender.setParameters).toHaveBeenCalledTimes(1);
});

it("仅一条轨无帧、静止共享或后台时不提示对端断流", async () => {
  const sync = vi.fn(), stalled = vi.fn();
  const stats = vi.fn(async () => new Map([
    ["voice", { type: "inbound-rtp", packetsReceived: Date.now() }],
    ["screen", { type: "inbound-rtp", packetsReceived: 80 }],
  ]));
  const expected = vi.fn(() => true);
  const link = new MeetingQuality({ getTransceivers: () => [], getStats: stats } as unknown as RTCPeerConnection,
    { sync, stalled, expected });
  links.push(link);
  link.update(1);
  await sample(8);
  expected.mockReturnValue(false);
  await sample(10);
  expect(stats).toHaveBeenCalledTimes(8);
  expect(sync).not.toHaveBeenCalled();
  expect(stalled).not.toHaveBeenCalled();
});

it("旧版单视频槽共享时用共享预算，浏览器拒绝分辨率设置时只改码率", async () => {
  const video = sender("video");
  video.sender.setParameters.mockRejectedValueOnce(new DOMException("scale", "NotSupportedError"));
  const link = new MeetingQuality({ getTransceivers: () => [video] } as unknown as RTCPeerConnection);
  links.push(link);
  link.update(1, true);
  await sample(0);
  const share = video.encoding().maxBitrate!;
  expect(share).toBeGreaterThan(0);
  expect(video.encoding().scaleResolutionDownBy).toBeUndefined();
  link.update(1, false);
  await sample(0);
  expect(video.encoding().maxBitrate).toBeLessThan(share);
  expect(video.sender.setParameters).toHaveBeenCalledTimes(3);
});

it.each([10, 31])("同时向 %i 个接收端发送时，拥塞仍能逐级下调和恢复", async (n) => {
  const { link, stats, camera, screen } = setup();
  const budget = () => camera.encoding().maxBitrate! + screen.encoding().maxBitrate!;
  link.update(n);
  await sample(0);
  const baseline = budget();
  stats.mockImplementation(async () => report(good, 0.08));
  await sample(2);
  const mid = budget();
  expect(mid).toBeLessThan(baseline);
  stats.mockImplementation(async () => report(good, 0.2));
  await sample(2);
  expect(budget()).toBeLessThan(mid);
  expect(screen.encoding().maxBitrate!).toBeGreaterThan(camera.encoding().maxBitrate!);
  stats.mockImplementation(async () => report(good, 0));
  await sample(4);
  expect(budget()).toBe(mid);
  await sample(4);
  expect(budget()).toBe(baseline);
});

it("无法区分新旧候选时仅使用接收方反馈", async () => {
  const { stats, screen } = setup();
  const ambiguous = (loss: number) => {
    const rows = report({ nominated: true, currentRoundTripTime: 1 }, loss);
    return new Map([...rows].filter(([id]) => id !== "transport")) as RTCStatsReport;
  };
  stats.mockImplementation(async () => ambiguous(0));
  await sample(3);
  expect(screen.sender.setParameters).toHaveBeenCalledTimes(1);
  stats.mockImplementation(async () => ambiguous(0.2));
  await sample(2);
  expect(screen.sender.setParameters).toHaveBeenCalledTimes(2);
});

it("协商期间两种参数写入都失败后，下次采样仍能写入完整限制", async () => {
  const { link, screen } = setup();
  await sample(0);
  const transient = new DOMException("negotiating", "InvalidStateError");
  screen.sender.setParameters.mockRejectedValueOnce(transient).mockRejectedValueOnce(transient);
  const before = screen.encoding();
  link.update(10);
  await sample(0);
  expect(screen.sender.setParameters).toHaveBeenCalledTimes(3);
  expect(screen.encoding()).toEqual(before);
  await sample();
  expect(screen.sender.setParameters).toHaveBeenCalledTimes(4);
  expect(screen.encoding().maxFramerate!).toBeLessThan(before.maxFramerate!);
});

it("关闭后不会因为迟到的参数写入失败而重新排队", async () => {
  const { link, screen } = setup();
  await sample(0);
  screen.sender.setParameters.mockRejectedValueOnce(new Error("closing"));
  link.update(10);
  link.dispose();
  await sample(2);
  expect(screen.sender.setParameters).toHaveBeenCalledTimes(2);
});

it("接收端每四秒才上报丢包时等待新报告，重复样本不计为恢复或再次拥塞", async () => {
  const { stats, screen } = setup();
  await sample(0);
  const normal = screen.encoding().maxBitrate!;
  const first = report(good, 0.25);
  stats.mockResolvedValue(first);
  await sample(2);
  expect(screen.encoding().maxBitrate).toBe(normal);
  stats.mockResolvedValue(report(good, 0.25));
  await sample();
  const reduced = screen.encoding().maxBitrate!;
  expect(reduced).toBeLessThan(normal);
  for (let i = 0; i < 5; i++) {
    await sample();
    stats.mockResolvedValue(report(good, 0.25));
    await sample();
    expect(screen.encoding().maxBitrate).toBe(reduced);
  }
  // If reports stop entirely, a single stale value must not lock the link.
  await sample(12);
  expect(screen.encoding().maxBitrate).toBe(normal);
});

it.each([600_000, 4_000_000])("可用带宽 %i bps 时，间隔上报的严重丢包不能被较轻的压力覆盖", async (rate) => {
  const { stats, screen, camera } = setup();
  const pair = { availableOutgoingBitrate: rate };
  stats.mockImplementation(async () => report(pair, 0));
  await sample(2);
  const baseline = screen.encoding().maxBitrate;
  await vi.advanceTimersByTimeAsync(1); // A new receiver report has a distinct timestamp.
  for (let i = 0; i < 10; i++) {
    const rows = report(pair, 0.25);
    stats.mockResolvedValue(rows);
    await sample(2);
    if (i === 0) expect(screen.encoding().maxBitrate).toBe(baseline);
    else {
      expect(screen.encoding().maxBitrate).toBe(100_000);
      expect(camera.encoding().maxBitrate).toBe(25_000);
    }
  }
  stats.mockImplementation(async () => report(pair, 0));
  await sample(8);
  expect(screen.encoding().maxBitrate).toBe(baseline);
});

it("多人通话画质稳定时跳过重复的发送器配置读取，设备或参会人数变化时立即更新", async () => {
  const { link, camera, screen, stats } = setup();
  const read = vi.spyOn(screen.sender.track!, "getSettings");
  await sample(4);
  expect(stats).toHaveBeenCalledTimes(4);
  expect(read).not.toHaveBeenCalled();
  await sample();
  expect(read).toHaveBeenCalledOnce(); // A shared window can resize without replacing its track.
  camera.sender.track = null;
  link.update(6);
  expect(read).toHaveBeenCalledTimes(2);
  await sample(0);
  expect(screen.encoding().maxBitrate).toBe(936_000);
});

it("高延迟解除后在 281 kbps 的低带宽估计下分步试探，保留语音余量", async () => {
  const { stats, camera, screen } = setup();
  const rate = (bps: number, rtt = 0.001) => report({ availableOutgoingBitrate: bps, currentRoundTripTime: rtt }, 0);
  stats.mockImplementation(async () => rate(281_000, 0.735));
  await sample(4);
  expect(screen.encoding().maxBitrate).toBe(100_000);
  stats.mockImplementation(async () => rate(281_000));
  await sample(3);
  expect(screen.encoding().maxBitrate).toBe(100_000);
  await sample();
  const ceiling = screen.encoding().maxBitrate!;
  expect(ceiling).toBeGreaterThan(100_000);
  expect(ceiling + camera.encoding().maxBitrate! + 64_000).toBeLessThan(281_000);
  await sample(5);
  expect(screen.encoding().maxBitrate).toBe(ceiling);
  stats.mockImplementation(async () => rate(1_500_000));
  await sample(4);
  expect(screen.encoding().maxBitrate).toBe(480_000);
  await sample(4);
  expect(screen.encoding().maxBitrate).toBe(2_150_000);
});
