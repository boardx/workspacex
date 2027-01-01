import { createRequire } from "node:module";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { MeetingMediaState } from "../lib/workspace-messaging/meeting-media";
import type { WorkspaceMessagingEvent } from "../lib/workspace-messaging/yjs-client";

test.use({
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
  },
});

test("V2 双人 WebRTC 发送语音、形象和动作，不发布相机，屏幕独立共享", async ({ page }) => {
  const require = createRequire(path.resolve(__dirname, "../package.json"));
  const { build } = require(require.resolve("esbuild", { paths: [require.resolve("tsx")] }));
  const result = await build({
    entryPoints: [path.resolve(__dirname, "../lib/workspace-messaging/meeting-media.ts")],
    bundle: true, write: false, globalName: "meeting", platform: "browser",
    banner: { js: "window.process = {env:{NEXT_PUBLIC_WEBRTC_ICE_SERVERS:'[{\"urls\":\"stun:127.0.0.1:3478\"}]'}};" },
  });
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "<main />" }));
  await page.goto("http://127.0.0.1/");
  await page.addScriptTag({ content: result.outputFiles[0].text });
  const outcome = await page.evaluate(async () => {
    const { MeetingMedia } = (window as unknown as { meeting: typeof import("../lib/workspace-messaging/meeting-media") }).meeting;
    const pcs: RTCPeerConnection[] = [];
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(config?: RTCConfiguration) {
        super(config);
        pcs.push(this);
      }
    };
    const listeners = new Map<string, (event: WorkspaceMessagingEvent) => void>();
    const state = new Map<string, MeetingMediaState>();
    const member = (selfId: string, avatarPreset: string) => new MeetingMedia({
      selfId, roomId: "room", meetingId: "meeting", avatarV2: true, avatarPreset,
      onChange: (value) => { state.set(selfId, value); },
      client: {
        connectionState: "connected",
        onEvent(fn) { listeners.set(selfId, fn); return () => listeners.delete(selfId); },
        onState() { return () => {}; },
        sendHuddleSignal(roomId, signalType, payload, target) {
          const event = { type: "huddle-signal", roomId, fromUserId: selfId, signalType, payload } as const;
          setTimeout(() => listeners.get(target!)?.(structuredClone(event)), 0);
        },
      },
    });
    const wait = async (label: string, check: () => boolean | Promise<boolean>) => {
      const deadline = performance.now() + 9000;
      while (!(await check())) {
        if (performance.now() > deadline) throw new Error(label);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    async function inbound(kind: string) {
      let count = 0;
      for (const pc of pcs) (await pc.getStats()).forEach((s) => {
        if (s.type === "inbound-rtp" && s.kind === kind && s.bytesReceived > 0) count++;
      });
      return count;
    }
    const a = member("alice", "designer");
    const b = member("bob", "host");
    const ids = ["alice", "bob"];
    const devices = () => navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    const outgoing = () => pcs.flatMap(p => p.getSenders()).filter(s => s.track?.kind === "video");
    try {
      await a.start(await devices(), ids);
      await b.start(await devices(), ids);
      await wait("双向语音", async () => await inbound("audio") === 2);
      const remote = () => b.avatar!.read("alice", performance.now());
      await wait("双向形象", () => remote().preset === "designer" && a.avatar!.read("bob", performance.now()).preset === "host");
      a.avatar!.setPreset("architect");
      await wait("会中更换形象", () => remote().preset === "architect");
      const bytes = new Uint8Array(58);
      bytes.set([0xa2, 1, 0, 128, 128, 128]);
      bytes[6 + 25] = 255;
      await wait("动作到达", () => {
        a.avatar!.publish(bytes.buffer);
        return remote().pose?.mouth === 1;
      });
      await a.setCamera(false);
      await a.setCamera(true);
      const camera = a.camera.snapshot().source;
      const privateVideo = !!camera && state.get("alice")!.cam && outgoing().length === 0 &&
        await inbound("video") === 0 && !state.get("bob")!.remote.get("alice")?.getVideoTracks().length;
      await a.setShare(true);
      await wait("共享到达", async () => !!state.get("bob")!.remoteScreens?.get("alice") && await inbound("video") === 1);
      const onlyScreen = outgoing().length === 1 && outgoing()[0]?.track === state.get("alice")?.localScreen?.getVideoTracks()[0]
        && camera?.readyState === "live";
      await a.setShare(false);
      await wait("停止共享", () => outgoing().length === 0 && !state.get("bob")!.remoteScreens?.size);
      await wait("过时动作失效", () => !remote().pose);
      b.syncPeers(["bob"]);
      return { privateVideo, onlyScreen, detached: !remote().preset };
    } finally {
      a.dispose();
      b.dispose();
    }
  });
  expect(outcome).toEqual({ privateVideo: true, onlyScreen: true, detached: true });
});

test("V2 预览在本机从合成数字人画面提取动作，关闭摄像头释放输入", async ({ page }) => {
  const root = path.resolve(__dirname, "..");
  const require = createRequire(path.join(root, "package.json"));
  const { build } = require(require.resolve("esbuild", { paths: [require.resolve("tsx")] }));
  const bundle = await build({
    stdin: {
      contents: `
        import { createRoot } from "react-dom/client";
        import { Lobby } from "./components/workspace-messaging/meeting/lobby";
        import "./components/workspace-messaging/meeting/base.css";
        createRoot(document.querySelector("main")).render(
          <Lobby ready name="测试" intent={{ roomId: "", name: "V2", mode: "video", avatarV2: true }}
            join={async () => {}} close={() => {}} />
        );
      `, resolveDir: root, loader: "tsx",
    },
    tsconfig: path.join(root, "tsconfig.json"), jsx: "automatic", bundle: true,
    platform: "browser", outdir: "out", write: false,
    define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  });
  const assets = new Set(["face.js", "avatarx.wasm", "face_landmarker.task", "vendor/vision_bundle.js",
    "vendor/wasm/vision_wasm_internal.wasm", "vendor/wasm/vision_wasm_internal.js"]);
  const requests: string[] = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://127.0.0.1") return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><main></main>" });
    const key = url.pathname.replace(/^\/meeting-background\//, "");
    if (!assets.has(key)) return route.abort();
    requests.push(key);
    const file = key.startsWith("vendor/")
      ? path.join(root, "node_modules/@mediapipe/tasks-vision", key.slice(7))
      : path.join(root, "public/meeting-background", key);
    return route.fulfill({ path: file });
  });
  await page.goto("http://127.0.0.1/");
  for (const file of bundle.outputFiles) {
    if (file.path.endsWith(".css")) await page.addStyleTag({ content: file.text });
    else await page.addScriptTag({ content: file.text });
  }
  await page.locator(".ax-chooser select").selectOption("designer");
  await expect(page.locator(".ax-portrait canvas")).toHaveAttribute("data-preset", "designer", { timeout: 15000 });
  expect(requests).toHaveLength(0);
  // Use the app's own rig as a camera fixture. Never access a physical camera.
  await page.evaluate(() => {
    const source = document.querySelector("canvas")!;
    const input = document.createElement("canvas");
    input.width = input.height = 400;
    const ctx = input.getContext("2d")!;
    const timer = setInterval(() => {
      ctx.fillStyle = "#dcdcdc";
      ctx.fillRect(0, 0, 400, 400);
      ctx.drawImage(source, 0, 0, 400, 400);
    }, 60);
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = input.captureStream(15);
      const track = stream.getVideoTracks()[0]!;
      const stopped = setInterval(() => {
        if (track.readyState !== "ended") return;
        document.body.dataset.released = "true";
        clearInterval(stopped);
        clearInterval(timer);
      }, 50);
      return stream;
    };
  });
  await page.getByTestId("lobby-cam").click();
  await expect(page.getByRole("status").filter({ hasText: "本机动捕中" })).toBeVisible({ timeout: 15000 });
  expect(requests).toContain("avatarx.wasm");
  await page.getByTestId("lobby-cam").click();
  await expect(page.locator("body")).toHaveAttribute("data-released", "true");
});
