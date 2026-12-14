import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  auditTauriPackaging,
  buildComparisonSummary,
  bytesToMb,
  formatMarkdownReport,
  measurePathBytes,
  measureSidecarLifecycle,
  parseArgs,
  resolveDesktopArtifacts,
  runSelfTest,
  runVerification,
} from '../verify-desktop-tauri-vs-electron.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'scripts/verify-desktop-tauri-vs-electron.mjs');

function createFixtureRepo(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workspacex-desktop-test-'));
  fs.mkdirSync(path.join(dir, 'apps/desktop-tauri/src-tauri'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'crates/workspacex-core'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'apps/desktop'), { recursive: true });

  const tauriConf = {
    version: '0.3.17',
    identifier: 'com.workspacex.local',
    app: {
      security: {
        csp: "default-src 'self' http://127.0.0.1:*; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*; base-uri 'self'; frame-ancestors 'none'; object-src 'none'",
      },
    },
    bundle: {
      targets: ['dmg', 'nsis'],
      macOS: { minimumSystemVersion: '12.0' },
      windows: { nsis: { installMode: 'currentUser' } },
    },
    ...(overrides.tauriConf ?? {}),
  };

  const tauriPkg = {
    name: '@repo/desktop-tauri',
    version: '0.3.17',
    scripts: {
      'verify:desktop': 'node ../../scripts/verify-desktop-tauri-vs-electron.mjs',
    },
    ...(overrides.tauriPkg ?? {}),
  };

  fs.writeFileSync(
    path.join(dir, 'apps/desktop-tauri/src-tauri/tauri.conf.json'),
    JSON.stringify(tauriConf, null, 2),
  );
  fs.writeFileSync(
    path.join(dir, 'apps/desktop-tauri/package.json'),
    JSON.stringify(tauriPkg, null, 2),
  );
  fs.writeFileSync(
    path.join(dir, 'apps/desktop-tauri/src-tauri/Cargo.toml'),
    `[package]\nname = "workspacex-desktop-tauri"\nversion = "${overrides.tauriCargoVersion ?? '0.3.17'}"\n`,
  );
  fs.writeFileSync(
    path.join(dir, 'crates/workspacex-core/Cargo.toml'),
    `[package]\nname = "workspacex-core"\nversion = "${overrides.coreCargoVersion ?? '0.3.17'}"\n`,
  );
  fs.writeFileSync(
    path.join(dir, 'apps/desktop/electron-builder.yml'),
    `appId: ${overrides.electronAppId ?? 'com.workspacex.local'}\n`,
  );

  return dir;
}

test('parseArgs parses supported flags and rejects invalid inputs', () => {
  const opts = parseArgs([
    '--json',
    '/tmp/out.json',
    '--markdown',
    '/tmp/out.md',
    '--self-test',
    '--strict',
    '--timeout-ms',
    '4500',
  ]);
  assert.equal(opts.jsonPath, '/tmp/out.json');
  assert.equal(opts.markdownPath, '/tmp/out.md');
  assert.equal(opts.selfTest, true);
  assert.equal(opts.strict, true);
  assert.equal(opts.timeoutMs, 4500);

  assert.throws(() => parseArgs(['--json']), /requires a file path/);
  assert.throws(() => parseArgs(['--markdown']), /requires a file path/);
  assert.throws(() => parseArgs(['--timeout-ms', '0']), /positive integer/);
  assert.throws(() => parseArgs(['--unknown-flag']), /Unknown argument/);
});

test('bytesToMb and measurePathBytes compute accurate sizes for files and directories', () => {
  assert.equal(bytesToMb(1024 * 1024), 1);
  assert.equal(bytesToMb(15 * 1024 * 1024 + 512 * 1024), 15.5);
  assert.equal(bytesToMb(null), null);
  assert.equal(bytesToMb(-1), null);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'workspacex-bytes-test-'));
  try {
    const fileA = path.join(tmp, 'a.bin');
    const subDir = path.join(tmp, 'sub');
    fs.mkdirSync(subDir);
    const fileB = path.join(subDir, 'b.bin');
    fs.writeFileSync(fileA, Buffer.alloc(2048));
    fs.writeFileSync(fileB, Buffer.alloc(4096));

    assert.equal(measurePathBytes(fileA), 2048);
    assert.equal(measurePathBytes(tmp), 6144);
    assert.equal(measurePathBytes(path.join(tmp, 'does-not-exist')), null);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('auditTauriPackaging passes on real repository configuration', () => {
  const audit = auditTauriPackaging(REPO_ROOT);
  assert.equal(audit.ok, true, `Expected packaging audit to pass: ${JSON.stringify(audit.checks, null, 2)}`);
  assert.equal(audit.checks.length, 5);
  for (const check of audit.checks) {
    assert.equal(check.ok, true, `Check ${check.id} failed: ${check.detail}`);
  }
});

test('auditTauriPackaging detects version drift and unsafe CSP', () => {
  const dir = createFixtureRepo({
    tauriPkg: {
      name: '@repo/desktop-tauri',
      version: '0.3.14',
      scripts: { 'verify:desktop': 'node ../../scripts/verify-desktop-tauri-vs-electron.mjs' },
    },
    tauriConf: {
      version: '0.3.17',
      identifier: 'com.workspacex.local',
      app: {
        security: {
          csp: "default-src 'self' http://* 0.0.0.0",
        },
      },
      bundle: {
        targets: ['dmg', 'nsis'],
      },
    },
  });

  try {
    const audit = auditTauriPackaging(dir);
    assert.equal(audit.ok, false);
    const versionCheck = audit.checks.find((c) => c.id === 'version_consistency');
    const cspCheck = audit.checks.find((c) => c.id === 'csp_loopback_safety');
    assert.equal(versionCheck?.ok, false);
    assert.equal(cspCheck?.ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveDesktopArtifacts and buildComparisonSummary handle both missing and built binaries', () => {
  const dir = createFixtureRepo();
  try {
    const emptyArtifacts = resolveDesktopArtifacts(dir);
    assert.equal(emptyArtifacts.tauri.status, 'not_built');
    assert.equal(emptyArtifacts.sidecar.status, 'not_built');
    assert.equal(emptyArtifacts.electron.status, 'not_built');

    const emptySummary = buildComparisonSummary(emptyArtifacts, {
      coldStartMs: null,
      healthReadyMs: null,
      rssMb: null,
      cleanExitOk: null,
    });
    assert.equal(emptySummary.tauriBuilt, false);
    assert.equal(emptySummary.electronBuilt, false);
    assert.equal(emptySummary.diskReductionPct, null);

    // Create mock Tauri (2 MB) and Electron (10 MB) artifacts
    const tauriBin = path.join(dir, 'apps/desktop-tauri/src-tauri/target/release/workspacex-desktop');
    const electronBin = path.join(dir, 'apps/desktop/node_modules/.bin/electron');
    const electronMain = path.join(dir, 'apps/desktop/dist/main.cjs');
    fs.mkdirSync(path.dirname(tauriBin), { recursive: true });
    fs.mkdirSync(path.dirname(electronBin), { recursive: true });
    fs.mkdirSync(path.dirname(electronMain), { recursive: true });
    fs.writeFileSync(tauriBin, Buffer.alloc(2 * 1024 * 1024));
    fs.writeFileSync(electronBin, Buffer.alloc(9 * 1024 * 1024));
    fs.writeFileSync(electronMain, Buffer.alloc(1 * 1024 * 1024));

    const builtArtifacts = resolveDesktopArtifacts(dir);
    assert.equal(builtArtifacts.tauri.status, 'built');
    assert.equal(builtArtifacts.tauri.sizeMb, 2);
    assert.equal(builtArtifacts.electron.status, 'built');
    assert.equal(builtArtifacts.electron.totalSizeMb, 10);

    const summary = buildComparisonSummary(builtArtifacts, {
      coldStartMs: 12.5,
      healthReadyMs: 18.2,
      rssMb: 14.3,
      cleanExitOk: true,
    });
    assert.equal(summary.diskReductionMb, 8);
    assert.equal(summary.diskReductionPct, 80);
    assert.equal(summary.sizeRatio, 5);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('measureSidecarLifecycle measures cold-start, health, RSS, and clean SIGINT exit', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'workspacex-sidecar-mock-'));
  try {
    const missing = await measureSidecarLifecycle(path.join(tmp, 'missing-bin'));
    assert.equal(missing.status, 'not_built');
    assert.equal(missing.cleanExitOk, null);

    const mockBin = path.join(tmp, 'mock-workspacex-core');
    fs.writeFileSync(
      mockBin,
      `#!${process.execPath}
const http = require('node:http');
const server = http.createServer((req, res) => {
  if (req.url === '/_core/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  res.writeHead(404);
  res.end();
});
server.listen(0, '127.0.0.1', () => {
  const { port } = server.address();
  process.stdout.write('[workspacex-core] listening on http://127.0.0.1:' + port + ' (ready)\\n');
});
process.on('SIGINT', () => {
  server.close(() => process.exit(0));
});
`,
      { mode: 0o755 },
    );

    const metrics = await measureSidecarLifecycle(mockBin, { timeoutMs: 15000 });
    assert.equal(metrics.status, 'measured', `Unexpected sidecar failure: ${metrics.error}`);
    assert.equal(metrics.healthStatus, 200);
    assert.equal(typeof metrics.coldStartMs, 'number');
    assert.ok(metrics.coldStartMs >= 0);
    assert.equal(typeof metrics.healthReadyMs, 'number');
    assert.ok(metrics.healthReadyMs >= metrics.coldStartMs);
    assert.equal(typeof metrics.rssMb, 'number');
    assert.ok(metrics.rssMb > 0);
    assert.equal(metrics.cleanExitOk, true);
    assert.equal(metrics.exitCode, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('runVerification writes JSON and Markdown reports cleanly and --self-test CLI succeeds', async () => {
  const dir = createFixtureRepo();
  try {
    const jsonPath = path.join(dir, 'artifacts/report.json');
    const mdPath = path.join(dir, 'artifacts/report.md');

    const report = await runVerification({
      repoRoot: dir,
      jsonPath,
      markdownPath: mdPath,
    });

    assert.equal(report.packagingAudit.ok, true);
    assert.equal(fs.existsSync(jsonPath), true);
    assert.equal(fs.existsSync(mdPath), true);

    const parsedJson = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    assert.equal(parsedJson.schemaVersion, 1);
    assert.equal(parsedJson.artifacts.tauri.status, 'not_built');

    const md = formatMarkdownReport(report);
    assert.match(md, /WorkspaceX Desktop Verification: Tauri 2 vs Electron/);
    assert.match(md, /Packaging & Security Audit/);
    assert.match(md, /not_built/);

    const selfTestRes = await runSelfTest();
    assert.equal(selfTestRes.ok, true);

    const cliOut = execFileSync(process.execPath, [SCRIPT_PATH, '--self-test'], {
      encoding: 'utf8',
    });
    assert.match(cliOut, /self-test passed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
