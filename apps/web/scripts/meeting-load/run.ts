import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism, cpus, freemem, totalmem } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, type Browser, type Page } from "@playwright/test";
import { baselineReady, checkRecovery, percentile, phaseCpuP95, profiles, ready, seats, summarize, type Profile } from "./metrics";
import { openRelay } from "./relay";
import type { MemberSample } from "./browser";

declare const loadMember: typeof import("./browser");
const input = process.env.MEETING_PROFILE ?? "smoke";
const seconds = Number(process.env.MEETING_SECONDS ?? "20");
if (!Object.hasOwn(profiles, input) || ![20, 60, 120].includes(seconds)) {
  throw new Error("Select a meeting load profile and a 20, 60 or 120 second measurement");
}
const profile = input as Profile;
const plan = seats(profile);
const out = path.resolve(process.env.MEETING_RESULTS_DIR ?? "test-results/meeting-load", profile);
mkdirSync(out, { recursive: true });

function cpuTime() {
  const counters = cpus().map((c) => c.times);
  return {
    idle: counters.reduce((sum, c) => sum + c.idle, 0),
    total: counters.reduce((sum, c) => sum + Object.values(c).reduce((n, v) => n + v, 0), 0),
  };
}

type Frame = { ms: number; members: MemberSample[]; cpuPct: number | null; freeMiB: number; sampleMs: number };
const measurements: Record<string, Frame[]> = {};
const results: Record<string, ReturnType<typeof summarize>> = {};
const failures: string[] = [];
const machine = { cores: availableParallelism(), memoryMiB: Math.round(totalmem() / 2 ** 20), chromium: "" };
const pages = new Map<string, Page>();
let signalCount = 0, joinedMs = 0, shareMs = 0;
let recoveryMs: number | undefined;
let phase = "setup";
const start = performance.now();
const elapsed = () => Math.round(performance.now() - start);
let cpu = cpuTime();

async function sample(): Promise<Frame> {
  const before = elapsed();
  const members = await Promise.all([...pages.values()].map((p) => p.evaluate(() => loadMember.sample())));
  const next = cpuTime();
  const cpuPct = next.total > cpu.total ? Math.round(100 * (1 - (next.idle - cpu.idle) / (next.total - cpu.total))) : null;
  cpu = next;
  return { ms: elapsed(), members, cpuPct, freeMiB: Math.round(freemem() / 2 ** 20), sampleMs: elapsed() - before };
}

async function waitForMedia(sharing: boolean) {
  const at = elapsed();
  while (elapsed() - at < 45_000) {
    const frame = await sample();
    measurements[phase] = [frame];
    if (ready(frame.members, plan, profile === "weak3", sharing)) return elapsed() - at;
    await sleep(500);
  }
  throw new Error("Timed out waiting for all media tracks");
}

async function measure(name: string, duration: number, sharing = true) {
  phase = name;
  const frames: Frame[] = measurements[name] = [await sample()];
  for (let n = 0; n < duration; n += 2) {
    await sleep(2000);
    frames.push(await sample());
  }
  if (profile === "weak3" && name === "steady") {
    for (let n = 0; n < 60 && !baselineReady(frames, plan); n += 2) {
      await sleep(2000);
      frames.push(await sample());
    }
  }
  const summary = results[name] = summarize(frames, plan, profile === "weak3", sharing);
  failures.push(...summary.failures.map((f) => name + " " + f));
  console.log(name, summary.endpoints, "connected endpoints,", summary.tracks.length, "expected tracks,",
    summary.failures.length, "failures");
  return frames;
}

async function execute(browser: Browser, relay?: Awaited<ReturnType<typeof openRelay>>) {
  // Use the same esbuild instance as the workspace TS launcher.
  const local = createRequire(path.resolve(__dirname, "../../package.json"));
  const { build } = local(local.resolve("esbuild", { paths: [local.resolve("tsx")] }));
  const bundle = await build({
    entryPoints: [path.join(__dirname, "browser.ts")], platform: "browser", globalName: "loadMember",
    bundle: true, write: false,
    banner: { js: `window.process = {env:{NEXT_PUBLIC_WEBRTC_ICE_SERVERS:'[{"urls":"stun:127.0.0.1:1"}]'}};` },
  });
  // Hold initial signals until every page has installed its complete roster.
  const pending: Array<() => Promise<void>> = [];
  let live = false;
  await Promise.all(plan.map(async (seat, index) => {
    const page = await browser.newPage();
    pages.set(seat.id, page);
    page.on("pageerror", () => failures.push(seat.id + " page error"));
    await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "<main/>" }));
    await page.goto("http://127.0.0.1/");
    await page.exposeFunction("sendSignal", (to: string, payload: Record<string, unknown>) => {
      if (!plan.some((s) => s.id === to && s.room === seat.room) || payload.meetingId !== seat.room) {
        throw new Error("Invalid signal destination");
      }
      signalCount++;
      const deliver = () => pages.get(to)!.evaluate(
        (data) => loadMember.receive(data.from, data.payload), { from: seat.id, payload });
      if (live) return deliver();
      pending.push(deliver);
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const servers = !relay ? [] : index === 1 ? relay.delayedServers : relay.servers;
    await page.evaluate((args) => loadMember.start(args), { ...seat, servers });
  }));

  phase = "join";
  const joinStart = elapsed();
  await Promise.all(plan.map((seat) => pages.get(seat.id)!.evaluate((ids) => loadMember.sync(ids),
    plan.filter((p) => p.room === seat.room).map((p) => p.id))));
  live = true;
  await Promise.all(pending.map((send) => send()));
  await waitForMedia(false);
  joinedMs = elapsed() - joinStart;
  phase = "share";
  const hosts = plan.filter((s) => s.host).map((s) => pages.get(s.id)!);
  const shareStart = elapsed();
  await Promise.all(hosts.map((p) => p.evaluate(() => loadMember.share(true))));
  await waitForMedia(true);
  shareMs = elapsed() - shareStart;
  console.log("All members receiving", { joinedMs, shareMs });
  if (relay) await sleep(15_000);
  const baseline = await measure("steady", seconds);
  if (relay) {
    if (!baselineReady(baseline, plan)) {
      failures.push("No stable baseline before delay injection");
      return;
    }
    relay.setDelay(735);
    const delayed = await measure("delayed", 20);
    relay.setDelay(0);
    const restored = await measure("restored", 60);
    failures.push(...checkRecovery(baseline, delayed, restored, plan));
    const hostToDelayed = (f: Frame) => f.members.find((m) => m.id === plan[0]!.id)
      ?.outbound.find((o) => o.to === plan[1]!.id);
    const target = hostToDelayed(baseline.at(-1)!);
    const recovered = restored.find((frame) => {
      const link = hostToDelayed(frame);
      return target && link && link.rttMs >= 0 && link.rttMs < 320 &&
        link.screen >= target.screen && link.camera >= target.camera;
    });
    if (recovered) recoveryMs = recovered.ms - restored[0]!.ms;
  }
  phase = "unshare";
  await Promise.all(hosts.map((p) => p.evaluate(() => loadMember.share(false))));
  await waitForMedia(false);
  await measure("unshared", 4, false);
  phase = "shutdown";
  await Promise.all([...pages.values()].map((p) => p.evaluate(() => loadMember.stop())));
}

function report() {
  const summary = { profile, seconds, commit: process.env.GITHUB_SHA, machine, joinedMs, shareMs,
    signalCount, recoveryMs, results, failures, status: failures.length ? "FAIL" : "PASS" };
  for (const [name, value] of Object.entries({ summary, measurements })) {
    writeFileSync(path.join(out, name + ".json"), JSON.stringify(value, null, 2) + "\n");
  }
  const lines = [
    "### Meeting load · " + profile + " · " + summary.status,
    "Local Chromium · " + machine.cores + " CPUs · " + machine.memoryMiB + " MiB · " + plan.length + " pages",
    (profile === "avatar6" ? "Audio and 30 avatar paths in " : "All audio and cameras in ") +
      joinedMs + " ms · all screen receivers in " + shareMs + " ms",
    "", "| Phase | Seconds | PC endpoints | Audio / camera / share | Min camera / share fps | RTT p95 ms | CPU p95 % | Min free MiB | Stats p95 ms |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
  ];
  for (const [name, result] of Object.entries(results)) {
    const frames = measurements[name]!;
    const groups = ["audio", "camera", "screen"].map((kind) => result.tracks.filter((t) => t.kind === kind));
    const counts = groups.map((g) => g.length).join(" / ");
    const fps = groups.slice(1).map((g) => g.length ? Math.min(...g.map((t) => t.fps!)) : "–").join(" / ");
    lines.push("| " + [name, result.seconds, result.endpoints, counts, fps, result.rttP95, phaseCpuP95(frames) ?? "–",
      Math.min(...frames.map((f) => f.freeMiB)), percentile(frames.map((f) => f.sampleMs), 0.95)].join(" | ") + " |");
  }
  if (profile === "weak3") {
    lines.push("", "First return to baseline caps and low RTT (ms) " + (recoveryMs ?? "not observed"),
      "", "Presenter → delayed / control screen caps at phase end (kbps)");
    for (const name of Object.keys(results)) {
      const host = measurements[name]!.at(-1)!.members.find((m) => m.id === plan[0]!.id);
      const rates = plan.slice(1).map((seat) => (host?.outbound.find((o) => o.to === seat.id)?.screen ?? 0) / 1000);
      lines.push("- " + name + " " + rates.join(" / "));
    }
  }
  lines.push("", ...failures.slice(0, 12).map((v) => "- " + v), "",
    "Single-host media exercise with synthetic sources and in-memory signaling. Not a production capacity estimate.");
  const md = lines.join("\n") + "\n";
  writeFileSync(path.join(out, "summary.md"), md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  console.log(md);
}

async function main() {
  let relay: Awaited<ReturnType<typeof openRelay>> | undefined;
  let browser: Browser | undefined;
  try {
    if (profile === "weak3") relay = await openRelay();
    browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
    machine.chromium = browser.version();
    await execute(browser, relay);
  } catch (error) {
    failures.push(phase + " failed");
    console.error(error instanceof Error ? error.message.split("\n")[0] : "Load run failed");
  } finally {
    await browser?.close().catch(() => failures.push("browser cleanup failed"));
    await relay?.close().catch(() => failures.push("relay cleanup failed"));
    report();
  }
  if (failures.length) process.exitCode = 1;
}
void main();
