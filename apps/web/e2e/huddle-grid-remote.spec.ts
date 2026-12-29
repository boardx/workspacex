import { createRequire } from "node:module";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { GridStreams } from "../lib/workspace-messaging/huddle-video-mesh";
import type { WorkspaceMessagingEvent, YjsConnectionState } from "../lib/workspace-messaging/yjs-client";

test("会议宫格独立传输镜头与共享，隔离会次并支持迟入会和多标签页接管", async ({ page }) => {
  const require = createRequire(path.resolve(__dirname, "../package.json"));
  const { build } = require(require.resolve("esbuild", { paths: [require.resolve("tsx")] }));
  const result = await build({
    entryPoints: [path.resolve(__dirname, "../lib/workspace-messaging/huddle-video-mesh.ts")],
    bundle: true, write: false, platform: "browser", globalName: "grid",
  });
  await page.route("http://127.0.0.1/", (route) => route.fulfill({ contentType: "text/html", body: "<main />" }));
  await page.goto("http://127.0.0.1/");
  await page.addScriptTag({ content: result.outputFiles[0].text });
  const observed = await page.evaluate(async () => {
    const { HuddleVideoMesh } = (window as unknown as { grid: typeof import("../lib/workspace-messaging/huddle-video-mesh") }).grid;
    const pcs: RTCPeerConnection[] = [];
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(config?: RTCConfiguration) {
        super({ ...config, iceServers: [] }); // Local Chromium peers only.
        pcs.push(this);
      }
    };

    type Signal = Extract<WorkspaceMessagingEvent, { type: "huddle-signal" }>;
    const listeners = new Map<string, (event: WorkspaceMessagingEvent) => void>();
    const states = new Map<string, (state: YjsConnectionState) => void>();
    const users = new Map<string, string>();
    const pending: { target: string; event: Signal }[] = [];
    let hold = true;
    const room = { roomId: "room-1", huddleId: "huddle-1" };
    const errors: string[] = [];
    const received = new Map<string, GridStreams | undefined>();
    // The gateway targets a user, so every open tab for that user gets the signal.
    function deliver(target: string, event: Signal) {
      for (const [tab, listener] of listeners) if (users.get(tab) === target) listener(event);
    }
    function member(selfId: string, tab = selfId) {
      users.set(tab, selfId);
      return new HuddleVideoMesh({
        ...room, selfId,
        onChange: (streams) => received.set(tab, streams.get("alice")),
        onError: (message) => errors.push(message),
        client: {
          connectionState: "connected",
          onEvent(listener) {
            listeners.set(tab, listener);
            return () => listeners.delete(tab);
          },
          onState(listener) {
            states.set(tab, listener);
            return () => states.delete(tab);
          },
          sendHuddleSignal(roomId, signalType, payload, target) {
            if (!target || roomId !== room.roomId || payload.gridHuddleId !== room.huddleId) {
              throw new Error("视频信令缺少接收人或会次错误");
            }
            const event: Signal = structuredClone({ type: "huddle-signal", roomId, fromUserId: selfId, signalType, payload });
            if (hold) pending.push({ target, event });
            else setTimeout(() => deliver(target, event), 0);
          },
        },
      });
    }

    const alice = member("alice");
    const bob = member("bob");
    alice.syncPeers(["bob"]);
    bob.syncPeers(["alice"]);
    const ready = pending.find(({ target, event }) => target === "alice" && event.payload.action === "ready")?.event;
    if (!ready) throw new Error("Bob 未发出入会信令");
    const before = [pending.length, pcs.length];
    const receive = listeners.get("alice")!;
    receive({ ...ready, fromUserId: "outsider" });
    receive({ ...ready, payload: { ...ready.payload, gridHuddleId: "previous-huddle" } });
    await new Promise(requestAnimationFrame);
    const ignored = pending.length === before[0] && pcs.length === before[1];
    hold = false;
    for (const { target, event } of pending) deliver(target, event);

    function source(color: string) {
      const canvas = document.createElement("canvas");
      canvas.width = 96;
      canvas.height = 64;
      const ctx = canvas.getContext("2d")!;
      const track = canvas.captureStream(15).getVideoTracks()[0]!;
      let x = 0;
      const timer = setInterval(() => {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 96, 64);
        ctx.fillStyle = "white";
        ctx.fillRect(x++ % 96, 0, 4, 4);
      }, 60);
      return {
        track,
        recolor(next: string) { color = next; },
        stop() { clearInterval(timer); track.stop(); },
      };
    }

    const players = new Map<MediaStream, HTMLVideoElement>();
    const sample = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    function pixel(stream?: MediaStream) {
      if (!stream) return "-";
      let video = players.get(stream);
      if (!video) {
        video = document.createElement("video");
        video.autoplay = video.muted = video.playsInline = true;
        document.body.append(video);
        video.srcObject = stream;
        players.set(stream, video);
      }
      if (video.readyState < 2) return "?";
      sample.drawImage(video, video.videoWidth / 2, video.videoHeight / 2, 1, 1, 0, 0, 1, 1);
      const rgb = sample.getImageData(0, 0, 1, 1).data.slice(0, 3);
      return ["R", "G", "B"].find((_, i) => rgb.every((v, j) => i === j ? v > 190 : v < 65)) ?? "?";
    }
    async function expectFrames(expected: string, ...viewers: string[]) {
      const end = Date.now() + 8000;
      for (;;) {
        const actual = viewers.map((id) => pixel(received.get(id)?.camera) + pixel(received.get(id)?.screen));
        if (actual.every((pair) => pair === expected)) return;
        if (Date.now() > end) throw new Error(JSON.stringify({ viewers, expected, actual, errors }));
        await new Promise(requestAnimationFrame);
      }
    }

    const camera = source("red");
    const screen = source("lime");
    alice.setTrack("camera", camera.track);
    alice.setTrack("screen", screen.track);
    await expectFrames("RG", "bob");
    const original = received.get("bob")!;
    const originalPCs = [...pcs];
    const otherPublisher = member("alice", "alice-2");
    const otherViewer = member("bob", "bob-2");
    otherPublisher.syncPeers(["bob"]);
    otherViewer.syncPeers(["alice"]);
    for (const tab of ["alice-2", "bob-2", "alice", "bob"]) states.get(tab)!("connected");
    // Another tab may have received Bob's initial broadcast and answered it.
    for (const action of ["ack", "bye"]) {
      deliver("bob", {
        ...ready, fromUserId: "alice", signalType: "answer",
        payload: { ...ready.payload, key: "other-alice", toKey: ready.payload.key, action },
      });
    }
    camera.recolor("blue");
    await expectFrames("BG", "bob");
    if (received.get("bob") !== original || originalPCs.some(pc => pc.connectionState !== "connected")) {
      throw new Error("同账号的另一标签页替换了原有视频连接");
    }
    otherViewer.close();
    otherPublisher.close();
    camera.stop();
    alice.setTrack("camera", null);
    screen.recolor("blue"); // The surviving source must still deliver fresh frames.
    await expectFrames("-B", "bob");
    const reopened = source("lime");
    alice.setTrack("camera", reopened.track);
    await expectFrames("GB", "bob");

    // Ada sorts before Alice, so the publisher is now the SDP answerer.
    const ada = member("ada");
    ada.syncPeers(["alice", "bob"]);
    alice.syncPeers(["bob", "ada"]);
    bob.syncPeers(["alice", "ada"]);
    await expectFrames("GB", "bob", "ada");
    screen.stop();
    alice.setTrack("screen", null);
    reopened.recolor("red");
    await expectFrames("R-", "bob", "ada");

    // Minimizing the original stage releases its pair without removing Alice.
    const next = member("alice", "alice-3");
    const replacement = source("blue");
    next.setTrack("screen", replacement.track);
    next.syncPeers(["bob", "ada"]);
    alice.close();
    reopened.stop();
    await expectFrames("-B", "bob", "ada");
    next.close();
    replacement.stop();
    bob.syncPeers(["ada"]);
    ada.syncPeers(["bob"]);
    const removed = !received.get("bob") && !received.get("ada");
    bob.close();
    ada.close();
    const released = pcs.length > 0 && pcs.every((pc) => pc.connectionState === "closed") && !listeners.size && !states.size;
    return { ignored, removed, released, errors };
  });
  expect(observed).toEqual({ ignored: true, removed: true, released: true, errors: [] });
});
