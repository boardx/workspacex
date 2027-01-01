// One QA-created devapp meeting, two isolated guest contexts. Never log Playwright
// exceptions, invitation URLs, storage, request bodies, browser output or images.
import { randomBytes } from "node:crypto";
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { ORIGIN, readQaCredentials } from "../../e2e/support/devapp-aidt-auth-readonly.mjs";

const scenario = process.env.MEETING_V2_SCENARIO || "preview";
const presets = ["designer", "host", "architect"];
const home = ORIGIN + "/workspace/meetings";
const stage = (page) => page.getByTestId("meeting-stage");
const faceWorker = (worker) => worker.url() === ORIGIN + "/meeting-background/face.js";
let step = "release";
function release() {
  // Use the same immutable image/role checks as the other live devapp acceptance job.
  const python = [
    "import runpy,sys",
    "result=runpy.run_path('image-release-host-permissions.py')['aidt_exact_release']()",
    "print(result.get('reason',result['status']))",
    "sys.exit(0 if result['status']=='OBSERVED' else 1)",
  ].join("\n");
  execFileSync("/usr/bin/python3", ["-I", "-B", "-c", python], {
    timeout: 30000, stdio: ["ignore", "inherit", "ignore"],
    env: { PATH: "/usr/bin:/bin", TARGET_ENVIRONMENT: "devapp",
      AIDT_RELEASE_SOURCE: process.env.AIDT_RELEASE_SOURCE, AIDT_RELEASE_TAG: process.env.AIDT_RELEASE_TAG },
  });
}

// No signal or API mocks. In the relay scenario allow only the requested
// transport and drop one real socket in the middle of SDP negotiation.
function instrument(transport) {
  const pcs = new Set();
  const screens = new WeakSet();
  const appearance = new Set();
  let motion = 0, cameraPublished = false;
  let lostKey, resumed = false;
  if (transport === "tcp") {
    window.WebSocket = class extends WebSocket {
      send(data) {
        if (!resumed && typeof data === "string" && data.includes("huddle-signal")) {
          const { type, signalType, payload } = JSON.parse(data);
          if (type === "huddle-signal" && signalType === "media") {
            if (!lostKey && ["offer", "answer"].includes(payload.action)) {
              lostKey = payload.key;
              this.close(4000, "test interruption");
              return;
            }
            if (lostKey && payload.action === "ready" && payload.key !== lostKey && payload.relayOnly) resumed = true;
          }
        }
        super.send(data);
      }
    };
  }
  window.RTCPeerConnection = class extends RTCPeerConnection {
    constructor(config) {
      if (transport) {
        const iceServers = (config?.iceServers ?? []).flatMap(server => {
          const urls = [server.urls].flat().filter(url => /^turn:/i.test(url)
            && (url.endsWith("?transport=" + transport) || (transport === "udp" && !url.includes("?"))));
          return urls.length ? [{ ...server, urls }] : [];
        });
        config = { ...config, iceTransportPolicy: "relay", iceServers };
      }
      super(config);
      pcs.add(this);
    }
    createDataChannel(...args) {
      const dc = super.createDataChannel(...args);
      if (dc.label === "avatar-preset") {
        dc.addEventListener("message", () => appearance.add(dc));
        dc.addEventListener("close", () => appearance.delete(dc));
      }
      if (dc.label === "axmc-v1") dc.addEventListener("message", ({ data }) => {
        if (data?.byteLength === 58 && new Uint8Array(data)[0] === 0xa2) motion++;
      });
      return dc;
    }
  };
  function capture(size, fps, draw) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    const stream = canvas.captureStream(fps);
    let n = 0;
    draw(context, n++);
    const timer = setInterval(() => {
      if (!stream.active) return clearInterval(timer);
      draw(context, n++);
    }, 1000 / fps);
    return stream;
  }
  navigator.mediaDevices.getDisplayMedia = async () => {
    const stream = capture(480, 10, (ctx, n) => {
      ctx.fillStyle = "#185270";
      ctx.fillRect(0, 0, 480, 480);
      ctx.fillStyle = "#fafafa";
      ctx.fillRect(n * 8 % 440, 200, 40, 60);
    });
    screens.add(stream.getVideoTracks()[0]);
    return stream;
  };
  // Keep synthetic sound continuous. A fake device that beeps intermittently
  // can miss an entire sampling window on a busy software-rendering host.
  let audioContext;
  const context = () => audioContext ??= new AudioContext();
  const meters = new Map();
  const samples = new Float32Array(512);
  function soundCount(track) {
    if (!meters.has(track)) {
      const ctx = context();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = samples.length;
      const silent = ctx.createGain();
      silent.gain.value = 0;
      ctx.createMediaStreamSource(new MediaStream([track])).connect(analyser).connect(silent).connect(ctx.destination);
      meters.set(track, { analyser, sound: 0 });
    }
    return meters.get(track).sound;
  }
  setInterval(() => {
    for (const [track, meter] of meters) {
      if (track.muted || track.readyState !== "live") continue;
      meter.analyser.getFloatTimeDomainData(samples);
      const power = samples.reduce((sum, n) => sum + n * n, 0) / samples.length;
      if (power > 1e-8) meter.sound++;
    }
  }, 200);
  navigator.mediaDevices.getUserMedia = async (options) => {
    if (!options.video) {
      const ctx = context();
      await ctx.resume();
      const oscillator = ctx.createOscillator();
      const sink = ctx.createMediaStreamDestination();
      const volume = ctx.createGain();
      volume.gain.value = 0.12;
      oscillator.frequency.value = 520;
      oscillator.connect(volume).connect(sink);
      oscillator.start();
      return sink.stream;
    }
    const source = document.querySelector(".mp-preview .ax-portrait canvas");
    const still = await createImageBitmap(source);
    const stream = capture(400, 8, (ctx, n) => {
      ctx.fillStyle = "#dedede";
      ctx.fillRect(0, 0, 400, 400);
      // Translation alone is normalised out by face tracking. Alternate
      // between neutral and tilted poses with stationary intervals.
      ctx.save();
      ctx.translate(200, 200);
      ctx.rotate(Math.floor(n / 24) % 2 ? 0.14 : 0);
      ctx.drawImage(still, -200, -200, 400, 400);
      ctx.restore();
    });
    stream.oninactive = () => still.close();
    return stream;
  };
  const checkVideo = () => {
    for (const pc of pcs) for (const { track } of pc.getSenders()) {
      if (track?.kind === "video" && !screens.has(track)) cameraPublished = true;
    }
  };
  setInterval(checkVideo, 250);
  window.portraitStats = (expected, index) => {
    const root = document.querySelector('[data-testid="meeting-stage"]');
    const portraits = [...(root?.querySelectorAll(".ax-portrait canvas") ?? [])]
      .filter(canvas => canvas.clientWidth && canvas.clientHeight && getComputedStyle(canvas).visibility === "visible");
    const self = portraits.find(canvas => canvas.closest('.mt-tile[data-self="true"]'));
    return {
      tiles: root?.querySelectorAll('.mt-tile[data-sharing="false"]').length ?? 0,
      visible: portraits.length,
      distinct: expected.filter(key => portraits.some(c => c.dataset.preset === key)).length,
      self: self?.dataset.preset === expected[index],
      peers: [...pcs].filter(pc => pc.connectionState === "connected").length,
      attempts: pcs.size,
      presets: [...appearance].filter(channel => channel.readyState === "open").length,
      motion,
    };
  };
  window.measureMeeting = async () => {
    checkVideo();
    const audio = [];
    let connected = 0, outgoing = 0, relayed = 0;
    for (const pc of pcs) {
      if (pc.connectionState !== "connected") continue;
      connected++;
      outgoing += pc.getSenders().filter(s => screens.has(s.track)).length;
      const stats = await pc.getStats();
      for (const row of stats.values()) {
        if (transport && row.type === "transport" && row.selectedCandidatePairId) {
          const pair = stats.get(row.selectedCandidatePairId);
          const local = stats.get(pair?.localCandidateId);
          if (pair?.state === "succeeded" && local?.candidateType === "relay" && local.relayProtocol === transport) relayed++;
        }
        if (row.type === "inbound-rtp" && row.kind === "audio") {
          audio.push((row.totalSamplesReceived ?? 0) - (row.concealedSamples ?? 0));
        }
      }
    }
    const video = document.querySelector('.mt-tile[data-sharing="true"] video');
    const frames = video && !video.paused && video.videoWidth ? video.getVideoPlaybackQuality().totalVideoFrames : 0;
    const playing = [...document.querySelectorAll("audio")].filter(a =>
      a.srcObject && !a.paused && !a.muted && a.currentTime > 0 && a.volume > 0);
    const tracks = new Set(playing.map(a => a.srcObject.getAudioTracks()[0]));
    const playback = playing.length === 2 && tracks.size === 2 && !tracks.has(undefined);
    // Sort by local track identity for stable comparisons. IDs never leave the page.
    const sound = playback ? [...tracks].sort((a, b) => a.id.localeCompare(b.id)).map(soundCount) : [];
    return { connected, audio, playback, sound, outgoing, frames, motion, cameraPublished,
      ...(transport && { transport, relayed, resumed }) };
  };
}

async function preview(page, index) {
  const started = Date.now();
  const lobby = page.getByTestId("meeting-lobby");
  if (!index && scenario === "preview") {
    step = "preview controls";
    const chooser = lobby.locator(".ax-chooser select");
    const original = await chooser.inputValue();
    await lobby.getByLabel("下一个形象").click();
    if (await chooser.inputValue() === original) throw new Error();
    await lobby.getByLabel("上一个形象").click();
    if (await chooser.inputValue() !== original) throw new Error();
    const title = lobby.getByLabel("会议主题", { exact: true });
    const initialTitle = await title.inputValue();
    await title.fill("V2 QA");
    await lobby.getByText("恢复默认主题").click();
    if (await title.inputValue() !== initialTitle) throw new Error();
    const canvas = lobby.locator(".ax-portrait canvas");
    await canvas.press("ArrowRight");
    if (await canvas.getAttribute("data-turn") !== "0.2") throw new Error();
    await lobby.getByText("回正", { exact: true }).click();
    if (await canvas.getAttribute("data-turn") !== "0") throw new Error();
  }
  step = "select avatar " + index;
  await lobby.locator(".ax-chooser select").selectOption(presets[index]);
  step = "render avatar " + index;
  await lobby.locator('canvas[data-preset="' + presets[index] + '"]').waitFor();
  step = "display name " + index;
  await lobby.getByTestId("meeting-display-name").fill("QA V2 " + (index + 1));
  step = "microphone " + index;
  await lobby.getByTestId("lobby-mic").click();
  await lobby.locator('[data-testid="lobby-mic"][aria-pressed="true"]').waitFor();
  if (!index) {
    step = "synthetic camera";
    await lobby.getByTestId("lobby-cam").click();
    await lobby.locator('[data-testid="lobby-cam"][aria-pressed="true"]').waitFor();
    step = "local face startup";
    const capture = lobby.locator(".ax-capture");
    const stopped = lobby.getByText(/表情捕捉不可用/);
    await capture.filter({ hasText: /动捕模型|本机动捕中|未检测到面部/ }).or(stopped).first().waitFor();
    if (await stopped.isVisible()) throw new Error();
    console.log("local face assets ready to initialize", Date.now() - started);
    step = "local face inference";
    const live = lobby.getByText("本机动捕中", { exact: true });
    // Only model initialization gets the additional cold-start budget. An
    // explicit fallback is a failed check even if the voice-only call works.
    await live.or(stopped).first().waitFor({ timeout: 85000 });
    if (!await live.isVisible()) throw new Error();
  }
  console.log("preview ready", { index, ms: Date.now() - started });
}

async function measure(pages) {
  return Promise.all(pages.map(p => p.evaluate(() => window.measureMeeting())));
}

async function waitPortraits(pages) {
  const start = Date.now();
  const expected = presets.slice(0, pages.length);
  const n = pages.length;
  step = "simultaneous portraits " + n;
  let sample = 0;
  do {
    // Inspect all tiles in the same snapshot. During the initial handshake
    // several participants can still have the same default preset.
    const stats = await Promise.all(pages.map((p, index) =>
      p.evaluate(args => window.portraitStats(...args), [expected, index])));
    const ready = stats.every(s => s.tiles === n && s.visible === n && s.self && s.distinct === n
      && s.peers === n - 1 && s.presets === n - 1);
    if (ready || sample++ % 5 === 0) {
      console.log("portrait counters", JSON.stringify({ ms: Date.now() - start, stats }));
    }
    if (ready) return;
    await sleep(1000);
  } while (Date.now() - start < 35000);
  throw new Error("portrait");
}

async function waitMedia(pages, shared) {
  const start = Date.now();
  do {
    const stats = await measure(pages);
    if (stats.some(s => s.cameraPublished)) throw new Error("camera");
    if (stats.every((s, i) => s.connected === 2 && s.playback && s.sound.every(n => n > 0) && s.audio.length === 2 && s.audio.every(v => v > 0)
        && s.outgoing === (shared && !i ? 2 : 0) && (!i || (s.motion > 0 && (s.frames > 0) === shared)))) {
      console.log("ready", { shared, ms: Date.now() - start });
      return stats;
    }
    await sleep(1000);
  } while (Date.now() - start < 40000);
  console.log("media counters", await measure(pages));
  throw new Error("media");
}

async function verify(browsers) {
  if (!["preview", "password", "appearance", "presentation", "mobile", "avatar-relay"].includes(scenario)) throw new Error();
  console.log("V2 scenario", scenario);
  const password = scenario === "password" ? randomBytes(9).toString("hex") : undefined;
  step = "QA credentials";
  const credentials = readQaCredentials();
  const pages = [];
  for (let i = 0; i < presets.length; i++) {
    // Separate graphics processes, as on three devices. A queued WebGL
    // readback on one participant must not stall both remote browsers.
    const browser = await chromium.launch({ args: [
      "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
    ] });
    browsers.push(browser);
    const page = await browser.newPage({
      locale: "zh-CN", serviceWorkers: "block",
      viewport: scenario === "mobile" && i
        ? (i === 1 ? { width: 360, height: 740 } : { width: 320, height: 568 })
        : { width: 1100, height: 780 },
      permissions: ["camera", "microphone"],
      // Freeze idle blinking and head turns before taking the synthetic camera
      // reference. The input still moves, and we require real inference on it.
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(35000);
    if (i === 0) {
      let attempts = 0;
      page.on("worker", worker => {
        if (faceWorker(worker)) console.log("local face worker attempt", ++attempts);
      });
      const asset = request => request.url().startsWith(ORIGIN + "/meeting-background/");
      page.on("requestfailed", request => {
        if (asset(request)) console.log("face asset request failed");
      });
      page.on("response", response => {
        if (asset(response.request()) && response.status() >= 400) console.log("face asset status", response.status());
      });
    }
    await page.route("**/*", route => new URL(route.request().url()).origin === ORIGIN
      ? route.continue() : route.abort());
    await page.addInitScript(instrument, scenario === "avatar-relay" ? (i === 1 ? "tcp" : "udp") : null);
    pages.push(page);
  }
  const [host, first, second] = pages;
  step = "QA login";
  await host.goto(ORIGIN + "/login?next=%2Fworkspace%2Fmeetings", { waitUntil: "domcontentloaded" });
  await host.getByTestId("login-email").fill(credentials.email);
  await host.getByTestId("login-password").fill(credentials.password);
  const login = host.waitForResponse(r => r.url() === ORIGIN + "/api/auth/login" && r.request().method() === "POST").catch(() => undefined);
  await host.getByTestId("login-submit").click();
  const response = await login;
  if (!response) throw new Error();
  console.log("login status", response.status());
  if (!response.ok()) throw new Error();
  await host.waitForFunction(() => !!localStorage.getItem("wsx.sessionToken"));
  await host.waitForURL(url => url.pathname !== "/login", { waitUntil: "domcontentloaded" });
  if (new URL(host.url()).pathname !== "/workspace/meetings") await host.goto(home);
  step = "meeting center";
  await host.getByTestId("open-quick").waitFor();
  step = "open V2";
  await host.getByTestId("open-quick-v2").click();
  await preview(host, 0);
  const capture = host.workers().find(faceWorker);
  if (!capture) throw new Error();
  if (password) {
    step = "protect meeting";
    await host.getByTestId("meeting-password-toggle").click();
    await host.getByTestId("meeting-password").fill(password);
  }
  let meetingId;
  try {
    step = "create V2";
    // Arm after WebGL, model loading and camera permission have completed.
    const started = host.waitForResponse(r => r.url() === ORIGIN + "/api/messaging/meetings/instant" &&
      r.request().method() === "POST").catch(() => undefined);
    await host.getByTestId("join-meeting").click();
    const created = await started;
    console.log("create status", created?.status() ?? 0);
    if (!created?.ok()) throw new Error();
    const room = await created.json();
    if (!room.standalone || !/^[a-f0-9-]{36}$/.test(room.huddleId)) throw new Error();
    meetingId = room.huddleId;
    if (room.avatarV2 !== true) throw new Error();
    step = "host stage";
    await stage(host).waitFor();
    await waitPortraits([host]);
    step = "camera handoff";
    if (!host.workers().includes(capture)) throw new Error();
    console.log("preview worker retained");
    step = "invite";
    await host.getByTestId("meeting-invite").click();
    const link = new URL(await host.getByLabel("会议链接").inputValue());
    if (link.origin !== ORIGIN || link.pathname !== "/m/" + Buffer.from(meetingId.replaceAll("-", ""), "hex").toString("base64url")) throw new Error();
    const code = await host.locator(".mt-code b").innerText();
    await host.getByRole("button", { name: "关闭", exact: true }).last().click();
    step = "guest join by link and code";
    await first.goto(link.href, { waitUntil: "domcontentloaded" });
    for (const [index, guest] of [[1, first], [2, second]]) {
      if (guest === second) {
        step = "guest code";
        await second.goto(home, { waitUntil: "domcontentloaded" });
        await second.getByTestId("guest-code").fill(code);
        await second.getByTestId("guest-preview").click();
      }
      await preview(guest, index);
      if (password) {
        step = "password gate " + index;
        const secret = guest.getByTestId("meeting-password");
        await secret.waitFor();
        if (!await guest.getByTestId("join-meeting").isDisabled() || await secret.getAttribute("type") !== "password") throw new Error();
        await secret.fill(password);
      } else {
        await guest.getByText("本场免密码", { exact: false }).waitFor();
      }
      step = "join guest " + index;
      await guest.getByTestId("join-meeting").click();
      await stage(guest).waitFor();
      await waitPortraits(pages.slice(0, index + 1));
    }
    step = "audio and motion";
    await waitMedia(pages, false);
    if (scenario === "appearance") {
      step = "load avatar options";
      await host.getByTestId("meeting-avatar").click();
      const modal = host.getByRole("dialog", { name: "更换数字人形象" });
      const select = modal.locator("select");
      // The picker is lazy-loaded. evaluateAll snapshots immediately, even
      // when the dialog has not mounted. Require a fourth choice first.
      await select.waitFor();
      await select.locator("option").nth(presets.length).waitFor({ state: "attached" });
      const alternate = await select.locator("option").evaluateAll((items, used) =>
        items.map(item => item.value).find(id => !used.includes(id)), presets);
      if (!alternate) throw new Error();
      step = "cancel avatar change";
      await select.selectOption(alternate);
      await modal.getByText("取消", { exact: true }).click();
      await modal.waitFor({ state: "detached" });
      await waitPortraits(pages);
      step = "confirm and receive new avatar";
      await host.getByTestId("meeting-avatar").click();
      await select.selectOption(alternate);
      await modal.getByText("应用形象").click();
      await modal.waitFor({ state: "detached" });
      presets[0] = alternate;
      await waitPortraits(pages);
    }
    if (scenario === "mobile") {
      step = "mobile controls";
      for (const guest of [first, second]) {
        const fits = await guest.getByTestId("meeting-end").evaluate(button => {
          const rect = button.getBoundingClientRect();
          return rect.left >= 0 && rect.top >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth;
        });
        if (!fits) throw new Error();
        await guest.getByTestId("meeting-end").click();
        await guest.getByText("留在会议", { exact: true }).click();
      }
    }
    step = "share screen";
    await host.getByTestId("meeting-share").click();
    const before = await waitMedia(pages, true);
    const at = Date.now();
    await sleep(10000);
    const after = await measure(pages);
    const elapsed = (Date.now() - at) / 1000;
    console.log("steady counters", { before, after, elapsed });
    if (scenario === "avatar-relay") {
      step = "verify selected TURN paths and fresh handshake after interruption";
      for (const sample of [before, after]) {
        if (!sample[1].resumed || sample.some(s => s.relayed !== 2)) throw new Error();
      }
    }
    for (const [i, end] of after.entries()) {
      const start = before[i];
      if (end.cameraPublished || !end.playback || end.connected !== 2 || end.audio.length !== 2 ||
          end.audio.some((n, j) => n <= start.audio[j]) || end.sound.some((n, j) => n <= start.sound[j]) ||
          (i && (end.motion <= start.motion || end.frames <= start.frames))) throw new Error();
    }
    if (scenario === "presentation") {
      step = "switch presenter and zoom";
      const tools = first.getByTestId("meeting-sharing");
      await tools.getByText("查看形象").click();
      await tools.getByText("查看共享").click();
      await tools.getByLabel("放大共享画面").click();
      await tools.getByText("125%").waitFor();
      await first.keyboard.press("Alt+0");
      await tools.getByText("100%").waitFor();
      await host.getByTestId("meeting-end").click();
      await host.getByText(/你正在共享屏幕/).waitFor();
      await host.getByText("留在会议", { exact: true }).click();
      await waitMedia(pages, true);
    }
    step = "stop sharing";
    await host.getByTestId("meeting-share").click();
    await Promise.all(pages.map(p => p.locator('.mt-tile[data-sharing="true"]').waitFor({ state: "detached" })));
    await waitMedia(pages, false);
    step = "camera continuity";
    if (!host.workers().includes(capture)) throw new Error();
    step = "end meeting";
    await host.getByTestId("meeting-end").click();
    if (await host.getByTestId("meeting-leave").count()) throw new Error();
    await host.getByTestId("end-for-all").click();
    await Promise.all(pages.map(p => stage(p).waitFor({ state: "detached" })));
    meetingId = undefined;
    step = "confirm release";
    release();
    console.log("PASS: devapp V2, 3 participants, 6 incoming audio paths, 2 avatar motion and screen receivers");
  } catch (error) {
    // Capture before teardown removes the participants. A stalled renderer
    // must not keep the API cleanup from running.
    const stats = await Promise.race([
      measure(pages.filter(p => p.url() !== "about:blank")).catch(() => null),
      sleep(3000, null, { ref: false }),
    ]);
    if (stats) console.log("media counters", stats);
    throw error;
  } finally {
    // Clean up only this invocation's new, server-identified room after a failed step.
    if (meetingId) {
      const ok = await host.evaluate(async id => {
        const response = await fetch("/api/messaging/meetings/" + id + "/end", {
          method: "POST", headers: { "Content-Type": "application/json",
            Authorization: "Bearer " + localStorage.getItem("wsx.sessionToken") }, body: "{}",
        });
        return response.ok;
      }, meetingId).catch(() => false);
      console.log("fallback end confirmed", ok);
    }
  }
}

const browsers = [];
try {
  release();
  step = "browser";
  await verify(browsers);
} catch (error) {
  console.error("V2 devapp failed at", step);
  if (error?.name === "TimeoutError") console.error("step timed out");
  // Static booleans only. Never emit text, URLs or page contents.
  for (const context of browsers.flatMap(browser => browser.contexts())) for (const page of context.pages()) {
    const flags = await page.evaluate(() => ({
      offline: !navigator.onLine, hidden: document.hidden,
      lobby: !!document.querySelector('[data-testid="meeting-lobby"]'),
      portrait: !!document.querySelector("canvas[data-preset]"),
      fallback: !!document.querySelector(".ax-portrait .mp-initial"),
      noFace: !!document.querySelector(".ax-capture")?.textContent?.includes("未检测到面部"),
      trackingStopped: document.body.innerText.includes("表情捕捉不可用"),
      warning: !!document.querySelector(".mp-warning, [role=alert]"),
    })).catch(() => null);
    if (flags) console.log("page flags", flags);
  }
  process.exitCode = 1;
} finally {
  await Promise.all(browsers.map(browser => browser.close()));
}
