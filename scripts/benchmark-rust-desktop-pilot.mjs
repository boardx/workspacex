#!/usr/bin/env node
/**
 * P0 Rust Core Architecture Pilot — Reproducible Benchmark Harness (Refs #8293)
 *
 * Measures and compares:
 *   1. Rust `workspacex-core` gateway binary (cold-start ms, RSS MB, graceful SIGTERM exit ms & reliability, HTTP latency)
 *   2. Node.js loopback HTTP gateway baseline (same protocol & metrics)
 *   3. Desktop runtime footprints (Electron vs Tauri binaries/bundles when present on disk)
 *
 * Usage:
 *   node scripts/benchmark-rust-desktop-pilot.mjs [--runs 5] [--build-release] [--json out.json] [--markdown out.md]
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const opts = {
    runs: 5,
    requests: 100,
    buildRelease: false,
    jsonOut: null,
    markdownOut: null,
    selfTest: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--runs" && argv[i + 1]) {
      opts.runs = Math.max(1, Number.parseInt(argv[++i], 10) || 5);
    } else if (arg === "--requests" && argv[i + 1]) {
      opts.requests = Math.max(10, Number.parseInt(argv[++i], 10) || 100);
    } else if (arg === "--build-release") {
      opts.buildRelease = true;
    } else if (arg === "--json" && argv[i + 1]) {
      opts.jsonOut = argv[++i];
    } else if (arg === "--markdown" && argv[i + 1]) {
      opts.markdownOut = argv[++i];
    } else if (arg === "--self-test") {
      opts.selfTest = true;
    }
  }
  return opts;
}

export function summarizeNumbers(values) {
  if (!values.length) {
    return { count: 0, min: null, median: null, p95: null, max: null, mean: null };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const p95Idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return {
    count: sorted.length,
    min: Number(sorted[0].toFixed(2)),
    median: Number(median.toFixed(2)),
    p95: Number(sorted[p95Idx].toFixed(2)),
    max: Number(sorted[sorted.length - 1].toFixed(2)),
    mean: Number((sum / sorted.length).toFixed(2)),
  };
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

function sampleRssMb(pid) {
  try {
    const out = execFileSync("ps", ["-o", "rss=", "-p", String(pid)], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const kb = Number.parseInt(out, 10);
    return Number.isFinite(kb) ? Number((kb / 1024).toFixed(2)) : null;
  } catch {
    return null;
  }
}

async function waitForHealth(url, timeoutMs = 10000) {
  const start = performance.now();
  const deadline = start + timeoutMs;
  while (performance.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (res.ok) {
        return performance.now() - start;
      }
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`Timed out waiting for ${url} after ${timeoutMs}ms`);
}

async function measureHealthLatency(url, requests) {
  const samples = [];
  for (let i = 0; i < requests; i++) {
    const t0 = performance.now();
    const res = await fetch(url);
    await res.text();
    samples.push(performance.now() - t0);
  }
  return summarizeNumbers(samples);
}

function stopProcessGracefully(child, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let finished = false;

    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        resolve({ exitMs: performance.now() - t0, clean: false, code: null, signal: "SIGKILL" });
      }
    }, timeoutMs);

    child.once("exit", (code, signal) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        const clean = code === 0 || signal === "SIGTERM";
        resolve({ exitMs: performance.now() - t0, clean, code, signal });
      }
    });

    try {
      child.kill("SIGTERM");
    } catch {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        resolve({ exitMs: performance.now() - t0, clean: false, code: null, signal: "ERR" });
      }
    }
  });
}

async function benchmarkProcess({ name, command, args, envForPort, runs, requests }) {
  const startupMs = [];
  const rssMb = [];
  const exitMs = [];
  let cleanExits = 0;
  let lastLatency = null;

  for (let i = 0; i < runs; i++) {
    const port = await getFreePort();
    const healthUrl = `http://127.0.0.1:${port}/_core/health`;
    const child = spawn(command, args(port), {
      env: { ...process.env, ...envForPort(port) },
      stdio: ["ignore", "ignore", "ignore"],
    });

    try {
      const boot = await waitForHealth(healthUrl);
      startupMs.push(boot);

      // Settle briefly before sampling RSS.
      await new Promise((r) => setTimeout(r, 80));
      const rss = sampleRssMb(child.pid);
      if (rss !== null) rssMb.push(rss);

      if (i === runs - 1) {
        lastLatency = await measureHealthLatency(healthUrl, requests);
      }
    } finally {
      const exitInfo = await stopProcessGracefully(child);
      exitMs.push(exitInfo.exitMs);
      if (exitInfo.clean) cleanExits += 1;
    }
  }

  return {
    name,
    runs,
    startupMs: summarizeNumbers(startupMs),
    rssMb: summarizeNumbers(rssMb),
    exitMs: summarizeNumbers(exitMs),
    cleanExitRate: Number(((cleanExits / runs) * 100).toFixed(1)),
    healthLatencyMs: lastLatency,
  };
}

function fileSizeMb(filePath) {
  try {
    const stat = fs.statSync(filePath);
    return Number((stat.size / (1024 * 1024)).toFixed(2));
  } catch {
    return null;
  }
}

function findRustCoreBinary(buildRelease) {
  const manifest = path.join(REPO_ROOT, "crates/workspacex-core/Cargo.toml");
  const releaseBin = path.join(
    REPO_ROOT,
    "crates/workspacex-core/target/release/workspacex-core",
  );
  const debugBin = path.join(
    REPO_ROOT,
    "crates/workspacex-core/target/debug/workspacex-core",
  );

  if (buildRelease || !fs.existsSync(releaseBin)) {
    execFileSync("cargo", ["build", "--release", "--manifest-path", manifest], {
      stdio: "inherit",
    });
  }
  if (fs.existsSync(releaseBin)) {
    return { path: releaseBin, profile: "release", sizeMb: fileSizeMb(releaseBin) };
  }
  return { path: debugBin, profile: "debug", sizeMb: fileSizeMb(debugBin) };
}

function inspectDesktopArtifacts() {
  const tauriBin = path.join(
    REPO_ROOT,
    "apps/desktop-tauri/src-tauri/target/release/workspacex-desktop",
  );
  const electronBin = path.join(
    REPO_ROOT,
    "apps/desktop/node_modules/.bin/electron",
  );
  const electronDist = path.join(REPO_ROOT, "apps/desktop/dist/main.cjs");

  return {
    tauri: {
      binaryPath: tauriBin,
      exists: fs.existsSync(tauriBin),
      sizeMb: fileSizeMb(tauriBin),
      buildHint: "cargo build --release --manifest-path apps/desktop-tauri/src-tauri/Cargo.toml",
    },
    electron: {
      electronBinExists: fs.existsSync(electronBin),
      mainBundleExists: fs.existsSync(electronDist),
      buildHint: "pnpm --filter @repo/desktop build:main",
    },
  };
}

export function renderMarkdownReport(report) {
  const rust = report.benchmarks.rustCore;
  const node = report.benchmarks.nodeBaseline;
  const speedupStartup =
    rust.startupMs.median && node.startupMs.median
      ? `${(node.startupMs.median / rust.startupMs.median).toFixed(2)}x`
      : "n/a";
  const memoryRatio =
    rust.rssMb.median && node.rssMb.median
      ? `${((1 - rust.rssMb.median / node.rssMb.median) * 100).toFixed(1)}% lower`
      : "n/a";

  return [
    "# WorkspaceX Rust Core P0 Benchmark Report",
    "",
    `- Generated: \`${report.generatedAt}\``,
    `- Host: \`${report.host.platform}/${report.host.arch}\`, CPUs: \`${report.host.cpus}\`, RAM: \`${report.host.totalMemGb} GB\`, Node: \`${report.host.nodeVersion}\``,
    `- Rust binary: \`${report.rustBinary.profile}\` (${report.rustBinary.sizeMb ?? "n/a"} MB)`,
    "",
    "## Runtime Comparison (Gateway Cold-Start, RSS, Graceful Exit, Latency)",
    "",
    "| Metric | Rust `workspacex-core` | Node.js HTTP Baseline | Delta |",
    "|---|---:|---:|---:|",
    `| Cold-start median (ms) | ${rust.startupMs.median} | ${node.startupMs.median} | ${speedupStartup} |`,
    `| Cold-start p95 (ms) | ${rust.startupMs.p95} | ${node.startupMs.p95} | - |`,
    `| Steady-state RSS median (MB) | ${rust.rssMb.median} | ${node.rssMb.median} | ${memoryRatio} |`,
    `| Graceful SIGTERM exit median (ms) | ${rust.exitMs.median} | ${node.exitMs.median} | - |`,
    `| Clean exit reliability (%) | ${rust.cleanExitRate}% | ${node.cleanExitRate}% | - |`,
    `| Health endpoint p50 (ms, n=${report.requests}) | ${rust.healthLatencyMs?.median} | ${node.healthLatencyMs?.median} | - |`,
    `| Health endpoint p95 (ms, n=${report.requests}) | ${rust.healthLatencyMs?.p95} | ${node.healthLatencyMs?.p95} | - |`,
    "",
    "## Desktop Shell Artifacts Status",
    "",
    `- Tauri release binary present: \`${report.desktopArtifacts.tauri.exists}\` (size: \`${report.desktopArtifacts.tauri.sizeMb ?? "not built"} MB\`)`,
    `- Electron binary present: \`${report.desktopArtifacts.electron.electronBinExists}\`, main bundle built: \`${report.desktopArtifacts.electron.mainBundleExists}\``,
    "",
  ].join("\n");
}

async function runSelfTest() {
  const stats = summarizeNumbers([10, 20, 30, 40, 50]);
  if (stats.median !== 30 || stats.min !== 10 || stats.max !== 50 || stats.p95 !== 50) {
    throw new Error(`summarizeNumbers self-test failed: ${JSON.stringify(stats)}`);
  }
  console.log("benchmark-rust-desktop-pilot self-test: OK");
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.selfTest) {
    await runSelfTest();
    return;
  }

  const rustBinary = findRustCoreBinary(opts.buildRelease);

  const rustCore = await benchmarkProcess({
    name: "workspacex-core-rust",
    command: rustBinary.path,
    args: () => [],
    envForPort: (port) => ({
      WORKSPACEX_CORE_HOST: "127.0.0.1",
      WORKSPACEX_CORE_PORT: String(port),
      WORKSPACEX_KNOWLEDGE_DB: ":memory:",
    }),
    runs: opts.runs,
    requests: opts.requests,
  });

  const nodeInlineServer = `
    const http = require('node:http');
    const port = Number(process.env.BENCH_PORT);
    const server = http.createServer((req, res) => {
      if (req.url === '/_core/health') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, engine: 'node-baseline' }));
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    process.on('SIGTERM', () => server.close(() => process.exit(0)));
    server.listen(port, '127.0.0.1');
  `;

  const nodeBaseline = await benchmarkProcess({
    name: "node-http-baseline",
    command: process.execPath,
    args: () => ["-e", nodeInlineServer],
    envForPort: (port) => ({ BENCH_PORT: String(port) }),
    runs: opts.runs,
    requests: opts.requests,
  });

  const report = {
    generatedAt: new Date().toISOString(),
    runs: opts.runs,
    requests: opts.requests,
    host: {
      platform: os.platform(),
      arch: os.arch(),
      cpus: os.cpus().length,
      totalMemGb: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
      nodeVersion: process.version,
    },
    rustBinary,
    desktopArtifacts: inspectDesktopArtifacts(),
    benchmarks: {
      rustCore,
      nodeBaseline,
    },
  };

  const md = renderMarkdownReport(report);
  if (opts.jsonOut) {
    fs.mkdirSync(path.dirname(path.resolve(opts.jsonOut)), { recursive: true });
    fs.writeFileSync(opts.jsonOut, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  if (opts.markdownOut) {
    fs.mkdirSync(path.dirname(path.resolve(opts.markdownOut)), { recursive: true });
    fs.writeFileSync(opts.markdownOut, `${md}\n`, "utf8");
  }
  console.log(md);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
