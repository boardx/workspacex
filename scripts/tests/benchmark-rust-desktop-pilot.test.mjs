import assert from "node:assert/strict";
import test from "node:test";
import {
  renderMarkdownReport,
  summarizeNumbers,
} from "../benchmark-rust-desktop-pilot.mjs";

test("summarizeNumbers computes min, median, p95, max, mean", () => {
  const stats = summarizeNumbers([40, 10, 50, 20, 30]);
  assert.equal(stats.count, 5);
  assert.equal(stats.min, 10);
  assert.equal(stats.median, 30);
  assert.equal(stats.p95, 50);
  assert.equal(stats.max, 50);
  assert.equal(stats.mean, 30);

  const evenStats = summarizeNumbers([10, 20, 30, 40]);
  assert.equal(evenStats.median, 25);
});

test("renderMarkdownReport formats runtime comparison table", () => {
  const md = renderMarkdownReport({
    generatedAt: "2026-12-14T00:00:00.000Z",
    runs: 5,
    requests: 100,
    host: {
      platform: "darwin",
      arch: "arm64",
      cpus: 10,
      totalMemGb: 32,
      nodeVersion: "v22.23.1",
    },
    rustBinary: { profile: "release", sizeMb: 12.5 },
    desktopArtifacts: {
      tauri: { exists: false, sizeMb: null },
      electron: { electronBinExists: false, mainBundleExists: false },
    },
    benchmarks: {
      rustCore: {
        startupMs: { median: 25, p95: 30 },
        rssMb: { median: 14 },
        exitMs: { median: 5 },
        cleanExitRate: 100,
        healthLatencyMs: { median: 0.4, p95: 0.8 },
      },
      nodeBaseline: {
        startupMs: { median: 75, p95: 90 },
        rssMb: { median: 56 },
        exitMs: { median: 15 },
        cleanExitRate: 100,
        healthLatencyMs: { median: 0.9, p95: 1.5 },
      },
    },
  });

  assert.match(md, /WorkspaceX Rust Core P0 Benchmark Report/);
  assert.match(md, /3\.00x/);
  assert.match(md, /75\.0% lower/);
  assert.match(md, /100%/);
});
