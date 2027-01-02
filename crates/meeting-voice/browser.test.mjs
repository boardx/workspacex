import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import { listen } from "./server.mjs";
const {chromium} = createRequire(new URL("../../apps/web/package.json", import.meta.url))("@playwright/test");

async function setup(t, size, options) {
  const room = await listen(size, options);
  t.after(() => room.close());
  // A single-machine run can share a browser context to reduce renderer
  // overhead. Keep separate pages, media graphs and all signal thresholds.
  const shared = process.env.VOICE_SHARED_CONTEXT === "1";
  const browser = await chromium.launch({args: [
    ...(shared ? ["--renderer-process-limit=2"] : []), "--autoplay-policy=no-user-gesture-required",
    "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]});
  t.after(() => browser.close());
  const pages = shared ? await browser.newContext() : browser;
  const errors = [];
  const seats = [];
  async function page() {
    const p = await pages.newPage();
    p.on("pageerror", err => errors.push(String(err)));
    await p.addInitScript(() => {
      const original = window.RTCPeerConnection;
      window.connections = [];
      window.RTCPeerConnection = class extends original {
        constructor(...args) {
          super(...args);
          window.connections.push(this);
        }
      };
    });
    await p.goto(room.url);
    return p;
  }
  async function add(volunteer = false, isolatePair = false) {
    const p = await page();
    const index = seats.length;
    await p.evaluate(async ({volunteer, index, isolatePair}) => {
      if (isolatePair) {
        // Drop discovery in both directions only for seats 1 and 2. There
        // is no fake connection state, mocked player or server media path.
        const send = WebSocket.prototype.send;
        window.isolated = true;
        WebSocket.prototype.send = function(value) {
          const msg = JSON.parse(value);
          if (!window.isolated || msg.type !== "signal" || msg.to > 2) return send.call(this,value);
          if (msg.ice) return;
          if (msg.sdp) msg.sdp.sdp = msg.sdp.sdp.replace(/^a=candidate:.*\r?\n/gm,"");
          return send.call(this,JSON.stringify(msg));
        };
      }
      const {join, prepareDesk} = await import("./voice.mjs");
      const context = new AudioContext({sampleRate: 48000});
      await context.resume();
      // Use Chromium's synthetic mic for the same capture permission state
      // as the join button. The oscillator gives each seat a distinct signal.
      const capture = await navigator.mediaDevices.getUserMedia({audio:true});
      window.capture = capture;
      // Separated nonuniform FFT bins reduce intermodulation at another
      // participant's probe frequency. Keep the detection thresholds fixed.
      const frequency = i => (37 + [0,1,6,10,23,26,34,41,53,55][i] * 6) * 48000 / 4096;
      const oscillator = context.createOscillator();
      oscillator.frequency.value = frequency(index);
      const gain = context.createGain();
      gain.gain.value = 0.07;
      const stream = context.createMediaStreamDestination();
      oscillator.connect(gain).connect(stream);
      oscillator.start();
      const monitor = context.createAnalyser();
      monitor.fftSize = 4096;
      monitor.smoothingTimeConstant = 0;
      const silent = context.createGain();
      silent.gain.value = 0.00001;
      window.audio = context;
      monitor.connect(silent).connect(context.destination);
      window.tone = i => {
        const spectrum = new Float32Array(monitor.frequencyBinCount);
        monitor.getFloatFrequencyData(spectrum);
        const center = Math.round(frequency(i) * monitor.fftSize / context.sampleRate);
        return Math.max(...spectrum.slice(center - 2, center + 3));
      };
      window.call = join({context, microphone: stream.stream.getAudioTracks()[0], monitor,
        module: volunteer ? await prepareDesk(context) : null, consent: true, token: location.hash.slice(1),
        notify: state => {window.info = state;}, ended: reason => {window.info = {reason: reason ?? "left"};}});
    }, {volunteer, index, isolatePair});
    seats.push(p);
    await p.waitForFunction(() => window.info?.id, null, {timeout: 5000});
    return p;
  }
  async function check(active, talkers = active, timeout = 25000) {
    await Promise.all(active.map(async i => {
      const p = seats[i];
      try {
        await p.waitForFunction(({i, talkers, all}) => window.info?.connected === window.info?.count &&
          window.info?.count > 0 && all.every(k =>
            k !== i && talkers.includes(k) ? window.tone(k) > -58 : window.tone(k) < -64),
        {i, talkers, all: seats.map((_,index) => index)}, {timeout, polling: 150});
      } catch (err) {
        console.log("Seat", i, JSON.stringify(await Promise.race([p.evaluate(async ids => [window.info, ids.map(window.tone), window.audio.state,
        await Promise.all(window.connections.filter(pc => pc.connectionState !== "closed").slice(0,2).map(async pc =>
          [...(await pc.getStats()).values()].filter(s => ["inbound-rtp", "media-source", "outbound-rtp"].includes(s.type)).map(s =>
          [s.type, s.packetsReceived ?? s.packetsSent, s.totalAudioEnergy, s.audioLevel])))], active).catch(() => "page closed"),
          new Promise(resolve => setTimeout(() => resolve("diagnostics timed out"), 2000).unref()),
        ])), errors);
        throw err;
      }
    }));
    assert.deepEqual(errors, []);
  }
  return {seats, page, add, check};
}

async function measureAudio(check, ids) {
  const seconds = Number(process.env.MEETING_SECONDS ?? 60);
  assert.ok([20,60,120].includes(seconds));
  const start = performance.now();
  for (let elapsed = 5; elapsed <= seconds; elapsed += 5) {
    await new Promise(resolve => setTimeout(resolve, start + elapsed * 1000 - performance.now()));
    // Allow a short FFT settling window, not another full connection timeout.
    await check(ids, ids, 2000);
    console.log("audio", {elapsed, seats: ids.length, received: ids.length * (ids.length-1), selfReturns: 0});
  }
}

test("direct connections carry distinct audio to all other seats", async t => {
  const {add, check, seats} = await setup(t, 10);
  const ids = Array.from({length: 10}, (_, i) => i);
  for (let i = 0; i < ids.length; i++) {
    const seat = await add();
    if (i && process.env.VOICE_SHARED_CONTEXT === "1") {
      // Serial admission isolates steady-state capacity from the burst of
      // creating 90 endpoints together on the same test machine.
      await seat.waitForFunction(n => window.info?.connected === n, i, {timeout: 25000});
    }
  }
  await check(ids);
  for (const p of seats) assert.equal(await p.evaluate(() => window.info.connected), 9);
  // Cross at least two sender adaptation intervals and verify the result again.
  if (process.env.VOICE_SOAK === "1") await measureAudio(check, ids);
  else {
    await new Promise(resolve => setTimeout(resolve, 4500));
    await check(ids);
  }
  await seats[0].evaluate(() => window.call.mute(true));
  await check(ids, ids.slice(1));
});

test("two group buses carry audio without self-return and recover after desk departure", async t => {
  const {add, check, seats} = await setup(t, 2);
  await add(true);
  await add(true);
  await add(false);
  await add(true);
  await check([0, 1, 2, 3]);
  const roles = await Promise.all(seats.map(p => p.evaluate(() => window.info.mode)));
  assert.equal(roles.filter(r => r === "desk").length, 2);
  const leaving = roles.indexOf("desk");
  const prior = await seats[leaving].evaluate(() => window.info.revision);
  await seats[leaving].evaluate(() => window.call.leave());
  const rest = [0, 1, 2, 3].filter(i => i !== leaving);
  await seats[rest[0]].waitForFunction(old => window.info?.revision > old, prior);
  await check(rest);
  await seats[2].evaluate(() => window.call.mute(true));
  await check(rest, rest.filter(i => i !== 2));
  await seats[2].evaluate(() => window.call.mute(false));
  await check(rest);
});

test("the visible join, microphone mute and leave controls work with synthetic devices", async t => {
  const {page} = await setup(t, 10);
  const a = await page(), b = await page();
  for (const p of [a,b]) await p.getByText("静音加入").click();
  await a.locator("output").filter({hasText:"已连接 1/1"}).waitFor({timeout: 12000});
  await a.getByText("解除静音").click();
  await a.getByText("静音", {exact:true}).click();
  await a.getByText("离开", {exact:true}).click();
  await b.locator("output").filter({hasText:"已连接 0/0"}).waitFor({timeout: 5000});
});

test("a seat that refused grouping is never silently included in a group", async t => {
  const {add, page, check} = await setup(t, 2);
  await add(true);
  await add(true);
  const p = await page();
  await p.getByText("静音加入").click();
  await p.locator("output").filter({hasText:"分组需要所有参会者同意"}).waitFor({timeout: 8000});
  await check([0, 1]);
});

test("unavailable direct edge uses only a consenting third desk with working audio", async t => {
  const {add, seats, check} = await setup(t, 10);
  await add();
  await add();
  await check([0,1]);
  // Simulate loss on the first direct connection. ICE restart timing remains
  // real. All new links use the normal peer connection implementation.
  await seats[0].evaluate(() => {
    const failed = window.connections[0];
    Object.defineProperty(failed, "connectionState", {get: () => "failed"});
    failed.dispatchEvent(new Event("connectionstatechange"));
  });
  await seats[0].waitForFunction(() => window.info?.reason?.includes("本机无法连接"), null, {timeout: 18000});
  await add(true);
  await seats[2].waitForFunction(() => window.info?.mode === "desk", null, {timeout: 18000});
  await check([0,1,2]);
  for (const p of seats.slice(0,2)) assert.equal(await p.evaluate(() => window.info.mode), "leaf");
});

test("ten seats using two Rust mixers hear the nine other sources across both groups", async t => {
  const {add, check, seats} = await setup(t, 10, {preferSmallGroups: true});
  const ids = Array.from({length: 10}, (_, i) => i);
  for (const i of ids) await add(i < 2);
  await check(ids);
  const count = await Promise.all(seats.map(p => p.evaluate(() => window.info.connected)));
  assert.deepEqual(count, [5,5,1,1,1,1,1,1,1,1]);
  if (process.env.VOICE_SOAK === "1") {
    await measureAudio(check, ids);
    for (const speaker of ids) {
      await Promise.all(seats.map((p,i) => p.evaluate(muted => window.call.mute(muted), i !== speaker)));
      await check(ids, [speaker]);
      console.log("single speaker", speaker, "received at all 9 other seats");
    }
    await Promise.all(seats.map(p => p.evaluate(() => window.call.mute(false))));
    await check(ids);
  }
  // Muting a mixing participant must not mute any forwarded streams.
  await seats[0].evaluate(() => window.call.mute(true));
  await check(ids, ids.slice(1));
});

test("a delayed mixer handoff preserves the healthy path until the new receivers are primed", async t => {
  const {add, check, seats} = await setup(t, 10);
  for (let i=0;i<3;i++) await add(true);
  await check([0,1,2]);
  await seats[2].evaluate(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function(value) {
      if (JSON.parse(value).type !== "primed") return send.call(this,value);
      window.releasePlan = () => send.call(this,value);
    };
  });
  await seats[0].evaluate(() => {
    const edge = window.connections[0];
    Object.defineProperty(edge,"connectionState",{get:()=>edge.signalingState==="closed"?"closed":"failed"});
    edge.dispatchEvent(new Event("connectionstatechange"));
  });
  await seats[2].waitForFunction(()=>!!window.releasePlan,null,{timeout:15000});
  for (const i of [0,1,2]) {
    const state = await seats[i].evaluate(i=>({
      old:window.connections.slice(0,2).every(pc=>pc.signalingState!=="closed"),
      audible: window.tone(i===2?0:2)>-58,
      noSelf:window.tone(i)<-64,
    }),i);
    assert.deepEqual(state,{old:true,audible:true,noSelf:true});
  }
  await seats[2].evaluate(()=>window.releasePlan());
  for (const p of seats) await p.waitForFunction(()=>window.connections.slice(0,2).every(pc=>pc.signalingState==="closed"));
  await check([0,1,2]);
});

test("two isolated seats can hear each other through an automatically selected third device", async t => {
  const {add, check, seats} = await setup(t, 10);
  await add(true,true);
  await add(true,true);
  await seats[0].waitForFunction(()=>!!window.info.reason,null,{timeout:18000});
  for (const p of seats) assert.equal(await p.evaluate(()=>window.info.connected),0);
  await add(true);
  await check([0,1,2]);
  assert.equal(await seats[2].evaluate(()=>window.info.mode),"desk");
});

test("the answering device can restore the direct route after a network change", async t => {
  const {add, check, seats} = await setup(t, 10);
  await add(true,true);
  await add(true,true);
  await seats[1].waitForFunction(()=>!!window.info.reason,null,{timeout:18000});
  for (const p of seats) await p.evaluate(()=>{window.isolated = false;});
  await seats[1].evaluate(()=>window.call.retry());
  await check([0,1]);
  for (const p of seats) assert.equal(await p.evaluate(()=>window.info.reason),undefined);
});

test("advancing RTP clears unreachable on a still-connected transport", async t => {
  const {add, check, seats} = await setup(t, 2);
  await add();
  await add();
  await check([0,1]);
  const [receiver, sender] = seats;
  await receiver.waitForFunction(() => window.info.receiving);
  await receiver.evaluate(() => {
    window.transportChanges = 0;
    window.connections[0].addEventListener("connectionstatechange", () => window.transportChanges++);
  });
  await sender.evaluate(async () => {
    window.sender = window.connections[0].getSenders()[0];
    window.original = window.sender.track;
    await window.sender.replaceTrack(null);
  });
  await receiver.waitForFunction(() => !window.info.receiving, null, {timeout:7000});
  await receiver.evaluate(() => window.call.receive({type:"unreachable", reason:"test"}));
  assert.match(await receiver.evaluate(() => window.info.reason), /本机无法连接/);
  await sender.evaluate(() => window.sender.replaceTrack(window.original));
  await receiver.waitForFunction(() => window.info.receiving && !window.info.reason, null, {timeout:5500});
  assert.equal(await receiver.evaluate(() => window.transportChanges), 0);
  await check([0,1]);
});
