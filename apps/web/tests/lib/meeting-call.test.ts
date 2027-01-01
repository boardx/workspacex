import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MeetingCall } from "@/lib/workspace-messaging/meeting-call";
import type { MeetingAsr } from "@/lib/workspace-messaging/meeting-asr";
import type { MeetingMedia } from "@/lib/workspace-messaging/meeting-media";
import type { HuddleSession } from "@/lib/workspace-messaging/meeting-api";
import type { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";

const api = vi.hoisted(() => ({
  getMeeting: vi.fn(),
  getMeetingIceServers: vi.fn(),
  renameMeeting: vi.fn(),
  updateMeetingParticipant: vi.fn(),
  appendMeetingSegment: vi.fn(),
  setMeetingRecording: vi.fn(),
  endMeeting: vi.fn(),
  leaveMeeting: vi.fn(),
}));
vi.mock("@/lib/workspace-messaging/meeting-api", () => api);

type AsrOptions = ConstructorParameters<typeof MeetingAsr>[0];
const asrs: AsrOptions[] = [];
const start = vi.fn();
const stop = vi.fn();
const destroy = vi.fn();
const release = vi.fn();
const bindSignaling = vi.fn();
const setMic = vi.fn();
const setCamera = vi.fn();
const changeToken = vi.fn();
let changeMedia: ConstructorParameters<typeof MeetingMedia>[0]["onChange"];
let iceServers: NonNullable<ConstructorParameters<typeof MeetingMedia>[0]["iceServers"]>;
vi.mock("@/lib/workspace-messaging/meeting-asr", () => ({
  MeetingAsr: class {
    constructor(options: AsrOptions) {
      asrs.push(options);
    }
    start = start;
    stop = stop;
    destroy = destroy;
    changeToken = changeToken;
  },
}));
vi.mock("@/lib/workspace-messaging/meeting-media", () => ({
  MeetingMedia: class {
    constructor(private opts: ConstructorParameters<typeof MeetingMedia>[0]) {
      changeMedia = opts.onChange;
      iceServers = opts.iceServers!;
    }
    start(local: MediaStream) {
      this.opts.onChange({
        local,
        remote: new Map(),
        mic: true,
        cam: false,
        sharing: false,
        error: null,
      });
    }
    syncPeers() {}
    setMic = setMic;
    setCamera = setCamera;
    dispose = release;
    bindSignaling = bindSignaling;
  },
}));

const startedAt = new Date().toISOString();
function meeting(record = true): HuddleSession {
  return {
    huddleId: "call-1",
    roomId: "room",
    roomName: "交付",
    title: "例会",
    active: true,
    mode: "video",
    meeting: true,
    theme: "warm_studio",
    startedAt,
    startedByUserId: "a",
    participants: ["a", "b"].map((userId) => ({
      userId,
      displayName: userId,
      joinedAt: startedAt,
      muted: false,
      cameraOn: false,
      screenSharing: false,
      handRaised: false,
      speaking: false,
      seatIndex: 0,
      color: "blue",
      record,
    })),
  };
}

const calls: MeetingCall[] = [];
function setup(record = true) {
  const session = meeting(record);
  const finished = vi.fn();
  const attendance = vi.fn();
  let event!: Parameters<WorkspaceYjsClient["onEvent"]>[0];
  let state!: Parameters<WorkspaceYjsClient["onState"]>[0];
  const client = {
    meetingAttendance: attendance,
    onEvent: (cb: typeof event) => {
      event = cb;
      return vi.fn();
    },
    onState: (cb: typeof state) => {
      state = cb;
      return vi.fn();
    },
  } as unknown as WorkspaceYjsClient;
  const track = { kind: "audio" };
  const stream = { getAudioTracks: () => [track] } as unknown as MediaStream;
  const call = new MeetingCall("token", "a", client, session, stream, record, finished);
  calls.push(call);
  return {
    call,
    finished,
    attendance,
    state,
    session,
    mute: () => changeMedia({
      ...call.snapshot().media,
      mic: false,
      local: { getAudioTracks: () => [] } as unknown as MediaStream,
    }),
    publish: (huddle: HuddleSession | null) => event({ type: "huddle-updated", roomId: "room", huddle }),
    final: (id = "first") => asrs[0]!.onFinal({ id, at: Date.now(), text: "已确认" }),
  };
}

function pending() {
  return new Promise<never>(() => {});
}
const tick = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  start.mockResolvedValue(undefined);
  stop.mockResolvedValue(undefined);
  api.getMeeting.mockImplementation(async () => ({ session: meeting(), segments: [] }));
  api.updateMeetingParticipant.mockImplementation(async () => meeting());
  api.setMeetingRecording.mockImplementation(async (_token, _room, _id, enabled) => meeting(enabled));
  api.leaveMeeting.mockResolvedValue(undefined);
  api.endMeeting.mockResolvedValue({});
  api.appendMeetingSegment.mockImplementation(async (_token, _id, segment) => ({
    ...segment, userId: "a", displayName: "a", sequence: 1,
  }));
});

it("同一席位的并发连接共用临时中继凭据，过期前重新获取，离会后不再请求", async () => {
  const { call } = setup(false);
  const servers = [{ urls: ["turn:relay.test:3478"] }];
  api.getMeetingIceServers.mockResolvedValue({ iceServers: servers, ttlSeconds: 10 });
  expect(await Promise.all([iceServers(), iceServers()])).toEqual([servers, servers]);
  expect(api.getMeetingIceServers).toHaveBeenCalledWith("token", "call-1", startedAt, expect.any(AbortSignal));
  expect(await iceServers()).toEqual(servers);
  expect(api.getMeetingIceServers).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.now() + 8500);
  expect(await iceServers()).toEqual(servers);
  expect(api.getMeetingIceServers).toHaveBeenCalledTimes(2);
  call.dispose();
  expect(await iceServers()).toBeUndefined();
});

it("强制中继重试会重新查询空配置，仍复用有效的席位凭据", async () => {
  const { call } = setup(false);
  const servers = [{ urls: ["turn:relay.test:3478"] }];
  api.getMeetingIceServers.mockResolvedValueOnce({ iceServers: [], ttlSeconds: 0 })
    .mockResolvedValue({ iceServers: servers, ttlSeconds: 3600 });
  expect(await iceServers()).toEqual([]);
  expect(await iceServers()).toEqual([]);
  expect(await iceServers(true)).toEqual(servers);
  expect(await iceServers(true)).toEqual(servers);
  expect(api.getMeetingIceServers).toHaveBeenCalledTimes(2);
  call.dispose();
});

it("首轮中继请求超时后，为强制中继等待慢网响应且不重复请求", async () => {
  const { call } = setup(false);
  const servers = [{ urls: ["turn:relay.test:3478"] }];
  api.getMeetingIceServers.mockImplementationOnce(pending).mockImplementationOnce(() =>
    new Promise(resolve => setTimeout(() => resolve({ iceServers: servers, ttlSeconds: 3600 }), 4000)));
  const initial = iceServers();
  await vi.advanceTimersByTimeAsync(2500);
  expect(await initial).toBeUndefined();
  const retries = Promise.all([iceServers(true), iceServers(true)]);
  await vi.advanceTimersByTimeAsync(4000);
  expect(await retries).toEqual([servers, servers]);
  expect(api.getMeetingIceServers).toHaveBeenCalledTimes(2);
  call.dispose();
});

it("中继请求超时或离会时中止请求，下一次连接可以重新获取", async () => {
  const { call } = setup(false);
  api.getMeetingIceServers.mockImplementation(() => pending());
  const first = iceServers();
  await vi.advanceTimersByTimeAsync(2500);
  expect(await first).toBeUndefined();
  expect(api.getMeetingIceServers.mock.calls[0]![3].aborted).toBe(true);
  const second = iceServers();
  call.dispose();
  expect(await second).toBeUndefined();
  expect(api.getMeetingIceServers.mock.calls[1]![3].aborted).toBe(true);
});

it("从会议信令接收一次关闭指令并实际停采，旧轮询或重复事件不再覆盖本人选择", async () => {
  const { call, publish, session, mute } = setup();
  await tick();
  changeMedia({ ...call.snapshot().media, cam: true, sharing: true });
  const moderated = meeting();
  moderated.hostUserId = "b";
  Object.assign(moderated.participants[0]!, {
    muted: true, cameraOn: false, micVersion: 1, cameraVersion: 1, screenSharing: true,
  });
  setMic.mockImplementation(mute);
  setCamera.mockImplementation(() => changeMedia({ ...call.snapshot().media, cam: false }));
  publish(moderated);
  await tick();
  expect(setMic).toHaveBeenCalledWith(false);
  expect(setCamera).toHaveBeenCalledWith(false);
  expect(stop).toHaveBeenCalledOnce();
  expect(call.snapshot().hostNotice).toMatch(/主持人已将你静音并关闭你的摄像头/);
  expect(api.updateMeetingParticipant).toHaveBeenLastCalledWith("token", "room", "call-1", {
    muted: true, cameraOn: false, screenSharing: true, expectedJoinedAt: startedAt, micVersion: 1, cameraVersion: 1,
  }, expect.any(AbortSignal));
  changeMedia({ ...call.snapshot().media, cam: true, mic: true });
  publish(session);
  publish(moderated);
  expect(setMic).toHaveBeenCalledOnce();
  expect(setCamera).toHaveBeenCalledOnce();
  expect(call.snapshot().media).toMatchObject({ cam: true, mic: true });
  await vi.advanceTimersByTimeAsync(5100);
  expect(call.snapshot().hostNotice).toBeUndefined();
});

it("主持人只操作当前目标席位，过期或权限错误不会导致自己断会", async () => {
  const { call, publish, session, finished } = setup();
  await tick();
  const guest = { ...session.participants[1]!, micVersion: 2 };
  api.updateMeetingParticipant.mockRejectedValueOnce({ status: 404 });
  await expect(call.moderate("mic", [session.participants[0]!, guest])).rejects.toMatchObject({ status: 404 });
  expect(api.updateMeetingParticipant).toHaveBeenLastCalledWith("token", "room", "call-1", {
    moderate: { device: "mic", hostJoinedAt: startedAt, targets: [{ userId: "b", joinedAt: startedAt, version: 2 }] },
  }, expect.any(AbortSignal));
  expect(finished).not.toHaveBeenCalled();
  publish({ ...session, hostUserId: "b" });
  await expect(call.moderate("camera", [guest])).rejects.toThrow("主持人权限已变更");
  expect(release).not.toHaveBeenCalled();
});

it("切换组织使用新凭据和会议身份，保留同一条媒体流和同一席位", async () => {
  const { call, attendance, session, finished } = setup();
  await tick();
  const local = call.snapshot().media.local;
  const next = {
    onEvent: () => vi.fn(), onState: () => vi.fn(), meetingAttendance: vi.fn(), connectionState: "connected",
  };
  const projected = { ...session, roomId: session.huddleId, standalone: true, roomName: "会议" };
  api.getMeeting.mockResolvedValue({ session: projected, segments: [] });
  api.updateMeetingParticipant.mockResolvedValue(projected);
  call.rebind("rotated", next as unknown as WorkspaceYjsClient);
  await tick();
  call.raiseHand();
  await tick();
  expect(next.meetingAttendance).toHaveBeenCalledWith("call-1", "call-1", startedAt, "attach");
  expect(attendance).toHaveBeenCalledTimes(1);
  expect(bindSignaling).toHaveBeenCalledWith(next, "call-1");
  expect(changeToken).toHaveBeenCalledWith("rotated");
  expect(api.updateMeetingParticipant).toHaveBeenLastCalledWith(
    "rotated", "call-1", "call-1", { handRaised: true }, expect.any(AbortSignal),
  );
  expect(call.snapshot().media.local).toBe(local);
  expect(call.snapshot().session).toEqual(projected);
  expect(release).not.toHaveBeenCalled();
  expect(finished).not.toHaveBeenCalled();
  expect(api.leaveMeeting).not.toHaveBeenCalled();
});

it("退出所属频道后仍在同一会场，转为只接收会议消息", async () => {
  const { call, session, attendance, finished } = setup();
  await tick();
  const projected = { ...session, standalone: true, roomId: session.huddleId, roomName: "会议" };
  api.getMeeting.mockResolvedValue({ session: projected, segments: [] });
  await vi.advanceTimersByTimeAsync(2500);
  expect(attendance).toHaveBeenLastCalledWith("call-1", "call-1", startedAt, "attach");
  expect(bindSignaling).toHaveBeenCalledWith(expect.anything(), "call-1");
  expect(attendance.mock.invocationCallOrder.at(-1)).toBeLessThan(bindSignaling.mock.invocationCallOrder[0]!);
  expect(call.snapshot().session).toEqual(projected);
  api.getMeeting.mockResolvedValue({ session, segments: [] });
  await vi.advanceTimersByTimeAsync(2500);
  expect(attendance).toHaveBeenLastCalledWith("room", "call-1", startedAt, "attach");
  expect(bindSignaling).toHaveBeenLastCalledWith(expect.anything(), "room");
  expect(call.snapshot().session).toEqual(session);
  expect(finished).not.toHaveBeenCalled();
  expect(release).not.toHaveBeenCalled();
  expect(api.leaveMeeting).not.toHaveBeenCalled();
});

it("切组时立即取消旧轮询，新身份不会被旧请求的 403 断开", async () => {
  let rejectOld!: (error: unknown) => void;
  api.getMeeting.mockReturnValueOnce(new Promise((_, reject) => { rejectOld = reject; }));
  const { call, finished, session } = setup();
  await tick();
  const signal = api.getMeeting.mock.calls[0]![2] as AbortSignal;
  const next = {
    onEvent: () => vi.fn(), onState: () => vi.fn(), meetingAttendance: vi.fn(), connectionState: "connected",
  } as unknown as WorkspaceYjsClient;
  const projected = { ...session, roomId: session.huddleId, standalone: true, roomName: "会议" };
  api.getMeeting.mockResolvedValue({ session: projected, segments: [] });
  call.rebind("rotated", next);
  expect(signal.aborted).toBe(true);
  expect(api.getMeeting).toHaveBeenCalledTimes(2);
  rejectOld({ status: 403 });
  await tick();
  expect(finished).not.toHaveBeenCalled();
  expect(call.snapshot().session).toEqual(projected);
  expect(call.snapshot().notice).toBe("");
  await vi.advanceTimersByTimeAsync(2500);
  expect(api.getMeeting).toHaveBeenCalledTimes(3);
  expect(api.getMeeting).toHaveBeenLastCalledWith("rotated", "call-1", expect.any(AbortSignal), 0);
});

it("会中改名不会覆盖其他参会人的更新，也不会被迟到的轮询覆盖", async () => {
  const { call, publish } = setup();
  await tick();
  let resolve!: (value: string) => void;
  api.renameMeeting.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  const saving = call.rename("产品同步");
  const latest = meeting();
  latest.participants[1]!.handRaised = true;
  publish(latest);
  let poll!: (value: unknown) => void;
  api.getMeeting.mockReturnValueOnce(new Promise((done) => { poll = done; }));
  await vi.advanceTimersByTimeAsync(2500);
  resolve("产品同步");
  await saving;
  poll({ session: meeting(), segments: [] });
  await tick();
  expect(call.snapshot().session).toEqual({ ...latest, title: "产品同步" });
  publish({ ...latest, title: "产品同步二次修改" });
  expect(call.snapshot().session.title).toBe("产品同步二次修改");
  expect(release).not.toHaveBeenCalled();
});

it("retries the current device state on the next healthy poll and clears only its failure notice", async () => {
  const { call, mute } = setup();
  await tick();
  api.updateMeetingParticipant.mockRejectedValueOnce(new Error("offline"));
  mute();
  await tick();
  expect(call.snapshot().notice).toContain("重试同步");
  expect(api.updateMeetingParticipant).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(2500);
  expect(api.updateMeetingParticipant).toHaveBeenCalledTimes(3);
  expect(api.updateMeetingParticipant.mock.calls[2]?.[3]).toMatchObject({ muted: true });
  expect(call.snapshot().notice).toBe("");
  await vi.advanceTimersByTimeAsync(2500);
  expect(api.updateMeetingParticipant).toHaveBeenCalledTimes(3);
});

it("keeps muted speech local while draining and merges the saved result without skipping a peer", async () => {
  const f = setup();
  await tick();
  let finish!: () => void;
  stop.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  asrs[0]!.onInterim("未确认");
  f.mute();
  asrs[0]!.onInterim("");
  expect(f.call.snapshot()).toMatchObject({
    interim: "", confirming: { text: "未确认" }, listening: false, segments: [],
  });
  expect(api.appendMeetingSegment).not.toHaveBeenCalled();
  api.appendMeetingSegment.mockImplementationOnce(async (_token, _id, segment) => ({
    ...segment, userId: "a", displayName: "a", sequence: 2,
  }));
  f.final();
  await tick();
  const saved = f.call.snapshot().segments[0]!;
  expect(saved.text).toBe("已确认");
  expect(f.call.snapshot().confirming).toBeUndefined();
  finish();
  const peer = { ...saved, userId: "b", displayName: "b", sequence: 1 };
  api.getMeeting.mockResolvedValueOnce({ session: f.session, segments: [peer, saved] });
  await vi.advanceTimersByTimeAsync(2500);
  expect(api.getMeeting.mock.calls.at(-1)?.[3]).toBe(0);
  expect(f.call.snapshot().segments).toEqual([peer, saved]);
});

it("drops unconfirmed text when a mute completes without a final or consent is revoked", async () => {
  const f = setup();
  await tick();
  asrs[0]!.onInterim("未确认");
  f.mute();
  await tick();
  expect(f.call.snapshot().confirming).toBeUndefined();
  expect(api.appendMeetingSegment).not.toHaveBeenCalled();
  const second = setup();
  await tick();
  stop.mockImplementationOnce(pending);
  asrs[1]!.onInterim("撤销前");
  second.mute();
  expect(second.call.snapshot().confirming?.text).toBe("撤销前");
  second.publish(meeting(false));
  expect(second.call.snapshot().confirming).toBeUndefined();
  expect(api.appendMeetingSegment).not.toHaveBeenCalled();
});
afterEach(() => {
  calls.splice(0).forEach((call) => call.dispose());
  asrs.length = 0;
  vi.useRealTimers();
});

it.each([401, 403, 404])("releases media and cancels uploads immediately on HTTP %s", async (status) => {
  api.getMeeting.mockRejectedValueOnce({ status });
  api.appendMeetingSegment.mockImplementation(pending);
  const f = setup();
  f.final();
  await tick();
  expect(f.finished).toHaveBeenCalledWith(undefined, expect.stringContaining("断开"));
  expect(api.appendMeetingSegment.mock.calls[0]![3].aborted).toBe(true);
  expect(release).toHaveBeenCalled();
  expect(destroy).toHaveBeenCalled();
  expect(stop).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("drops a removed participant immediately without submitting a pending tail", async () => {
  const f = setup();
  await tick();
  f.publish({ ...f.session, participants: f.session.participants.slice(1) });
  expect(release).toHaveBeenCalled();
  expect(destroy).toHaveBeenCalled();
  expect(f.finished).toHaveBeenCalledWith(undefined, expect.stringContaining("已不在"));
  f.final();
  expect(api.appendMeetingSegment).not.toHaveBeenCalled();
});

it.each(["event", "host"])(
  "stops media immediately but saves a confirmed tail on %s end",
  async (trigger) => {
    const f = setup();
    await tick();
    let resolve!: () => void;
    stop.mockImplementation(
      () =>
        new Promise<void>((done) => {
          resolve = done;
        }),
    );
    if (trigger === "event") f.publish(null);
    else void f.call.finish("end");
    expect(release).toHaveBeenCalled();
    expect(api.endMeeting).toHaveBeenCalledTimes(trigger === "host" ? 1 : 0);
    expect(f.finished).not.toHaveBeenCalled();
    f.final();
    resolve();
    await tick();
    expect(api.appendMeetingSegment).toHaveBeenCalledOnce();
    expect(f.finished).toHaveBeenCalledWith("call-1");
  },
);

it("honors remote revocation, aborts in-flight uploads and never implicitly enables on remote opt-in", async () => {
  const f = setup();
  await tick();
  api.appendMeetingSegment.mockImplementation(pending);
  f.final();
  f.publish(meeting(false));
  expect(api.appendMeetingSegment.mock.calls[0]![3].aborted).toBe(true);
  expect(f.call.snapshot()).toMatchObject({ record: false, listening: false, unsaved: 0 });
  expect(destroy).toHaveBeenCalledOnce();
  f.publish(meeting(true));
  f.final("stale");
  await tick();
  expect(start).toHaveBeenCalledOnce();
  expect(api.appendMeetingSegment).toHaveBeenCalledOnce();
});

it("does not carry failed segments beyond the consent that created them", async () => {
  const f = setup();
  await tick();
  api.appendMeetingSegment.mockRejectedValue(new Error("offline"));
  f.final();
  await tick();
  expect(f.call.snapshot().unsaved).toBe(1);
  await f.call.toggleRecord();
  expect(api.setMeetingRecording).toHaveBeenCalledWith(
    "token",
    "room",
    "call-1",
    false,
    expect.any(AbortSignal),
  );
  expect(f.call.snapshot()).toMatchObject({
    record: false,
    unsaved: 0,
    notice: expect.stringContaining("未能同步"),
  });
  api.appendMeetingSegment.mockClear();
  await f.call.toggleRecord();
  f.final("stale");
  await f.call.flush();
  expect(api.appendMeetingSegment).not.toHaveBeenCalled();
  expect(start).toHaveBeenCalledTimes(2);
});

it("retries a failed revocation after reconnect without restarting capture", async () => {
  const f = setup();
  await tick();
  api.setMeetingRecording.mockRejectedValueOnce(new Error("offline"));
  await f.call.toggleRecord();
  expect(f.call.snapshot().record).toBe(false);
  await vi.advanceTimersByTimeAsync(2500);
  expect(api.setMeetingRecording.mock.calls.map((args) => args[3])).toEqual([false, false]);
  expect(f.call.snapshot()).toMatchObject({ record: false, busy: false });
  expect(start).toHaveBeenCalledOnce();
});

it("attaches only this join on initial connect and reconnect, and rejects an obsolete local seat", async () => {
  const f = setup();
  await tick();
  f.state("offline");
  await vi.advanceTimersByTimeAsync(5_000);
  f.state("connected");
  expect(f.attendance.mock.calls).toEqual([
    ["room", "call-1", startedAt, "attach"],
    ["room", "call-1", startedAt, "attach"],
  ]);
  const replacement = meeting();
  replacement.participants[0]!.joinedAt = new Date(Date.parse(startedAt) + 1).toISOString();
  f.publish(replacement);
  expect(f.finished).toHaveBeenCalledWith(undefined, expect.stringContaining("已不在"));
  expect(f.attendance).toHaveBeenLastCalledWith("room", "call-1", startedAt, "leave");
  expect(api.leaveMeeting).not.toHaveBeenCalled();
});

it("can abandon a hung exit, releases immediately and never calls finished", async () => {
  const f = setup();
  await tick();
  api.endMeeting.mockImplementation(pending);
  const finishing = f.call.finish("end");
  f.call.abandon();
  f.call.abandon();
  expect(api.endMeeting.mock.calls[0]![2].aborted).toBe(true);
  expect(api.leaveMeeting).toHaveBeenCalledOnce();
  expect(api.leaveMeeting).toHaveBeenCalledWith("token", "room", "call-1", undefined, startedAt);
  expect(f.attendance).toHaveBeenLastCalledWith("room", "call-1", startedAt, "leave");
  await finishing;
  expect(f.finished).not.toHaveBeenCalled();
});

it("sends a keepalive POST scoped to the current join on pagehide", async () => {
  const real = await vi.importActual<typeof import("@/lib/workspace-messaging/meeting-api")>("@/lib/workspace-messaging/meeting-api");
  const roomId = "33333333-3333-4333-8333-333333333333";
  const huddleId = "55555555-5555-4555-8555-555555555555";
  const fetch = vi.fn(async () => Response.json({ roomId, huddle: null }));
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://localhost:3200");
  try {
    await real.leaveMeeting("token", roomId, huddleId, undefined, startedAt);
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/huddle/leave"), expect.objectContaining({
      keepalive: true, method: "POST", body: JSON.stringify({ expectedId: huddleId, expectedJoinedAt: startedAt }),
    }));
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it("retries an end after failed upload without ending twice or uploading discarded speech", async () => {
  const f = setup();
  await tick();
  api.appendMeetingSegment.mockRejectedValue(new Error("network"));
  f.final();
  await tick();
  await f.call.finish("end");
  expect(f.call.snapshot()).toMatchObject({ ended: true, unsaved: 1 });
  api.appendMeetingSegment.mockClear();
  f.call.retryFinish(true);
  await tick();
  expect(api.appendMeetingSegment).not.toHaveBeenCalled();
  expect(api.endMeeting).toHaveBeenCalledOnce();
  expect(f.finished).toHaveBeenCalledWith("call-1");
});

it("aborts a pending upload when the user opts to discard before leaving", async () => {
  const f = setup();
  await tick();
  api.appendMeetingSegment.mockImplementation(pending);
  f.final();
  await f.call.finish("leave", true);
  expect(api.appendMeetingSegment.mock.calls[0]![3].aborted).toBe(true);
  expect(api.appendMeetingSegment).toHaveBeenCalledOnce();
  expect(f.finished).toHaveBeenCalledWith(undefined);
});

it.each(["leave", "end", "ended", "abandon", "disconnect"] as const)(
  "exiting via %s clears active screen sharing before any pending network confirmation", async (mode) => {
    const f = setup(false);
    await tick();
    changeMedia({ ...f.call.snapshot().media, sharing: true });
    await tick();
    api.leaveMeeting.mockImplementation(pending);
    api.endMeeting.mockImplementation(pending);
    if (mode === "abandon") f.call.abandon();
    else if (mode === "disconnect") {
      f.state("offline");
      await vi.advanceTimersByTimeAsync(30001);
    } else if (mode === "ended") f.publish(null);
    else void f.call.finish(mode);
    expect(release).toHaveBeenCalled();
    expect(f.call.snapshot().media.sharing).toBe(false);
    if (mode === "leave" || mode === "end") expect(f.finished).not.toHaveBeenCalled();
  },
);

it("仅轮询失败时立即刷新会议，不关闭正常信令或等到下次轮询", async () => {
  api.getMeeting.mockRejectedValueOnce(new Error("offline"));
  const { call } = setup(false);
  await tick();
  expect(call.serviceReconnecting).toBe(true);
  call.retryService();
  call.retryService();
  await tick();
  expect(api.getMeeting).toHaveBeenCalledTimes(2);
  expect(call.serviceReconnecting).toBe(false);
  expect(call.snapshot().notice).toBe("");
});

it.each(["api", "socket"])("warns and disconnects after prolonged %s loss", async (source) => {
  if (source === "api") api.getMeeting.mockImplementation(pending);
  const f = setup();
  if (source === "socket") f.state("offline");
  await vi.advanceTimersByTimeAsync(9000);
  expect(f.call.snapshot().notice).toContain("重连");
  expect(release).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30000);
  expect(release).toHaveBeenCalled();
  expect(f.finished).toHaveBeenCalledWith(undefined, expect.stringContaining("超时"));
});

it("bounds a stalled leave request and exposes retry instead of trapping the UI", async () => {
  const f = setup();
  await tick();
  api.leaveMeeting.mockImplementation(pending);
  api.getMeeting.mockImplementation(pending);
  const exiting = f.call.finish("leave");
  await vi.advanceTimersByTimeAsync(16000);
  await exiting;
  expect(f.call.snapshot()).toMatchObject({
    closing: false,
    ended: true,
    notice: expect.stringContaining("未能确认离会"),
  });
});
