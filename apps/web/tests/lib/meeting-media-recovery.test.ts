import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MeetingMedia, type MeetingMediaState } from "@/lib/workspace-messaging/meeting-media";
import type { WorkspaceMessagingEvent, YjsConnectionState } from "@/lib/workspace-messaging/yjs-client";

const iceServers = [{ urls: "turn:relay.example.test:3478" }];
const loadIce = vi.fn<() => Promise<RTCIceServer[] | undefined>>();
const peers: Peer[] = [];
class Peer {
  connectionState?: RTCPeerConnectionState;
  iceConnectionState: RTCIceConnectionState = "new";
  signalingState = "have-local-offer";
  remoteDescription?: RTCSessionDescriptionInit;
  onconnectionstatechange?: () => void;
  oniceconnectionstatechange?: () => void;
  onicecandidate?: (event: { candidate: RTCIceCandidateInit | null }) => void;
  constructor(readonly config: RTCConfiguration) { peers.push(this); }
  close = vi.fn();
  getTransceivers = () => [];
  getReceivers = () => [];
  addTransceiver() {}
  async createOffer() { return {}; }
  async setLocalDescription() {}
  async setRemoteDescription(description: RTCSessionDescriptionInit) {
    this.remoteDescription = description;
    this.signalingState = "stable";
  }
  addIceCandidate = vi.fn(async (entry: RTCIceCandidateInit) => {
    if (entry.candidate === "unsupported") throw new DOMException("candidate", "OperationError");
  });
}

let state: MeetingMediaState;
let media: MeetingMedia;
let receive: (event: WorkspaceMessagingEvent) => void;
let changeSocket: (state: YjsConnectionState) => void;
const send = vi.fn();
const reconnectNow = vi.fn();
const ready = (id = "one") => send.mock.calls.filter(([, , p, target]) => target === id && p.action === "ready");
async function signal(action: string, fields = {}, id = "one") {
  receive({
    type: "huddle-signal", signalType: "media", roomId: "room", fromUserId: id,
    payload: { meetingId: "call", action, key: "theirs", toKey: ready(id).at(-1)![2].key, ...fields },
  });
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal("MediaStream", class { getTracks() { return []; } });
  vi.stubGlobal("RTCPeerConnection", Peer);
  peers.length = 0;
  send.mockClear();
  reconnectNow.mockClear();
  loadIce.mockReset().mockResolvedValue(iceServers);
  let socket: YjsConnectionState = "connected";
  media = new MeetingMedia({
    iceServers: loadIce, roomId: "room", meetingId: "call", selfId: "me",
    onChange: (next) => { state = next; },
    client: {
      get connectionState() { return socket; }, sendHuddleSignal: send, reconnectNow,
      onState: (fn) => { changeSocket = (next) => { socket = next; fn(next); }; return vi.fn(); },
      onEvent: (fn) => { receive = fn; return vi.fn(); },
    },
  });
  await media.start(new MediaStream(), ["one"]);
  await signal("ready");
});
afterEach(() => {
  media.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("协商丢失时信令恢复立即换握手密钥并尝试中继，保留其他正常连接", async () => {
  const original = ready()[0]![2].key;
  media.syncPeers(["one", "two"]);
  await signal("ready", {}, "two");
  const healthy = peers[1]!;
  healthy.connectionState = "connected";
  healthy.onconnectionstatechange?.();
  const stream = state.remote.get("two");
  changeSocket("reconnecting");
  await vi.advanceTimersByTimeAsync(800);
  changeSocket("connected");
  const retry = ready().at(-1)![2];
  expect(retry.key).not.toBe(original);
  expect(retry.relayOnly).toBe(true);
  expect(peers[0]!.close).toHaveBeenCalledOnce();
  expect(healthy.close).not.toHaveBeenCalled();
  expect(state.allPeersInterrupted).toBe(false);
  expect(state.remote.get("two")).toBe(stream);
  await signal("answer", { toKey: original, sdp: "late" });
  await signal("ack");
  expect(peers.at(-1)!.config.iceTransportPolicy).toBe("relay");
  expect(peers.at(-1)!.remoteDescription).toBeUndefined();
});

it("信令离线期间保留重试预算，恢复时重新协商，重复在线通知不重启", async () => {
  changeSocket("offline");
  await vi.advanceTimersByTimeAsync(21_000);
  expect(peers[0]!.close).not.toHaveBeenCalled();
  changeSocket("connected");
  const key = ready().at(-1)![2].key;
  await signal("ack");
  changeSocket("connected");
  expect(ready().at(-1)![2].key).toBe(key);
  expect(peers.at(-1)!.close).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(12_000);
  expect(ready().at(-1)![2].key).not.toBe(key);
});

it("注入会议中继配置，只有 ICE 事件的浏览器连接成功后持续接收并取消建连超时", async () => {
  const pc = peers[0]!;
  expect(pc.config.iceServers?.[0]).toEqual(iceServers[0]);
  expect(pc.config.iceServers?.length).toBeGreaterThan(1);
  const candidate = { candidate: "mobile", sdpMid: "0", sdpMLineIndex: 0 };
  pc.onicecandidate?.({ candidate });
  expect(send.mock.lastCall?.[2]).toMatchObject({ action: "ice", candidate });
  pc.iceConnectionState = "completed";
  pc.oniceconnectionstatechange?.();
  expect(state.remote.has("one")).toBe(true);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(pc.close).not.toHaveBeenCalled();
  expect(state.error).toBeNull();
  pc.iceConnectionState = "disconnected";
  pc.oniceconnectionstatechange?.();
  await vi.advanceTimersByTimeAsync(3000);
  pc.iceConnectionState = "connected";
  pc.oniceconnectionstatechange?.();
  await vi.advanceTimersByTimeAsync(5000);
  expect(pc.close).not.toHaveBeenCalled();
});

it("WebKit 拒绝 TURN 查询参数时保留 UDP 和 TLS，避免将 TCP 地址误当成 UDP", async () => {
  const custom = {
    urls: ["turn:relay.test:3478?transport=udp", "turn:relay.test:80?transport=tcp", "turns:relay.test:443?transport=tcp"],
    username: "seat",
  };
  loadIce.mockResolvedValueOnce([custom]);
  vi.stubGlobal("RTCPeerConnection", class extends Peer {
    constructor(config: RTCConfiguration) {
      if (config.iceServers?.some((server) => String(server.urls).includes("?"))) {
        throw new DOMException("Invalid TURN URL query string", "SyntaxError");
      }
      super(config);
    }
  });
  media.syncPeers(["two"]);
  await signal("ready", {}, "two");
  expect(peers[1]?.config.iceServers?.[0]).toEqual({
    urls: ["turn:relay.test:3478", "turns:relay.test:443"], username: custom.username,
  });
});

it.each(["SyntaxError", "NotSupportedError"])("浏览器始终拒绝中继时仍可使用默认直连 (%s)", async (reason) => {
  vi.stubGlobal("RTCPeerConnection", class extends Peer {
    constructor(config: RTCConfiguration) {
      if (config.iceServers?.some((server) => String(server.urls).includes("relay.example.test"))) {
        throw new DOMException("Unsupported relay", reason);
      }
      super(config);
    }
  });
  media.syncPeers(["two"]);
  await signal("ready", {}, "two");
  expect(peers[1]?.config.iceServers).toEqual(peers[0]!.config.iceServers?.slice(1));
});

it("单个 ICE 候选失败不中断队列，也不会重建正在传输的连接", async () => {
  const pc = peers[0]!;
  await signal("ice", { candidate: { candidate: "unsupported" } });
  await signal("ice", { candidate: { candidate: "relay" } });
  await signal("answer", { sdp: "answer" });
  expect(pc.addIceCandidate).toHaveBeenLastCalledWith({ candidate: "relay" });
  pc.connectionState = "connected";
  pc.onconnectionstatechange?.();
  await signal("ice", { candidate: { candidate: "unsupported" } });
  await vi.advanceTimersByTimeAsync(15_000);
  expect(pc.close).not.toHaveBeenCalled();
  expect(ready()).toHaveLength(1);
});

it("远端退避重试和耗尽预算均不显示全局提示，仍能手动恢复", async () => {
  await vi.advanceTimersByTimeAsync(12_000);
  expect(ready()).toHaveLength(2);
  expect(state.reconnectNeeded).toBe(true);
  expect(state.allPeersInterrupted).toBe(true);
  expect(state.error).toBeNull();
  await signal("ready", { key: "second" });
  await vi.advanceTimersByTimeAsync(12_000);
  expect(ready()).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(10_000);
  await signal("ready", { key: "third" });
  await vi.advanceTimersByTimeAsync(120_000);
  expect(ready()).toHaveLength(3);
  expect(state.error).toBeNull();
  expect(state.reconnectNeeded).toBe(true);
  expect(reconnectNow).not.toHaveBeenCalled();
  media.retryConnections();
  expect(reconnectNow).toHaveBeenCalledOnce();
  expect(ready()).toHaveLength(4);
  await signal("ready");
  const pc = peers.at(-1)!;
  pc.connectionState = "connected";
  pc.onconnectionstatechange?.();
  expect(state.error).toBeNull();
  expect(state.reconnectNeeded).toBeFalsy();
  expect(state.allPeersInterrupted).toBe(false);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(ready()).toHaveLength(4);
});

it("超时重建时丢弃上一次的中继响应，中继取值失败仍可直接连接", async () => {
  let resolve!: (servers: RTCIceServer[]) => void;
  loadIce.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  media.syncPeers(["two"]);
  await signal("ready", {}, "two");
  await vi.advanceTimersByTimeAsync(12_000);
  resolve(iceServers);
  await vi.advanceTimersByTimeAsync(0);
  expect(peers).toHaveLength(1);
  loadIce.mockRejectedValueOnce(new Error("offline"));
  await signal("ready", {}, "two");
  expect(peers).toHaveLength(2);
  expect(peers[1]!.config.iceServers?.length).toBeGreaterThan(0);
  expect(peers[1]!.config.iceServers).not.toContainEqual(iceServers[0]);
});

it("首次超时双方优先走中继，末次重新允许直连，不通过信令交换中继地址", async () => {
  expect(peers[0]!.config.iceTransportPolicy).toBeUndefined();
  await vi.advanceTimersByTimeAsync(12_000);
  expect(ready().at(-1)![2]).toMatchObject({ relayOnly: true });
  expect(JSON.stringify(ready())).not.toContain("relay.example.test");
  await signal("ack");
  expect(peers.at(-1)!.config.iceTransportPolicy).toBe("relay");
  await vi.advanceTimersByTimeAsync(18_000);
  expect(ready().at(-1)![2]).toMatchObject({ relayOnly: false });
  await signal("ack");
  expect(peers.at(-1)!.config.iceTransportPolicy).toBeUndefined();
});

it("接收方的中继尝试只使用本地配置，缺少可用地址时保持直连", async () => {
  await signal("ready", { key: "next", relayOnly: true });
  expect(peers.at(-1)!.config.iceTransportPolicy).toBe("relay");
  loadIce.mockResolvedValueOnce([]);
  await signal("ready", { key: "other", relayOnly: true });
  expect(peers.at(-1)!.config.iceTransportPolicy).toBeUndefined();
});

it("WebKit 丢弃唯一不可用的 TCP 中继时不强制空中继策略", async () => {
  vi.stubGlobal("RTCPeerConnection", class extends Peer {
    constructor(config: RTCConfiguration) {
      if (config.iceServers?.some((s) => String(s.urls).includes("?"))) throw new DOMException("query", "SyntaxError");
      super(config);
    }
  });
  loadIce.mockResolvedValueOnce([{ urls: "turn:relay.test:80?transport=tcp" }]);
  await signal("ready", { key: "second", relayOnly: true });
  expect(peers).toHaveLength(2);
  expect(peers[1]!.config.iceTransportPolicy).toBeUndefined();
});

it.each(["online", "visibilitychange", "manual"])("%s 只恢复异常对端，不影响正常的第三方，离会移除监听", async (type) => {
  media.syncPeers(["one", "two"]);
  await signal("ready", {}, "two");
  for (const pc of peers) {
    pc.connectionState = "connected";
    pc.onconnectionstatechange?.();
  }
  const [one, two] = peers;
  const healthy = state.remote.get("two");
  one!.connectionState = "failed";
  one!.onconnectionstatechange?.();
  const target = type === "online" ? window : document;
  if (type === "manual") media.retryConnections();
  else target.dispatchEvent(new Event(type));
  expect(reconnectNow).not.toHaveBeenCalled();
  expect(one!.close).toHaveBeenCalledOnce();
  expect(ready()).toHaveLength(2);
  expect(ready("two")).toHaveLength(1);
  expect(two!.close).not.toHaveBeenCalled();
  expect(state.remote.get("two")).toBe(healthy);
  const remove = vi.spyOn(target, "removeEventListener");
  media.dispose();
  if (type !== "manual") expect(remove).toHaveBeenCalledWith(type, expect.any(Function));
  target.dispatchEvent(new Event(type));
  await vi.advanceTimersByTimeAsync(120_000);
  expect(ready()).toHaveLength(2);
});

it("服务器名册与设备信令持续不一致时定向确认，避免因乱序或轮询重复请求", async () => {
  vi.stubGlobal("performance", { now: () => Date.now() });
  const pc = peers[0]!;
  pc.connectionState = "connected";
  pc.onconnectionstatechange?.();
  const check = () => media.syncPeers(["one"], [], [{ userId: "one", muted: false, cameraOn: false, screenSharing: false }]);
  check();
  await vi.advanceTimersByTimeAsync(1000);
  check();
  expect(ready()).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(2000);
  check();
  expect(ready()).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(3000);
  check();
  expect(ready()).toHaveLength(2);
  await signal("ack", { audio: true });
  await vi.advanceTimersByTimeAsync(20000);
  check();
  expect(ready()).toHaveLength(2);
  expect(pc.close).not.toHaveBeenCalled();
  expect(state.mic).toBe(false);
});

it("已收过包的连接短时断流只同步不弹窗，自然恢复后清除诊断，手动修复可走中继", async () => {
  vi.stubGlobal("window", globalThis);
  const pc = peers[0]!;
  let packets = 10;
  Object.assign(pc, { getStats: async () => new Map([["a", { type: "inbound-rtp", packetsReceived: packets }]]) });
  await signal("state", { audio: true });
  pc.connectionState = "connected";
  pc.onconnectionstatechange?.();
  await vi.advanceTimersByTimeAsync(8_000);
  expect(ready()).toHaveLength(2);
  expect(state.error).toBeNull();
  await vi.advanceTimersByTimeAsync(6000);
  expect(state.error).toBeNull();
  expect(state.reconnectNeeded).toBe(true);
  expect(pc.close).not.toHaveBeenCalled();
  packets++;
  await vi.advanceTimersByTimeAsync(2000);
  expect(state.error).toBeNull();
  await signal("state", { audio: false });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(state.error).toBeNull();
  await signal("state", { audio: true });
  await vi.advanceTimersByTimeAsync(14_000);
  media.retryConnections();
  expect(pc.close).toHaveBeenCalledOnce();
  expect(ready().at(-1)![2]).toMatchObject({ relayOnly: true });
});

it("共享无轨时定向重连优先中继，重试中继失败后允许重新直连，保留正常对端", async () => {
  media.syncPeers(["one", "two"], ["one"]);
  await signal("ready", {}, "two");
  const [one, two] = peers;
  two!.connectionState = "connected";
  two!.onconnectionstatechange?.();
  media.reconnectVideo("one", undefined, true);
  expect(one!.close).toHaveBeenCalledOnce();
  expect(ready().at(-1)![2]).toMatchObject({ relayOnly: true });
  await signal("ack");
  expect(peers.at(-1)!.config.iceTransportPolicy).toBe("relay");
  await vi.advanceTimersByTimeAsync(12_000);
  expect(ready().at(-1)![2]).toMatchObject({ relayOnly: false });
  expect(state.error).toBeNull();
  expect(two!.close).not.toHaveBeenCalled();
  expect(reconnectNow).not.toHaveBeenCalled();
});

it("连接成功但持续零入站包时静默尝试一次中继，仍无包时不会无限重建", async () => {
  vi.stubGlobal("window", globalThis);
  const connected = async () => {
    const pc = peers.at(-1)!;
    Object.assign(pc, { getStats: async () => new Map([["t", { type: "transport", selectedCandidatePairId: "pair" }]]) });
    await signal("state", { audio: true });
    pc.connectionState = "connected";
    pc.onconnectionstatechange?.();
    return pc;
  };
  const first = await connected();
  await vi.advanceTimersByTimeAsync(14_000);
  expect(first.close).toHaveBeenCalledOnce();
  expect(ready().at(-1)![2]).toMatchObject({ relayOnly: true });
  await signal("ack");
  const second = await connected();
  await vi.advanceTimersByTimeAsync(90_000);
  expect(second.close).not.toHaveBeenCalled();
  expect(state.error).toBeNull();
  expect(state.reconnectNeeded).toBe(true);
});
