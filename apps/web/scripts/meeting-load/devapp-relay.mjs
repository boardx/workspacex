// DevApp-only standard meeting, one QA host and one anonymous guest.
// Only synthetic device inputs. Do not mock signaling, the ICE endpoint or TURN credentials.
import { randomBytes } from "node:crypto";
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { ORIGIN, readQaCredentials } from "../../e2e/support/devapp-aidt-auth-readonly.mjs";

const home = ORIGIN + "/workspace/meetings";
const browsers = [];
const counters = [];
const check = ok => { if (!ok) throw new Error(); };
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

// Keep only the application's own TURN candidates and track the negotiation
// in each browser. Never export SDP, addresses, credentials or identifiers.
function instrument() {
  const pcs = new Set();
  const known = new WeakMap();
  const diagnostics = { attempts: 0, withTurn: 0, localRelay: 0, remoteRelay: 0, candidateErrors: 0, negotiated: 0 };
  let next = 0;
  const keyOf = value => {
    if (!value) return 0;
    if (!known.has(value)) known.set(value, ++next);
    return known.get(value);
  };
  function relay(config = {}) {
    const iceServers = (config.iceServers ?? []).flatMap(server => {
      const urls = [server.urls].flat().filter(url => /^turns?:/i.test(url));
      return urls.length ? [{ ...server, urls }] : [];
    });
    if (iceServers.length) diagnostics.withTurn++;
    return { ...config, iceTransportPolicy: "relay", iceServers };
  }
  window.RTCPeerConnection = class extends RTCPeerConnection {
    constructor(config) {
      super(relay(config));
      pcs.add(this);
      diagnostics.attempts++;
      this.addEventListener("icecandidateerror", () => diagnostics.candidateErrors++);
      this.addEventListener("icecandidate", e => { if (e.candidate?.type === "relay") diagnostics.localRelay++; });
      this.addEventListener("signalingstatechange", () => {
        if (this.signalingState === "stable" && this.remoteDescription && this.localDescription) diagnostics.negotiated++;
      });
    }
    async addIceCandidate(candidate) {
      await super.addIceCandidate(candidate);
      if (candidate?.candidate?.includes(" typ relay ")) diagnostics.remoteRelay++;
    }
    setConfiguration(config) { super.setConfiguration(relay(config)); }
  };
  function videoStream(screen) {
    const canvas = document.createElement("canvas");
    canvas.width = screen ? 640 : 320;
    canvas.height = screen ? 360 : 240;
    const ctx = canvas.getContext("2d");
    let n = 0;
    function draw() {
      ctx.fillStyle = screen ? "#116482" : "#8b546e";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#eee";
      ctx.fillRect((n++ * 10) % (canvas.width - 60), 60, 60, 100);
    }
    draw();
    const stream = canvas.captureStream(12);
    const timer = setInterval(() => stream.active ? draw() : clearInterval(timer), 85);
    return stream;
  }
  const contexts = [];
  const shares = new WeakSet();
  navigator.mediaDevices.getDisplayMedia = async () => {
    const stream = videoStream(true);
    shares.add(stream.getVideoTracks()[0]);
    return stream;
  };
  navigator.mediaDevices.getUserMedia = async opts => {
    const stream = opts.video ? videoStream(false) : new MediaStream();
    if (opts.audio) {
      const ctx = new AudioContext();
      contexts.push(ctx);
      await ctx.resume();
      const osc = ctx.createOscillator(), volume = ctx.createGain(), sink = ctx.createMediaStreamDestination();
      osc.frequency.value = 520;
      volume.gain.value = 0.12;
      osc.connect(volume).connect(sink);
      osc.start();
      stream.addTrack(sink.stream.getAudioTracks()[0]);
    }
    return stream;
  };
  // Chromium can report zero RTP audio energy when the browser is muted.
  const meters = new Map(), samples = new Float32Array(512);
  function audibleCount(track) {
    if (!track || !contexts.length) return 0;
    if (!meters.has(track)) {
      const ctx = contexts[0], meter = ctx.createAnalyser(), silent = ctx.createGain();
      silent.gain.value = 0;
      meter.fftSize = samples.length;
      ctx.createMediaStreamSource(new MediaStream([track])).connect(meter).connect(silent).connect(ctx.destination);
      meters.set(track, { meter, ticks: 0 });
    }
    return meters.get(track).ticks;
  }
  setInterval(() => {
    for (const [track, m] of meters) {
      if (track.muted || track.readyState !== "live") continue;
      m.meter.getFloatTimeDomainData(samples);
      if (samples.reduce((s, n) => s + n * n, 0) / samples.length > 1e-8) m.ticks++;
    }
  }, 200);
  window.__turnSample = async () => {
    const all = [...pcs].filter(pc => pc.connectionState === "connected");
    const out = { ...diagnostics, connected: all.length };
    if (all.length !== 1) return out;
    const pc = all[0], stats = await pc.getStats(), rows = [...stats.values()];
    const transport = rows.find(r => r.type === "transport" && r.selectedCandidatePairId);
    const pair = stats.get(transport?.selectedCandidatePairId) ??
      rows.find(r => r.type === "candidate-pair" && r.nominated && r.state === "succeeded");
    const local = stats.get(pair?.localCandidateId);
    out.connection = keyOf(pc);
    out.negotiated = Number(pc.signalingState === "stable" && !!pc.localDescription && !!pc.remoteDescription);
    // Require this on both browsers. A remote candidate may initially be
    // peer-reflexive while a valid TURN allocation is already carrying RTP.
    out.relay = pc.getConfiguration().iceTransportPolicy === "relay" && pair?.state === "succeeded" &&
      local?.candidateType === "relay";
    out.sent = { audio: 0, camera: 0, screen: 0 };
    for (const sender of pc.getSenders()) {
      if (!sender.track) continue;
      const kind = sender.track.kind === "audio" ? "audio" : shares.has(sender.track) ? "screen" : "camera";
      for (const row of (await sender.getStats()).values()) {
        if (row.type === "outbound-rtp") out.sent[kind] += row.bytesSent ?? 0;
      }
    }
    out.protocol = ["tcp", "udp", "tls"].includes(local?.relayProtocol) ? local.relayProtocol : "unknown";
    function received(track) {
      if (!track) return;
      const mid = pc.getTransceivers().find(t => t.receiver.track === track)?.mid;
      return rows.filter(r => r.type === "inbound-rtp" && r.kind === track.kind &&
        (r.trackIdentifier ? r.trackIdentifier === track.id : mid && r.mid === mid) &&
        !/\/(rtx|red|ulpfec|flexfec)/i.test(stats.get(r.codecId)?.mimeType ?? ""))
        .sort((a, b) => b.lastPacketReceivedTimestamp - a.lastPacketReceivedTimestamp)[0];
    }
    const audio = [...document.querySelectorAll("audio")].find(el => el.srcObject && !el.paused && !el.muted && el.volume > 0 && el.currentTime > 0);
    const track = audio?.srcObject?.getAudioTracks()[0];
    const a = received(track);
    out.audio = {
      id: keyOf(track),
      live: !!a && !track.muted && track.readyState === "live",
      samples: (a?.totalSamplesReceived ?? 0) - (a?.concealedSamples ?? 0),
      audibleTicks: audibleCount(track),
    };
    for (const share of [false, true]) {
      const el = document.querySelector('.mt-tile[data-self="false"][data-sharing="' + share + '"] video');
      const t = el?.srcObject?.getVideoTracks()[0];
      const row = received(t);
      out[share ? "screen" : "camera"] = {
        id: keyOf(t),
        visible: !!row && !t.muted && t.readyState === "live" && el.clientWidth > 0 && el.clientHeight > 0 && el.videoWidth > 0 && !el.paused,
        decoded: row?.framesDecoded ?? 0,
        rendered: el ? Math.max(0, el.getVideoPlaybackQuality().totalVideoFrames - el.getVideoPlaybackQuality().droppedVideoFrames) : 0,
      };
    }
    return out;
  };
}
async function pageFor(guest) {
  const browser = await chromium.launch({
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
  });
  browsers.push(browser);
  const page = await browser.newPage({
    locale: "zh-CN", serviceWorkers: "block", permissions: ["camera", "microphone"],
    viewport: guest ? { width: 390, height: 844 } : { width: 1260, height: 820 },
  });
  page.setDefaultTimeout(25000);
  await page.context().route("**/*", route => {
    const url = new URL(route.request().url());
    return url.origin === ORIGIN && !url.username && !url.password ? route.continue() : route.abort();
  });
  await page.context().routeWebSocket(/^wss?:\/\/(?!devapp\.boardx\.us\/)/, ws => ws.close());
  await page.addInitScript(instrument);
  const count = { iceRequests: 0, iceOk: 0, lastStatus: 0 };
  counters.push(count);
  page.on("response", r => {
    if (r.request().method() === "POST" && /^\/api\/messaging\/meetings\/[0-9a-f-]{36}\/ice$/.test(new URL(r.url()).pathname)) {
      count.iceRequests++;
      count.lastStatus = r.status();
      if (r.ok()) count.iceOk++;
    }
  });
  return page;
}
async function login(host) {
  const credentials = readQaCredentials();
  await host.goto(ORIGIN + "/login?next=%2Fworkspace%2Fmeetings", { waitUntil: "domcontentloaded" });
  check(new URL(host.url()).origin === ORIGIN);
  await host.getByTestId("login-email").fill(credentials.email);
  await host.getByTestId("login-password").fill(credentials.password);
  const [response] = await Promise.all([
    host.waitForResponse(r => r.url() === ORIGIN + "/api/auth/login" && r.request().method() === "POST"),
    host.getByTestId("login-submit").click(),
  ]);
  check(response.ok());
  await host.waitForFunction(() => !!localStorage.getItem("wsx.sessionToken"));
  await host.waitForURL(url => url.origin === ORIGIN && url.pathname !== "/login", { waitUntil: "domcontentloaded" });
  if (new URL(host.url()).pathname !== "/workspace/meetings") await host.goto(home, { waitUntil: "domcontentloaded" });
  await host.getByTestId("open-quick").waitFor();
}
async function lobby(page, host, secret) {
  await page.getByTestId("meeting-lobby").waitFor();
  await page.getByTestId("meeting-display-name").fill(host ? "Relay QA A" : "Relay QA B");
  if (host) {
    check(await page.getByTestId("lobby-record").getAttribute("aria-checked") === "false");
    await page.getByTestId("meeting-password-toggle").click();
  }
  await page.getByTestId("meeting-password").fill(secret);
  for (const kind of ["cam", "mic"]) {
    await page.getByTestId("lobby-" + kind).click();
    await page.locator('[data-testid="lobby-' + kind + '"][aria-pressed="true"]').waitFor();
  }
  await page.getByTestId("lobby-camera-size").waitFor();
}
const sample = pages => Promise.all(pages.map(p => p.evaluate(() => window.__turnSample())));
const videoOk = v => !!v?.visible && v.decoded >= 2 && v.rendered >= 2;
const active = (value, screen) => value.relay && value.negotiated && value.audio.live && value.audio.samples > 0 && value.audio.audibleTicks > 0 &&
  videoOk(value.camera) && (!screen || (videoOk(value.screen) && value.screen.id !== value.camera.id));
async function waitReady(pages, sharing) {
  let values;
  const limit = Date.now() + 50000;
  do {
    values = await sample(pages);
    if (values.every((v, i) => active(v, sharing && i === 1))) return values;
    await sleep(1000);
  } while (Date.now() < limit);
  console.log("timeout counters", JSON.stringify(values));
  throw new Error("media");
}
async function run() {
  check(process.env.TARGET_ENVIRONMENT === "devapp" && process.env.MEETING_V2_SCENARIO === "relay");
  release();
  step = "browsers";
  const host = await pageFor(false), guest = await pageFor(true);
  step = "QA login";
  await login(host);
  step = "host preview";
  const secret = randomBytes(12).toString("hex");
  await host.getByTestId("open-quick").click();
  await lobby(host, true, secret);
  let id;
  try {
    step = "new protected meeting";
    const [response] = await Promise.all([
      host.waitForResponse(r => r.url() === ORIGIN + "/api/messaging/meetings/instant" && r.request().method() === "POST"),
      host.getByTestId("join-meeting").click(),
    ]);
    check(response.ok());
    const room = await response.json();
    check(room.standalone && /^[a-f0-9-]{36}$/.test(room.huddleId));
    id = room.huddleId;
    check(!room.avatarV2);
    step = "invite";
    await host.getByTestId("meeting-stage").waitFor();
    await host.getByTestId("meeting-invite").click();
    const href = await host.getByLabel("会议链接").inputValue();
    check(href === ORIGIN + "/m/" + Buffer.from(id.replaceAll("-", ""), "hex").toString("base64url"));
    await host.getByRole("button", { name: "关闭", exact: true }).last().click();
    step = "anonymous guest";
    await guest.goto(href, { waitUntil: "domcontentloaded" });
    await lobby(guest, false, secret);
    await guest.getByTestId("join-meeting").click();
    await guest.getByTestId("meeting-stage").waitFor();
    const pages = [host, guest];
    step = "both TURN paths, sound and cameras";
    await waitReady(pages, false);
    check(counters.every(c => c.iceOk > 0));
    step = "screenshare";
    await host.getByTestId("meeting-share").click();
    const start = await waitReady(pages, true);
    step = "continuous playback";
    await sleep(7000);
    const end = await sample(pages);
    console.log("relay counters", JSON.stringify({ start, end }));
    for (const [i, b] of end.entries()) {
      const a = start[i];
      check(active(b, i === 1) && b.connection === a.connection && a.audio.id === b.audio.id);
      check(b.audio.samples > a.audio.samples && b.audio.audibleTicks > a.audio.audibleTicks);
      for (const kind of i ? ["audio", "camera"] : ["audio", "camera", "screen"]) {
        check(b.sent[kind] > a.sent[kind]);
      }
      for (const kind of i ? ["camera", "screen"] : ["camera"]) {
        check(a[kind].id === b[kind].id && b[kind].decoded > a[kind].decoded && b[kind].rendered > a[kind].rendered);
      }
    }
    step = "stop sharing";
    await host.getByTestId("meeting-share").click();
    await guest.locator('.mt-tile[data-sharing="true"]').waitFor({ state: "detached" });
    await waitReady(pages, false);
    step = "end only this new meeting";
    await host.getByTestId("meeting-end").click();
    await host.getByTestId("end-for-all").click();
    await Promise.all(pages.map(p => p.getByTestId("meeting-stage").waitFor({ state: "detached" })));
    id = undefined;
  } finally {
    if (id) {
      const ok = await host.evaluate(async id => {
        if (location.origin !== "https://devapp.boardx.us") return false;
        const response = await fetch("/api/messaging/meetings/" + id + "/end", {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + localStorage.getItem("wsx.sessionToken") },
          body: "{}", redirect: "error", signal: AbortSignal.timeout(10000),
        });
        return response.ok;
      }, id).catch(() => false);
      console.log("fallback end confirmed", ok);
    }
  }
  step = "confirm release";
  release();
}

try {
  await run();
  console.log("PASS: forced TURN, bidirectional sound and cameras, remote presentation");
} catch {
  console.error("DevApp relay failed at", step);
  process.exitCode = 1;
} finally {
  console.log("ICE request counters", JSON.stringify(counters));
  await Promise.allSettled(browsers.map(b => b.close()));
}
