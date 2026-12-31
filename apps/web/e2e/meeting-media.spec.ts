import { createRequire } from "node:module";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { MeetingMediaState } from "../lib/workspace-messaging/meeting-media";
import type { WorkspaceMessagingEvent, YjsConnectionState } from "../lib/workspace-messaging/yjs-client";

test.use({
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
  },
});

test("三人会议按名单和会次互传真实音视频，支持晚入会、切换设备、共享及重连", async ({ page }) => {
  const require = createRequire(path.resolve(__dirname, "../package.json"));
  const { build } = require(require.resolve("esbuild", { paths: [require.resolve("tsx")] }));
  const result = await build({
    entryPoints: [path.resolve(__dirname, "../lib/workspace-messaging/meeting-media.ts")],
    bundle: true,
    write: false,
    globalName: "meeting",
    platform: "browser",
    banner: { js: "window.process = {env:{NEXT_PUBLIC_WEBRTC_ICE_SERVERS:'[{\"urls\":\"stun:127.0.0.1:3478\"}]'}};" },
  });
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "<main />" }));
  await page.goto("http://127.0.0.1/");
  await page.addScriptTag({ content: result.outputFiles[0].text });
  const { quality, ...observed } = await page.evaluate(async () => {
    const { MeetingMedia } = (window as unknown as { meeting: typeof import("../lib/workspace-messaging/meeting-media") }).meeting;
    // Accelerate only quality samples. Keep signaling, real RTP and the audio worklet on wall time.
    const timers: Window = window;
    const interval = timers.setInterval.bind(timers);
    let sampling = false;
    timers.setInterval = (fn, ms, ...args) => ms === 2000 && typeof fn === "function"
      ? interval(() => { if (sampling) fn(...args); }, 120)
      : interval(fn, ms, ...args);
    const pcs: RTCPeerConnection[] = [];
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(config?: RTCConfiguration) {
        super(config);
        pcs.push(this);
      }
    };
    const players = new Map<string, HTMLVideoElement>();
    const listeners = new Map<string, (event: WorkspaceMessagingEvent) => void>();
    const sockets = new Map<string, (state: YjsConnectionState) => void>();
    const states = new Map<string, MeetingMediaState>();
    const ids = ["alice", "bob", "carol"];
    const options = { roomId: "channel-1", meetingId: "huddle-1" };
    const messages: string[] = [];
    function member(selfId: string) {
      return new MeetingMedia({
        ...options, selfId,
        onChange(state) {
          states.set(selfId, state);
          for (const [id, stream] of state.remote) {
            const key = selfId + id;
            const player = players.get(key) ?? document.createElement("video");
            player.autoplay = true;
            player.muted = true;
            if (!players.has(key)) document.body.append(player);
            players.set(key, player);
            if (player.srcObject !== stream) player.srcObject = stream;
          }
        },
        client: {
          connectionState: "connected",
          onEvent(listener) {
            listeners.set(selfId, listener);
            return () => listeners.delete(selfId);
          },
          onState(listener) {
            sockets.set(selfId, listener);
            return () => sockets.delete(selfId);
          },
          sendHuddleSignal(roomId, signalType, payload, targetId) {
            if (!targetId || payload.meetingId !== options.meetingId || signalType !== "media") {
              throw new Error("Unexpected unscoped signal");
            }
            messages.push(targetId);
            const event = { type: "huddle-signal", roomId, fromUserId: selfId, signalType, payload } as const;
            setTimeout(() => listeners.get(targetId)?.(structuredClone(event)), payload.action === "offer" ? 30 : 0);
          },
        },
      });
    }
    const devices = () => navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    const waitFor = async (label: string, check: () => boolean | Promise<boolean>) => {
      const end = Date.now() + 8000;
      while (!await check()) {
        if (Date.now() > end) throw new Error(label + JSON.stringify({
          pcs: pcs.map((pc) => [pc.connectionState,pc.getTransceivers().map(t=>[t.currentDirection,t.sender.track?.kind,t.receiver.track.muted])]),
          traffic: await audioVideoCounts(),
          users: [...states].map(([id, s]) => [id, [...s.remote].map(([k,v])=>[k,v.getTracks().map(t=>t.kind)]), s.error]),
        }));
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
    };
    const audioVideoCounts = async () => {
      const receiving = { audio: 0, video: 0 };
      for (const pc of pcs.filter((pc) => pc.connectionState === "connected")) {
        (await pc.getStats()).forEach((stat) => {
          if (stat.type !== "inbound-rtp" || !stat.packetsReceived) return;
          if (stat.kind === "audio" && stat.bytesReceived > 0) receiving.audio++;
          if (stat.kind === "video" && stat.framesDecoded > 0) receiving.video++;
        });
      }
      return receiving;
    };
    const alice = member("alice");
    const bob = member("bob");
    const carol = member("carol");
    await alice.start(await devices(), ids.slice(0, 2));
    const before = messages.length;
    const forged = { type: "huddle-signal", roomId: options.roomId, signalType: "media",
      fromUserId: "bob", payload: { action: "ready", meetingId: "other", key: "forged" } } as const;
    listeners.get("alice")?.(forged);
    listeners.get("alice")?.({ ...forged, fromUserId: "carol", payload: { ...forged.payload, meetingId: options.meetingId } });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const ignored = before === messages.length && !pcs.length;
    await bob.start(await devices(), ids.slice(0, 2));
    await waitFor("双人通话", async () => (await audioVideoCounts()).video === 2);
    await carol.start(new MediaStream(), ids);
    alice.syncPeers(ids);
    bob.syncPeers(ids);
    await waitFor("只听入会", () => states.get("carol")?.remote.size === 2);
    await Promise.all([carol.setMic(true), carol.setCamera(true)]);
    const carolTracks = () => ["alice", "bob"].map((id) => states.get(id)?.remote.get("carol")?.getTracks().length);
    await waitFor("三人互传", async () => {
      const { audio, video } = await audioVideoCounts();
      return audio === 6 && video === 6 && carolTracks().every((n) => n === 2);
    });
    const traffic = await audioVideoCounts();
    // A successful handshake isn't proof that a receiver can display a frame.
    // Reconnect only the affected pair and ignore a timeout from the old tile.
    const stalled = states.get("alice")!.remote.get("bob")!.getVideoTracks()[0]!;
    const unaffected = states.get("alice")!.remote.get("carol");
    alice.reconnectVideo("bob", stalled);
    await waitFor("受阻的视频恢复", () => {
      const next = states.get("alice")?.remote.get("bob")?.getVideoTracks()[0];
      return !!next && next !== stalled && (players.get("alicebob")?.videoWidth ?? 0) > 0;
    });
    const recovered = states.get("alice")!.remote.get("bob");
    alice.reconnectVideo("bob", stalled);
    const isolated = states.get("alice")!.remote.get("carol") === unaffected &&
      states.get("alice")!.remote.get("bob") === recovered;
    const local = () => states.get("carol")!.local;
    const original = local().getTracks();
    await carol.setMic(true, local().getAudioTracks()[0]!.getSettings().deviceId);
    await carol.setCamera(true, local().getVideoTracks()[0]!.getSettings().deviceId);
    const switched = original.every((t) => t.readyState === "ended");
    const camera = local().getVideoTracks()[0];
    const rejected = await carol.setCamera(true, "missing-camera")
      .then(() => false, () => true);
    const preserved = rejected && local().getVideoTracks()[0] === camera && camera?.readyState === "live";
    await carol.setShare(true);
    const screen = states.get("carol")!.localScreen?.getVideoTracks()[0];
    const viewers = ["alice", "bob"].map((id) => () => states.get(id)!);
    const sharing = states.get("carol")!.sharing && !!screen && screen !== camera &&
      camera?.enabled && local().getVideoTracks()[0] === camera;
    await waitFor("双端独立接收摄像头及共享", async () => {
      const counts = await audioVideoCounts();
      return counts.audio === 6 && counts.video === 8 && viewers.every((view) => {
        const share = view().remoteScreens?.get("carol")?.getVideoTracks()[0];
        const cam = view().remote.get("carol")?.getVideoTracks()[0];
        return share && cam && share !== cam && !cam.muted && !share.muted;
      });
    });
    // Identify the two independent outbound links by the return camera track,
    // not by construction order. Inject feedback only on the sharing side.
    const receiving = (track: MediaStreamTrack) => pcs.find((pc) => pc.getReceivers().some((r) => r.track === track))!;
    const sendingTo = (id: string) => receiving(states.get("carol")!.remote.get(id)!.getVideoTracks()[0]!);
    const weak = sendingTo("alice");
    const healthy = sendingTo("bob");
    const originalCount = pcs.length;
    const rates = (pc: RTCPeerConnection) => [camera, screen].map((track) =>
      pc.getSenders().find((s) => s.track === track)!.getParameters().encodings[0]?.maxBitrate ?? 0);
    let congested = false;
    for (const pc of [weak, healthy]) {
      const actual = pc.getStats.bind(pc);
      pc.getStats = async () => {
        const poor = pc === weak && congested;
        const rtt = poor ? 0.85 : 0.05;
        return new Map<string, object>([
          ...Array.from(await actual()).filter(([, stat]) => stat.type === "inbound-rtp"),
          ["transport", { type: "transport", selectedCandidatePairId: "pair" }],
          ["pair", { type: "candidate-pair", id: "pair", state: "succeeded", nominated: true,
            currentRoundTripTime: rtt, availableOutgoingBitrate: poor ? 220_000 : 5_000_000 }],
          ["loss", { type: "remote-inbound-rtp", id: "loss", kind: "video", fractionLost: poor ? 0.22 : 0,
            roundTripTime: rtt, timestamp: performance.now() }],
        ]);
      };
    }
    sampling = true;
    await waitFor("共享者发送预算", () => [...rates(weak), ...rates(healthy)].every((rate) => rate > 0));
    const baseline = { weak: rates(weak), healthy: rates(healthy) };
    congested = true;
    await waitFor("弱网端摄像头和共享限速", () => rates(weak).every((rate, i) => rate > 0 && rate < baseline.weak[i]!));
    const reduced = { weak: rates(weak), healthy: rates(healthy) };
    const media = () => Promise.all(viewers.map(async (view) => {
      const share = view().remoteScreens!.get("carol")!.getVideoTracks()[0]!;
      let bytes = 0, frames = 0;
      (await receiving(share).getStats()).forEach((stat) => {
        if (stat.type !== "inbound-rtp") return;
        if (stat.kind === "audio") bytes = stat.bytesReceived;
        if (stat.trackIdentifier === share.id) frames = stat.framesDecoded;
      });
      return { audioBytes: bytes, shareFrames: frames };
    }));
    const start = await media();
    let finish = start;
    await waitFor("降档后两端仍接收语音和共享", async () => {
      finish = await media();
      return finish.every(({ audioBytes, shareFrames }, i) =>
        audioBytes > start[i]!.audioBytes && shareFrames >= start[i]!.shareFrames + 3);
    });
    congested = false;
    await waitFor("网络恢复后回升", () => rates(weak).every((rate, i) => rate === baseline.weak[i]));
    const quality = {
      tracks: ["camera", "screen"], baseline, reduced, recovered: { weak: rates(weak), healthy: rates(healthy) },
      receivers: ["weak", "healthy"], start, finish, connectionsAdded: pcs.length - originalCount,
    };
    sampling = false;
    for (const pc of [weak, healthy]) Reflect.deleteProperty(pc, "getStats");
    await carol.setShare(false);
    await waitFor("停止共享保留摄像头", () => viewers.every((view) =>
      !view().remoteScreens?.has("carol") && view().remote.get("carol")?.getVideoTracks().length === 1));
    const restored = screen?.readyState === "ended" && local().getVideoTracks()[0] === camera;
    await Promise.all([carol.setMic(false), carol.setCamera(false)]);
    await waitFor("关闭音视频", () => carolTracks().every((n) => !n));
    await Promise.all([carol.setMic(true), carol.setCamera(true)]);
    await waitFor("重新打开音视频", () => carolTracks().every((n) => n === 2));
    carol.dispose();
    const rejoined = member("carol");
    await rejoined.start(await devices(), ids);
    await waitFor("重新入会", async () => (await audioVideoCounts()).video === 6);
    const pcCount = pcs.length;
    sockets.get("bob")?.("connected");
    await new Promise((resolve) => setTimeout(resolve, 100));
    const stable = pcCount === pcs.length;
    alice.syncPeers(ids.slice(0, 2));
    bob.syncPeers(ids.slice(0, 2));
    const removed = carolTracks().every((n) => n === undefined);
    const tracks = [...states.values()].flatMap((s) => s.local.getTracks());
    for (const engine of [alice, bob, rejoined]) engine.dispose();
    const released = tracks.every((t) => t.readyState === "ended") &&
      pcs.every((pc) => pc.connectionState === "closed") && !sockets.size && !listeners.size;
    return { ignored, traffic, isolated, switched, preserved, sharing, quality, restored, stable, removed, released };
  });
  await test.info().attach("meeting-quality.json", { body: JSON.stringify(quality), contentType: "application/json" });
  expect(quality.connectionsAdded).toBe(0);
  expect(quality.reduced.healthy).toEqual(quality.baseline.healthy);
  expect(quality.recovered.healthy).toEqual(quality.baseline.healthy);
  expect(observed).toEqual({
    ignored: true, traffic: { audio: 6, video: 6 }, isolated: true, switched: true, preserved: true, sharing: true,
    restored: true, stable: true, removed: true, released: true,
  });
});
