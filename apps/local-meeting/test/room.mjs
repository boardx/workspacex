import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const require = createRequire(process.env.WSX_PLAYWRIGHT_PACKAGE ?? new URL("../../web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");

// Deterministic microphone input still passes through Chromium capture, Opus encode,
// the real Rust socket, remote Opus decode and the avatar's audio analyser.
const temp = await mkdtemp(join(tmpdir(), "wsx-paper-room-"));
const wav = join(temp, "voice.wav");
const samples = 48_000 * 4;
const wave = Buffer.alloc(44 + samples * 2);
wave.write("RIFF", 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write("WAVEfmt ", 8);
wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22);
wave.writeUInt32LE(48_000, 24); wave.writeUInt32LE(96_000, 28);
wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34); wave.write("data", 36);
wave.writeUInt32LE(samples * 2, 40);
for (let i = 0; i < samples; i++) {
  const t = i / 48_000;
  const amplitude = t % 0.8 < 0.55 ? 8_000 * (0.7 + 0.3 * Math.sin(32 * t)) : 0;
  wave.writeInt16LE(Math.round(amplitude * (Math.sin(1382 * t) + 0.4 * Math.sin(2444 * t))), 44 + i * 2);
}
await writeFile(wav, wave);

const probe = createServer().listen(0, "127.0.0.1");
await new Promise((resolve) => probe.once("listening", resolve));
const { port } = probe.address();
await new Promise((resolve) => probe.close(resolve));
const url = `http://127.0.0.1:${port}`;
const server = spawn(process.env.WSX_MEETING_BIN ?? new URL("../target/debug/workspacex-local-meeting", import.meta.url).pathname,
  [], { env: { ...process.env, WSX_MEETING_PORT: String(port) }, stdio: "inherit" });
let browser;
try {
  for (let attempt = 0; ; attempt++) {
    if (attempt === 100 || server.exitCode !== null) throw new Error("Meeting server did not start");
    if (await fetch(url + "/health").then((r) => r.ok).catch(() => false)) break;
    await delay(50);
  }
  const rendererSize = (await (await fetch(url + "/space.wasm")).arrayBuffer()).byteLength;
  assert.ok(rendererSize < 100_000, `3D renderer with furniture is ${rendererSize} bytes`);
  browser = await chromium.launch({
    executablePath: process.env.WSX_CHROMIUM_PATH || undefined,
    args: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`],
  });
  const context = await browser.newContext({ permissions: ["microphone"], viewport: { width: 1440, height: 1000 } });
  const pages = await Promise.all(Array.from({ length: 10 }, (_, i) => context.newPage().then(async (page) => {
    await page.addInitScript(() => {
      const capture = MediaDevices.prototype.getUserMedia;
      MediaDevices.prototype.getUserMedia = function (constraints) {
        if (constraints.video) throw new Error("Camera requested");
        return capture.call(this, constraints);
      };
    });
    await page.goto(url);
    await page.getByLabel("你的名字").fill(`伙伴 ${i + 1}`);
    if (i === 0) await page.getByLabel("服饰").selectOption("4");
    await page.getByRole("button", { name: "加入会议" }).click();
    await page.getByRole("button", { name: "开启麦克风" }).waitFor();
    return page;
  })));
  const [speaker, observer] = pages;
  await observer.getByText("10 / 10 在场").waitFor();
  const model = observer.locator("[data-seat]").filter({ has: observer.getByText("伙伴 1", { exact: true }) });
  assert.equal(await model.getAttribute("data-model"), "4,0,0");
  const scene = observer.locator("#space-canvas");
  await scene.waitFor();
  await observer.waitForFunction(() => document.querySelector("#space-canvas").dataset.space === "0");
  const backgrounds = new Set();
  for (let index = 0; index < 10; index++) {
    await speaker.locator(`button[data-space="${index}"]`).click();
    const apply = speaker.getByRole("button", { name: "同步到会议" });
    if (await apply.isVisible()) await apply.click();
    await observer.waitForFunction((value) => document.querySelector("#space-canvas").dataset.space === String(value), index);
    await observer.evaluate(() => new Promise((resolve) => setTimeout(resolve, 130)));
    backgrounds.add(await scene.evaluate((canvas) => canvas.toDataURL()));
  }
  assert.equal(backgrounds.size, 10);
  await speaker.getByRole("button", { name: "项目工作室" }).click();
  await speaker.getByRole("button", { name: "同步到会议" }).click();
  await observer.getByRole("heading", { name: "项目工作室" }).waitFor();
  const overflow = await context.newPage();
  await overflow.goto(url);
  await overflow.getByLabel("你的名字").fill("额外访客");
  await overflow.getByRole("button", { name: "加入会议" }).click();
  await overflow.getByText("会议已满").waitFor();
  await overflow.close();

  await speaker.getByRole("button", { name: "举手" }).click();
  await observer.locator('[data-raised="true"]').filter({ hasText: "伙伴 1" }).waitFor();
  await speaker.getByLabel("发消息").fill("可以从左侧方案开始。");
  await speaker.getByRole("button", { name: "发送" }).click();
  await observer.getByText("可以从左侧方案开始。").waitFor();
  await speaker.getByRole("button", { name: "共享白板" }).click();
  await observer.getByRole("button", { name: "共享白板" }).click();
  const board = speaker.getByLabel("共享白板", { exact: true });
  await board.hover({ position: { x: 90, y: 150 } });
  await speaker.mouse.down();
  const box = await board.boundingBox();
  await speaker.mouse.move(box.x + 195, box.y + 210, { steps: 8 });
  await speaker.mouse.up();
  await observer.waitForFunction(() => document.querySelector("#board-canvas").dataset.strokes === "1");
  const observerPixels = await observer.locator("#board-canvas").evaluate((canvas) => canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some((value, i) => i % 4 === 3 && value > 0));
  assert.equal(observerPixels, true);
  await observer.getByRole("button", { name: "3D 空间" }).click();

  const metrics = () => fetch(url + "/metrics").then((response) => response.json());
  await Promise.all(pages.map((page) => page.getByRole("button", { name: "开启麦克风" }).click()));
  await Promise.all(pages.map((page) => page.getByRole("button", { name: "静音", exact: true }).waitFor()));
  const remote = observer.locator("[data-seat]").filter({ has: observer.getByText("伙伴 1", { exact: true }) });
  await observer.waitForFunction(() => [...document.querySelectorAll('[data-speaking="true"]')].some((node) => node.querySelector(".person-name")?.textContent === "伙伴 1"));
  assert.equal(await remote.count(), 1);
  const initial = await metrics();
  const start = performance.now();
  await delay(Number(process.env.WSX_MEETING_SAMPLE_MS ?? 10000));
  const end = performance.now();
  const after = await metrics();
  assert.ok(after.audioInPackets - initial.audioInPackets > 400);
  assert.ok(after.audioOutBytes - initial.audioOutBytes > 100_000);
  assert.equal(after.participants, 10);
  if (process.env.WSX_MEETING_SCREENSHOT) {
    await observer.evaluate(() => window.scrollTo(0, 0));
    await observer.screenshot({ path: process.env.WSX_MEETING_SCREENSHOT, fullPage: true });
  }
  for (const page of pages) assert.equal(await page.locator("video").count(), 0);
  await speaker.getByRole("button", { name: "离开" }).click();
  await observer.getByText("9 / 10 在场").waitFor();
  let poseFrames = null;
  if (process.env.WSX_MEETING_TEST_POSE === "1") {
    const cameraPage = await context.newPage();
    await context.grantPermissions(["microphone", "camera"]);
    const poses = [];
    const externalRequests = [];
    cameraPage.on("request", (request) => {
      if (!request.url().startsWith(url + "/") && !request.url().startsWith("blob:")) externalRequests.push(request.url());
    });
    cameraPage.on("websocket", (socket) => {
      socket.on("framesent", ({ payload }) => {
        assert.equal(typeof payload, "string");
        const message = JSON.parse(payload);
        if (message.type === "pose") poses.push(message.pose);
      });
    });
    const portrait = process.env.WSX_MEETING_TEST_FACE;
    if (portrait) await cameraPage.route("**/__test-face.jpg", (request) => request.fulfill({ path: portrait }));
    await cameraPage.addInitScript((usePortrait) => {
      const capture = MediaDevices.prototype.getUserMedia;
      window.cameraCaptures = [];
      MediaDevices.prototype.getUserMedia = async function (constraints) {
        let stream;
        if (usePortrait && constraints.video) {
          const face = new Image();
          face.src = "/__test-face.jpg";
          await face.decode();
          const canvas = document.createElement("canvas");
          canvas.width = 410; canvas.height = 512;
          const drawing = canvas.getContext("2d");
          function paint() {
            drawing.drawImage(face, 0, 0, canvas.width, canvas.height);
            requestAnimationFrame(paint);
          }
          paint();
          stream = canvas.captureStream(15);
        } else {
          stream = await capture.call(this, constraints);
        }
        if (constraints.video) window.cameraCaptures.push(...stream.getVideoTracks());
        return stream;
      };
    }, Boolean(portrait));
    await cameraPage.goto(url);
    await cameraPage.getByLabel("你的名字").fill("可选摄像头");
    await cameraPage.getByRole("button", { name: "加入会议" }).click();
    const enable = cameraPage.getByRole("button", { name: "开启表情跟随" });
    await enable.waitFor();
    assert.equal(await cameraPage.evaluate(() => window.cameraCaptures.length), 0);
    await enable.click();
    const disable = cameraPage.getByRole("button", { name: "关闭表情跟随" });
    await disable.waitFor({ timeout: 30000 });
    for (let i = 0; poses.length < 1 && i < 60; i++) await delay(100);
    assert.ok(poses.length >= 1);
    if (portrait) assert.ok(poses.some((pose) => pose.some((value) => value !== 0)));
    assert.ok(poses.every((pose) => Array.isArray(pose) && pose.length === 5 && pose.every(Number.isInteger)));
    await disable.click();
    await cameraPage.waitForFunction(() => window.cameraCaptures.length === 1 && window.cameraCaptures[0].readyState === "ended");
    assert.deepEqual(externalRequests, []);
    poseFrames = poses.length;
    await cameraPage.close();
  }
  const output = {
    participants: 10, rendererSize, poseFrames, seconds: (end - start) / 1000,
    audioInPackets: after.audioInPackets - initial.audioInPackets,
    audioOutPackets: after.audioOutPackets - initial.audioOutPackets,
    audioInBytes: after.audioInBytes - initial.audioInBytes,
    audioOutBytes: after.audioOutBytes - initial.audioOutBytes,
    roomOutBytes: after.roomOutBytes - initial.roomOutBytes,
    source: "Chromium fake microphone WAV, ten browser pages on one host",
  };
  console.log(JSON.stringify(output, null, 2));
} finally {
  await browser?.close();
  if (server.pid) server.kill();
  await rm(temp, { recursive: true, force: true });
}
