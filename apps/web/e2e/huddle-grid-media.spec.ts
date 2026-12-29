import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { expect, test, type Locator } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  const web = path.resolve(__dirname, "..");
  const require = createRequire(path.join(web, "package.json"));
  const { build } = require(require.resolve("esbuild", { paths: [require.resolve("tsx")] }));
  // Run the real stage without an API server, 3D scene or Fabric canvas.
  const bundle = await build({
    bundle: true, write: false, jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    external: ["./spatial-meeting-scene"],
    alias: {
      "@/components/whiteboard/fabric-preview/board-fabric-surface": "data:text/javascript,export const BoardFabricSurface=()=>null",
      "@/lib/i18n/provider": "data:text/javascript,export const useI18n=()=>({ locale:'zh-CN' })",
    },
    stdin: { resolveDir: web, loader: "tsx", contents: `
      import { useEffect, useState } from "react";
      import { createRoot } from "react-dom/client";
      import { HuddleStage } from "./components/workspace-messaging/huddle-stage";
      import { useHuddleSession } from "./components/workspace-messaging/use-huddle-session";
      import { WebRtcVoiceMesh } from "./lib/workspace-messaging/webrtc-voice-mesh";
      window.createVoiceMesh = (client) => new WebRtcVoiceMesh("room", "self", client);
      const root = createRoot(document.querySelector("main"));
      const connection = {
        connectionState: "connected",
        onState(cb) {
          const offline = () => cb("reconnecting");
          window.addEventListener("offline", offline);
          return () => window.removeEventListener("offline", offline);
        },
      };
      const session = { roomId: "room", huddleId: "meeting", title: "会议宫格", mode: "video", startedAt: new Date().toISOString() };
      function Meeting() {
        const [me, setMe] = useState({ userId: "self", displayName: "测试成员", muted: true, cameraOn: false, screenSharing: false, seatIndex: 0 });
        // Leave HTTP intentionally never settles. The client must still release all inputs.
        const { joinedHuddle, joinHuddle, exitHuddle, huddleNotice } = useHuddleSession(connection, () => new Promise(() => {}));
        useEffect(() => {
          void joinHuddle(Promise.resolve(session));
          window.delayedRejoin = async () => {
            let grant;
            const joining = joinHuddle(new Promise(resolve => { grant = resolve; }));
            window.dispatchEvent(new Event("offline"));
            grant(session);
            await joining;
          };
        }, [joinHuddle]);
        if (!joinedHuddle) return <p role="status">{huddleNotice}</p>;
        return <HuddleStage session={{ ...session, participants: [me] }} selfUserId={me.userId} yjsClient={null}
          onUpdateMe={async patch => setMe(prev => ({ ...prev, ...patch }))}
          onLeave={() => exitHuddle(session.roomId)} />;
      }
      root.render(<Meeting />);
    ` },
  });
  const config = require("tailwindcss/loadConfig")(path.join(web, "tailwind.config.ts"));
  const content = ["components/workspace-messaging/huddle*.tsx", "components/ui/button.tsx"].map(file => path.join(web, file));
  const from = path.join(web, "app/globals.css");
  const css = await require("postcss")([require("tailwindcss")({ ...config, content })]).process(readFileSync(from), { from });
  await page.route("http://127.0.0.1/", route => route.fulfill({ contentType: "text/html", body: '<!doctype html><main style="height:100vh"></main>' }));
  await page.goto("http://127.0.0.1/");
  await page.addStyleTag({ content: css.css });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
});

// Sample the painted video area so an opaque loading overlay also fails the test.
async function expectFrame(video: Locator, color: "red" | "blue") {
  await expect(video).toBeInViewport();
  await expect.poll(async () => {
    const png = await video.screenshot();
    return video.evaluate(async (element, base64) => {
      if (!(element instanceof HTMLVideoElement) || element.paused || !element.videoWidth) return "not playing";
      const image = new Image();
      image.src = "data:image/png;base64," + base64;
      await image.decode();
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.drawImage(image, image.width / 2, image.height / 2, 1, 1, 0, 0, 1, 1);
      const rgb = ctx.getImageData(0, 0, 1, 1).data;
      if (rgb[0]! - rgb[2]! > 120) return "red";
      if (rgb[2]! - rgb[0]! > 120) return "blue";
      return [...rgb];
    }, png.toString("base64"));
  }).toBe(color);
}

test("会议宫格显示两路独立画面，静音和切换白板后仍可播放，离会释放采集", async ({ page }) => {
  const tracks = await page.evaluateHandle(() => {
    const captured: Record<"camera" | "screen" | "mic", MediaStreamTrack[]> = { camera: [], screen: [], mic: [] };
    const capture = (source: "camera" | "screen") => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext("2d")!;
      ctx.font = "bold 42px system-ui";
      ctx.textAlign = "center";
      const stream = canvas.captureStream(15);
      const track = stream.getVideoTracks()[0]!;
      captured[source].push(track);
      let x = 0;
      const draw = () => {
        if (track.readyState === "ended") return;
        ctx.fillStyle = source === "camera" ? "#df3030" : "#3064df";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ["#22d3ee", "#facc15", "#a3e635", "#fb7185", "#c4b5fd"].forEach((color, i) => {
          ctx.fillStyle = color;
          ctx.fillRect(i * 128, 284, 128, 56);
        });
        ctx.fillStyle = "white";
        ctx.fillText(source === "camera" ? "摄像头测试" : "屏幕共享测试", 320, 120);
        ctx.fillRect(0, 340, x++ * 5 % canvas.width, 20);
        requestAnimationFrame(draw);
      };
      draw();
      return stream;
    };
    navigator.mediaDevices.getUserMedia = async constraints => {
      if (constraints?.video) return capture("camera");
      const stream = new AudioContext().createMediaStreamDestination().stream;
      captured.mic.push(...stream.getTracks());
      return stream;
    };
    navigator.mediaDevices.getDisplayMedia = async () => capture("screen");
    return captured;
  });

  const camera = page.getByTestId("huddle-camera-video");
  const screen = page.getByTestId("huddle-screen-video");
  const share = page.getByRole("button", { name: "共享屏幕" });
  await page.getByRole("button", { name: "开启镜头" }).click();
  await expectFrame(page.locator("video"), "red");
  await share.click();
  await expectFrame(screen, "blue");
  await expectFrame(camera, "red");
  await test.info().attach("会议宫格双路画面", { body: await page.screenshot(), contentType: "image/png" });

  await page.getByRole("button", { name: "取消静音" }).click();
  await page.getByRole("button", { name: /^静音/ }).click();
  expect(await tracks.evaluate(({ mic }) => mic.map(track => track.readyState))).toEqual(["ended"]);
  await page.getByRole("button", { name: "共享白板" }).click();
  await expect(page.locator("video")).toHaveCount(0);
  await page.getByRole("button", { name: "会议宫格" }).click();
  await expectFrame(camera, "red");
  await expectFrame(screen, "blue");

  await tracks.evaluate(captured => {
    // stop() alone does not dispatch the browser's "Stop sharing" event.
    const display = captured.screen[0]!;
    display.stop();
    display.dispatchEvent(new Event("ended"));
  });
  await expect(screen).toHaveCount(0);
  await expect(share).toBeVisible();
  await expectFrame(camera, "red");
  await share.click();
  await expectFrame(screen, "blue");
  await page.getByRole("button", { name: "离开会议" }).click();
  await expect(page.getByTestId("workspace-huddle-stage")).toHaveCount(0);
  const live = await tracks.evaluate(captured => Object.values(captured).flat().filter(t => t.readyState === "live").map(t => t.id));
  expect(live).toEqual([]);
});

test("拒绝摄像头或屏幕权限时保留关闭状态", async ({ page }) => {
  await page.evaluate(() => {
    const deny = async () => { throw new DOMException("Denied", "NotAllowedError"); };
    navigator.mediaDevices.getUserMedia = deny;
    navigator.mediaDevices.getDisplayMedia = deny;
  });
  for (const [name, notice] of [["开启镜头", /摄像头/], ["共享屏幕", /共享/]] as const) {
    const toggle = page.getByRole("button", { name });
    await toggle.click();
    await expect(page.getByRole("status")).toContainText(notice);
    await expect(toggle).toBeVisible();
    await expect(page.locator("video")).toHaveCount(0);
  }
});

test("离会后才完成的屏幕授权会立即释放", async ({ page }) => {
  const grant = await page.evaluateHandle(() => {
    const stream = document.createElement("canvas").captureStream();
    let resolve: (stream: MediaStream) => void;
    navigator.mediaDevices.getDisplayMedia = () => new Promise<MediaStream>(accept => { resolve = accept; });
    return async () => {
      resolve(stream);
      await new Promise(requestAnimationFrame);
      return stream.getVideoTracks()[0]!.readyState;
    };
  });
  await page.getByRole("button", { name: "共享屏幕" }).click();
  await page.getByRole("button", { name: "离开会议" }).click();
  await expect(page.getByTestId("workspace-huddle-stage")).toHaveCount(0);
  expect(await grant.evaluate(release => release())).toBe("ended");
});

test("会议信令断开时释放两路画面并提示重新加入", async ({ page }) => {
  const streams = await page.evaluateHandle(() => {
    const camera = document.createElement("canvas").captureStream();
    const screen = document.createElement("canvas").captureStream();
    navigator.mediaDevices.getUserMedia = async () => camera;
    navigator.mediaDevices.getDisplayMedia = async () => screen;
    return [camera, screen];
  });
  await page.getByRole("button", { name: "开启镜头" }).click();
  await page.getByRole("button", { name: "共享屏幕" }).click();
  await expect(page.locator("video")).toHaveCount(2);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByRole("status")).toContainText("重新加入");
  await expect(page.locator("video")).toHaveCount(0);
  expect(await streams.evaluate(list => list.map(s => s.getTracks()[0]!.readyState))).toEqual(["ended", "ended"]);
  await page.evaluate(() => (window as unknown as { delayedRejoin(): Promise<void> }).delayedRejoin());
  await expect(page.getByRole("status")).toContainText("重新加入");
  await expect(page.getByTestId("workspace-huddle-stage")).toHaveCount(0);
});

test("离会后才完成的语音授权不会恢复采集或信令", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const stream = new AudioContext().createMediaStreamDestination().stream;
    let grant!: (stream: MediaStream) => void;
    let prompts = 0;
    navigator.mediaDevices.getUserMedia = () => {
      prompts++;
      return new Promise<MediaStream>(resolve => { grant = resolve; });
    };
    let subscribed = false;
    const { createVoiceMesh } = window as unknown as {
      createVoiceMesh: (client: { onEvent: () => void }) => import("../lib/workspace-messaging/webrtc-voice-mesh").WebRtcVoiceMesh;
    };
    const voice = createVoiceMesh({ onEvent: () => { subscribed = true; } });
    const pending = Promise.all([voice.join([], { startMuted: true }), voice.setMuted(false), voice.setMuted(false)]);
    voice.leave();
    grant(stream);
    await pending;
    return { prompts, subscribed, state: stream.getTracks()[0]!.readyState };
  });
  expect(result).toEqual({ prompts: 1, subscribed: false, state: "ended" });
});
