#!/usr/bin/env node
/**
 * WorkspaceX Desktop Regression & Footprint Verification Suite (Track P1-C, #8293)
 *
 * Compares the Tauri 2 Rust desktop shell (`apps/desktop-tauri`) against the
 * legacy Electron desktop shell (`apps/desktop`) across:
 *   1. Packaging & security configuration audit (version parity, identifier, targets, CSP).
 *   2. On-disk binary / bundle footprint (MB).
 *   3. `workspacex-core` sidecar cold-start latency, RSS memory (MB), and clean exit reliability.
 *
 * Designed to run both locally (with real release binaries) and on CI runners where
 * one or both desktop binaries may not be built yet (graceful `not_built` reporting).
 *
 * Usage:
 *   node scripts/verify-desktop-tauri-vs-electron.mjs
 *   node scripts/verify-desktop-tauri-vs-electron.mjs --json out/report.json --markdown out/report.md
 *   node scripts/verify-desktop-tauri-vs-electron.mjs --self-test
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..');

export const TAURI_BINARY_CANDIDATES = [
  'apps/desktop-tauri/src-tauri/target/release/workspacex-desktop',
  'apps/desktop-tauri/src-tauri/target/release/workspacex-desktop.exe',
  'apps/desktop-tauri/src-tauri/target/release/workspacex-desktop-tauri',
  'apps/desktop-tauri/src-tauri/target/release/workspacex-desktop-tauri.exe',
];

export const SIDECAR_BINARY_CANDIDATES = [
  'crates/workspacex-core/target/release/workspacex-core',
  'crates/workspacex-core/target/release/workspacex-core.exe',
  'crates/workspacex-core/target/debug/workspacex-core',
  'crates/workspacex-core/target/debug/workspacex-core.exe',
];

export const ELECTRON_BIN_CANDIDATES = [
  'apps/desktop/node_modules/.bin/electron',
  'apps/desktop/node_modules/.bin/electron.cmd',
];

export const ELECTRON_MAIN_CANDIDATES = ['apps/desktop/dist/main.cjs'];

export function bytesToMb(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return null;
  }
  return Math.round((bytes / (1024 * 1024)) * 100) / 100;
}

export function parseArgs(argv) {
  const opts = {
    jsonPath: null,
    markdownPath: null,
    selfTest: false,
    strict: false,
    help: false,
    repoRoot: DEFAULT_REPO_ROOT,
    timeoutMs: 10000,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('--json requires a file path argument');
      }
      opts.jsonPath = next;
      i += 1;
    } else if (arg === '--markdown' || arg === '--md') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error(`${arg} requires a file path argument`);
      }
      opts.markdownPath = next;
      i += 1;
    } else if (arg === '--repo-root') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('--repo-root requires a directory path argument');
      }
      opts.repoRoot = path.resolve(next);
      i += 1;
    } else if (arg === '--timeout-ms') {
      const next = Number(argv[i + 1]);
      if (!Number.isFinite(next) || next <= 0) {
        throw new Error('--timeout-ms requires a positive integer');
      }
      opts.timeoutMs = next;
      i += 1;
    } else if (arg === '--self-test') {
      opts.selfTest = true;
    } else if (arg === '--strict') {
      opts.strict = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

export function measurePathBytes(targetPath) {
  if (!targetPath || !fs.existsSync(targetPath)) {
    return null;
  }
  const stat = fs.lstatSync(targetPath);
  if (stat.isSymbolicLink()) {
    try {
      const resolved = fs.realpathSync(targetPath);
      return measurePathBytes(resolved);
    } catch {
      return stat.size;
    }
  }
  if (stat.isFile()) {
    return stat.size;
  }
  if (!stat.isDirectory()) {
    return 0;
  }

  let total = 0;
  const stack = [targetPath];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isSymbolicLink()) {
        continue;
      }
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {
          // ignore unreadable transient files
        }
      }
    }
  }
  return total;
}

function findFirstExisting(repoRoot, relativeCandidates) {
  for (const rel of relativeCandidates) {
    const abs = path.join(repoRoot, rel);
    if (fs.existsSync(abs)) {
      return { relativePath: rel, absolutePath: abs };
    }
  }
  return null;
}

function resolveElectronRuntimeBundle(repoRoot, electronBinAbs) {
  const candidates = [];
  if (electronBinAbs) {
    try {
      const real = fs.realpathSync(electronBinAbs);
      const pkgDir = path.resolve(path.dirname(real));
      candidates.push(path.join(pkgDir, 'dist', 'Electron.app'));
      candidates.push(path.join(pkgDir, 'dist'));
    } catch {
      // ignore broken symlink
    }
  }
  candidates.push(
    path.join(repoRoot, 'apps/desktop/node_modules/electron/dist/Electron.app'),
    path.join(repoRoot, 'apps/desktop/node_modules/electron/dist'),
  );
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function resolveDesktopArtifacts(repoRoot) {
  const tauriBinary = findFirstExisting(repoRoot, TAURI_BINARY_CANDIDATES);
  const sidecarBinary = findFirstExisting(repoRoot, SIDECAR_BINARY_CANDIDATES);
  const electronBin = findFirstExisting(repoRoot, ELECTRON_BIN_CANDIDATES);
  const electronMain = findFirstExisting(repoRoot, ELECTRON_MAIN_CANDIDATES);
  const electronDist = resolveElectronRuntimeBundle(
    repoRoot,
    electronBin?.absolutePath ?? null,
  );

  const tauriBytes = tauriBinary ? measurePathBytes(tauriBinary.absolutePath) : null;
  const sidecarBytes = sidecarBinary ? measurePathBytes(sidecarBinary.absolutePath) : null;
  const electronBinBytes = electronDist
    ? measurePathBytes(electronDist)
    : electronBin
      ? measurePathBytes(electronBin.absolutePath)
      : null;
  const electronMainBytes = electronMain ? measurePathBytes(electronMain.absolutePath) : null;

  const electronTotalBytes =
    electronBinBytes !== null || electronMainBytes !== null
      ? (electronBinBytes ?? 0) + (electronMainBytes ?? 0)
      : null;

  return {
    tauri: {
      status: tauriBinary ? 'built' : 'not_built',
      binaryPath: tauriBinary?.relativePath ?? null,
      absolutePath: tauriBinary?.absolutePath ?? null,
      bytes: tauriBytes,
      sizeMb: bytesToMb(tauriBytes),
      buildHint: 'cargo build --release --manifest-path apps/desktop-tauri/src-tauri/Cargo.toml',
    },
    sidecar: {
      status: sidecarBinary ? 'built' : 'not_built',
      binaryPath: sidecarBinary?.relativePath ?? null,
      absolutePath: sidecarBinary?.absolutePath ?? null,
      bytes: sidecarBytes,
      sizeMb: bytesToMb(sidecarBytes),
      buildHint: 'cargo build --release --manifest-path crates/workspacex-core/Cargo.toml',
    },
    electron: {
      status: electronBin || electronMain ? 'built' : 'not_built',
      binaryPath: electronBin?.relativePath ?? null,
      runtimeBundlePath: electronDist ? path.relative(repoRoot, electronDist) : null,
      mainEntryPath: electronMain?.relativePath ?? null,
      binaryBytes: electronBinBytes,
      binarySizeMb: bytesToMb(electronBinBytes),
      mainBytes: electronMainBytes,
      mainSizeMb: bytesToMb(electronMainBytes),
      totalBytes: electronTotalBytes,
      totalSizeMb: bytesToMb(electronTotalBytes),
      buildHint: 'pnpm --filter @repo/desktop run build:main',
    },
  };
}

function readCargoVersion(cargoTomlPath) {
  if (!fs.existsSync(cargoTomlPath)) {
    return null;
  }
  const text = fs.readFileSync(cargoTomlPath, 'utf8');
  const match = text.match(/^\s*version\s*=\s*"([^"]+)"/m);
  return match ? match[1] : null;
}

function readElectronAppId(builderYmlPath) {
  if (!fs.existsSync(builderYmlPath)) {
    return null;
  }
  const text = fs.readFileSync(builderYmlPath, 'utf8');
  const match = text.match(/^\s*appId:\s*(\S+)/m);
  return match ? match[1] : null;
}

export function auditTauriPackaging(repoRoot) {
  const checks = [];
  const tauriConfPath = path.join(repoRoot, 'apps/desktop-tauri/src-tauri/tauri.conf.json');
  const tauriPkgPath = path.join(repoRoot, 'apps/desktop-tauri/package.json');
  const tauriCargoPath = path.join(repoRoot, 'apps/desktop-tauri/src-tauri/Cargo.toml');
  const coreCargoPath = path.join(repoRoot, 'crates/workspacex-core/Cargo.toml');
  const electronBuilderPath = path.join(repoRoot, 'apps/desktop/electron-builder.yml');

  if (!fs.existsSync(tauriConfPath) || !fs.existsSync(tauriPkgPath)) {
    return {
      ok: false,
      checks: [
        {
          id: 'config_files_present',
          ok: false,
          detail: 'Missing tauri.conf.json or apps/desktop-tauri/package.json',
        },
      ],
    };
  }

  const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
  const tauriPkg = JSON.parse(fs.readFileSync(tauriPkgPath, 'utf8'));
  const tauriCargoVersion = readCargoVersion(tauriCargoPath);
  const coreCargoVersion = readCargoVersion(coreCargoPath);
  const electronAppId = readElectronAppId(electronBuilderPath);

  // 1. Version consistency across Tauri config, package.json, Cargo.toml, workspacex-core
  const versions = {
    'tauri.conf.json': tauriConf.version ?? null,
    'package.json': tauriPkg.version ?? null,
    'src-tauri/Cargo.toml': tauriCargoVersion,
    'crates/workspacex-core/Cargo.toml': coreCargoVersion,
  };
  const uniqueVersions = new Set(Object.values(versions).filter(Boolean));
  checks.push({
    id: 'version_consistency',
    ok:
      Boolean(tauriConf.version) &&
      Object.values(versions).every((v) => v === tauriConf.version) &&
      uniqueVersions.size === 1,
    detail: Object.entries(versions)
      .map(([k, v]) => `${k}=${v ?? 'missing'}`)
      .join(', '),
  });

  // 2. Bundle identifier parity with Electron
  const identifierOk =
    typeof tauriConf.identifier === 'string' &&
    tauriConf.identifier.length > 0 &&
    (!electronAppId || tauriConf.identifier === electronAppId);
  checks.push({
    id: 'bundle_identifier',
    ok: identifierOk,
    detail: `tauri=${tauriConf.identifier ?? 'missing'}, electron=${electronAppId ?? 'n/a'}`,
  });

  // 3. Cross-platform targets (macOS dmg + Windows nsis)
  const targets = Array.isArray(tauriConf.bundle?.targets) ? tauriConf.bundle.targets : [];
  const targetsOk = targets.includes('dmg') && targets.includes('nsis');
  checks.push({
    id: 'bundle_targets',
    ok: targetsOk,
    detail: `targets=[${targets.join(', ')}], macOS.minimumSystemVersion=${tauriConf.bundle?.macOS?.minimumSystemVersion ?? 'unset'}, nsis.installMode=${tauriConf.bundle?.windows?.nsis?.installMode ?? 'unset'}`,
  });

  // 4. CSP loopback gateway safety
  const csp = String(tauriConf.app?.security?.csp ?? '');
  const hasLoopback = csp.includes('http://127.0.0.1:*') && csp.includes('ws://127.0.0.1:*');
  const hasObjectNone = csp.includes("object-src 'none'");
  const hasFrameAncestorsNone = csp.includes("frame-ancestors 'none'");
  const hasBaseUriSelf = csp.includes("base-uri 'self'");
  const hasUnsafeWildcard = /(?:default-src|connect-src|script-src)[^;]*http:\/\/\*/.test(csp) || csp.includes('0.0.0.0');
  checks.push({
    id: 'csp_loopback_safety',
    ok: hasLoopback && hasObjectNone && hasFrameAncestorsNone && hasBaseUriSelf && !hasUnsafeWildcard,
    detail: `loopback=${hasLoopback}, object-src-none=${hasObjectNone}, frame-ancestors-none=${hasFrameAncestorsNone}, base-uri-self=${hasBaseUriSelf}, unsafe-wildcard=${hasUnsafeWildcard}`,
  });

  // 5. verify:desktop script registered in apps/desktop-tauri/package.json
  const hasVerifyScript =
    typeof tauriPkg.scripts?.['verify:desktop'] === 'string' &&
    tauriPkg.scripts['verify:desktop'].includes('verify-desktop-tauri-vs-electron.mjs');
  checks.push({
    id: 'verify_script_registered',
    ok: hasVerifyScript,
    detail: tauriPkg.scripts?.['verify:desktop'] ?? 'missing',
  });

  return {
    ok: checks.every((c) => c.ok),
    checks,
  };
}

function readProcessRssKb(pid) {
  if (!pid || pid <= 0) {
    return null;
  }
  if (process.platform === 'win32') {
    const res = spawnSync(
      'powershell',
      ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).WorkingSet64 / 1024`],
      { encoding: 'utf8', timeout: 2000 },
    );
    if (res.status !== 0) return null;
    const kb = Number.parseFloat((res.stdout || '').trim());
    return Number.isFinite(kb) ? kb : null;
  }
  const res = spawnSync('ps', ['-o', 'rss=', '-p', String(pid)], {
    encoding: 'utf8',
    timeout: 2000,
  });
  if (res.status !== 0) return null;
  const kb = Number.parseInt((res.stdout || '').trim(), 10);
  return Number.isFinite(kb) ? kb : null;
}

function httpGetJson(url, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        try {
          resolve({ statusCode: res.statusCode ?? 0, body: JSON.parse(body) });
        } catch {
          resolve({ statusCode: res.statusCode ?? 0, body });
        }
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error(`HTTP timeout after ${timeoutMs}ms`));
    });
    req.on('error', reject);
  });
}

export async function measureSidecarLifecycle(binaryPath, options = {}) {
  const timeoutMs = options.timeoutMs ?? 10000;
  if (!binaryPath || !fs.existsSync(binaryPath)) {
    return {
      status: 'not_built',
      binaryPath: binaryPath ?? null,
      coldStartMs: null,
      healthReadyMs: null,
      rssMb: null,
      cleanExitOk: null,
      shutdownMs: null,
      exitCode: null,
      signal: null,
      healthStatus: null,
      error: null,
    };
  }

  const startTime = performance.now();
  const child = spawn(binaryPath, [], {
    env: {
      ...process.env,
      WORKSPACEX_CORE_HOST: '127.0.0.1',
      WORKSPACEX_CORE_PORT: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdoutBuf = '';
  let stderrBuf = '';
  let listenUrl = null;
  let listenReadyMs = null;

  const listenPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new Error(
          `Sidecar did not emit listening URL within ${timeoutMs}ms (stdout=${JSON.stringify(stdoutBuf.slice(0, 300))}, stderr=${JSON.stringify(stderrBuf.slice(0, 300))})`,
        ),
      );
    }, timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk;
      const match = stdoutBuf.match(/listening on (http:\/\/127\.0\.0\.1:\d+)/);
      if (match && !listenUrl) {
        listenUrl = match[1];
        listenReadyMs = Math.round((performance.now() - startTime) * 100) / 100;
        clearTimeout(timer);
        resolve(listenUrl);
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk;
    });

    child.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.once('exit', (code, signal) => {
      if (!listenUrl) {
        clearTimeout(timer);
        reject(
          new Error(
            `Sidecar exited prematurely (code=${code}, signal=${signal}): ${stderrBuf.trim() || stdoutBuf.trim()}`,
          ),
        );
      }
    });
  });

  let healthReadyMs = null;
  let healthStatus = null;
  let rssMb = null;
  let cleanExitOk = false;
  let shutdownMs = null;
  let exitCode = null;
  let exitSignal = null;
  let error = null;

  try {
    const url = await listenPromise;
    const healthResp = await httpGetJson(`${url}/_core/health`, Math.min(timeoutMs, 5000));
    healthReadyMs = Math.round((performance.now() - startTime) * 100) / 100;
    healthStatus = healthResp.statusCode;

    const rssKb = readProcessRssKb(child.pid);
    rssMb = rssKb !== null ? Math.round((rssKb / 1024) * 100) / 100 : null;

    const shutdownStart = performance.now();
    const exitPromise = new Promise((resolve) => {
      const killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }, 5000);

      child.once('exit', (code, signal) => {
        clearTimeout(killTimer);
        resolve({ code, signal });
      });
    });

    child.kill('SIGINT');
    const exited = await exitPromise;
    shutdownMs = Math.round((performance.now() - shutdownStart) * 100) / 100;
    exitCode = exited.code;
    exitSignal = exited.signal;
    cleanExitOk = exitCode === 0 || (exitCode === null && exitSignal === 'SIGINT');
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    try {
      child.kill('SIGKILL');
    } catch {
      // ignore
    }
  }

  return {
    status: error ? 'failed' : 'measured',
    binaryPath,
    coldStartMs: listenReadyMs,
    healthReadyMs,
    rssMb,
    cleanExitOk,
    shutdownMs,
    exitCode,
    signal: exitSignal,
    healthStatus,
    error,
  };
}

export function probeElectronCli(electronBinAbs) {
  if (!electronBinAbs || !fs.existsSync(electronBinAbs)) {
    return {
      status: 'not_built',
      version: null,
      versionProbeMs: null,
      cleanExitOk: null,
    };
  }
  const start = performance.now();
  const res = spawnSync(electronBinAbs, ['--version'], {
    encoding: 'utf8',
    timeout: 5000,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
  const elapsed = Math.round((performance.now() - start) * 100) / 100;
  return {
    status: res.status === 0 ? 'measured' : 'failed',
    version: (res.stdout || '').trim() || null,
    versionProbeMs: elapsed,
    cleanExitOk: res.status === 0,
  };
}

export function buildComparisonSummary(artifacts, sidecarMetrics) {
  const tauriMb = artifacts.tauri.sizeMb;
  const electronMb = artifacts.electron.totalSizeMb;

  let diskReductionMb = null;
  let diskReductionPct = null;
  let sizeRatio = null;

  if (typeof tauriMb === 'number' && typeof electronMb === 'number' && electronMb > 0 && tauriMb > 0) {
    diskReductionMb = Math.round((electronMb - tauriMb) * 100) / 100;
    diskReductionPct = Math.round(((electronMb - tauriMb) / electronMb) * 10000) / 100;
    sizeRatio = Math.round((electronMb / tauriMb) * 100) / 100;
  }

  return {
    tauriBuilt: artifacts.tauri.status === 'built',
    sidecarBuilt: artifacts.sidecar.status === 'built',
    electronBuilt: artifacts.electron.status === 'built',
    tauriBinaryMb: tauriMb,
    sidecarBinaryMb: artifacts.sidecar.sizeMb,
    electronFootprintMb: electronMb,
    diskReductionMb,
    diskReductionPct,
    sizeRatio,
    sidecarColdStartMs: sidecarMetrics.coldStartMs,
    sidecarHealthReadyMs: sidecarMetrics.healthReadyMs,
    sidecarRssMb: sidecarMetrics.rssMb,
    sidecarCleanExitOk: sidecarMetrics.cleanExitOk,
  };
}

export function formatMarkdownReport(report) {
  const { artifacts, sidecarMetrics, electronProbe, packagingAudit, comparison } = report;
  const fmt = (v, unit = '') => (v === null || v === undefined ? 'N/A (not built)' : `${v}${unit}`);

  const lines = [
    '# WorkspaceX Desktop Verification: Tauri 2 vs Electron',
    '',
    `- **Timestamp**: ${report.generatedAt}`,
    `- **Host**: ${report.host.platform} / ${report.host.arch} (Node ${report.host.nodeVersion})`,
    `- **Packaging Audit**: ${packagingAudit.ok ? 'PASS' : 'FAIL'}`,
    '',
    '## Footprint & Runtime Comparison',
    '',
    '| Metric | Tauri 2 (`apps/desktop-tauri`) | Electron (`apps/desktop`) | Delta / Notes |',
    '| --- | --- | --- | --- |',
    `| Binary / Bundle Status | \`${artifacts.tauri.status}\` | \`${artifacts.electron.status}\` | ${comparison.diskReductionPct !== null ? `Tauri is **${comparison.diskReductionPct}% smaller** (${comparison.sizeRatio}x)` : 'Build both targets for delta'} |`,
    `| On-Disk Footprint | ${fmt(artifacts.tauri.sizeMb, ' MB')} | ${fmt(artifacts.electron.totalSizeMb, ' MB')} | ${comparison.diskReductionMb !== null ? `-${comparison.diskReductionMb} MB` : 'N/A'} |`,
    `| \`workspacex-core\` Sidecar Size | ${fmt(artifacts.sidecar.sizeMb, ' MB')} | N/A | Embedded in Tauri binary & standalone sidecar |`,
    `| Sidecar Cold-Start (listen) | ${fmt(sidecarMetrics.coldStartMs, ' ms')} | ${electronProbe.versionProbeMs !== null ? `${electronProbe.versionProbeMs} ms (--version)` : 'N/A (not built)'} | HTTP \`/_core/health\` ready: ${fmt(sidecarMetrics.healthReadyMs, ' ms')} |`,
    `| Sidecar RSS Memory | ${fmt(sidecarMetrics.rssMb, ' MB')} | N/A (not built) | Sampled via OS process RSS while serving \`/_core/health\` |`,
    `| Clean Exit Reliability | ${sidecarMetrics.cleanExitOk === null ? 'N/A (not built)' : sidecarMetrics.cleanExitOk ? `PASS (exit=${sidecarMetrics.exitCode}, ${sidecarMetrics.shutdownMs} ms)` : `FAIL (exit=${sidecarMetrics.exitCode}, signal=${sidecarMetrics.signal})`} | ${electronProbe.cleanExitOk === null ? 'N/A (not built)' : electronProbe.cleanExitOk ? 'PASS' : 'FAIL'} | SIGINT graceful shutdown |`,
    '',
    '## Packaging & Security Audit',
    '',
    '| Check | Status | Details |',
    '| --- | --- | --- |',
    ...packagingAudit.checks.map(
      (c) => `| \`${c.id}\` | ${c.ok ? 'PASS' : 'FAIL'} | ${c.detail} |`,
    ),
    '',
  ];

  return `${lines.join('\n')}\n`;
}

export async function runVerification(options = {}) {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const timeoutMs = options.timeoutMs ?? 10000;

  const packagingAudit = auditTauriPackaging(repoRoot);
  const artifacts = resolveDesktopArtifacts(repoRoot);
  const sidecarMetrics = await measureSidecarLifecycle(artifacts.sidecar.absolutePath, {
    timeoutMs,
  });
  const electronProbe = probeElectronCli(
    artifacts.electron.binaryPath
      ? path.join(repoRoot, artifacts.electron.binaryPath)
      : null,
  );
  const comparison = buildComparisonSummary(artifacts, sidecarMetrics);

  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    repoRoot,
    host: {
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
      cpus: os.cpus().length,
    },
    packagingAudit,
    artifacts,
    sidecarMetrics,
    electronProbe,
    comparison,
  };

  if (options.jsonPath) {
    const outJson = path.resolve(options.jsonPath);
    fs.mkdirSync(path.dirname(outJson), { recursive: true });
    fs.writeFileSync(outJson, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }

  if (options.markdownPath) {
    const outMd = path.resolve(options.markdownPath);
    fs.mkdirSync(path.dirname(outMd), { recursive: true });
    fs.writeFileSync(outMd, formatMarkdownReport(report), 'utf8');
  }

  return report;
}

export async function runSelfTest() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'workspacex-desktop-verify-selftest-'));
  try {
    // 1. Validate parseArgs
    const parsed = parseArgs(['--json', 'a.json', '--markdown', 'b.md', '--self-test']);
    if (parsed.jsonPath !== 'a.json' || parsed.markdownPath !== 'b.md' || !parsed.selfTest) {
      throw new Error('parseArgs self-test failed');
    }

    // 2. Validate graceful missing-binary handling on empty repo fixture
    fs.mkdirSync(path.join(tmpDir, 'apps/desktop-tauri/src-tauri'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'crates/workspacex-core'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'apps/desktop'), { recursive: true });

    fs.writeFileSync(
      path.join(tmpDir, 'apps/desktop-tauri/src-tauri/tauri.conf.json'),
      JSON.stringify({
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
      }),
    );
    fs.writeFileSync(
      path.join(tmpDir, 'apps/desktop-tauri/package.json'),
      JSON.stringify({
        name: '@repo/desktop-tauri',
        version: '0.3.17',
        scripts: { 'verify:desktop': 'node ../../scripts/verify-desktop-tauri-vs-electron.mjs' },
      }),
    );
    fs.writeFileSync(
      path.join(tmpDir, 'apps/desktop-tauri/src-tauri/Cargo.toml'),
      '[package]\nname = "workspacex-desktop-tauri"\nversion = "0.3.17"\n',
    );
    fs.writeFileSync(
      path.join(tmpDir, 'crates/workspacex-core/Cargo.toml'),
      '[package]\nname = "workspacex-core"\nversion = "0.3.17"\n',
    );
    fs.writeFileSync(
      path.join(tmpDir, 'apps/desktop/electron-builder.yml'),
      'appId: com.workspacex.local\n',
    );

    const jsonOut = path.join(tmpDir, 'out/report.json');
    const mdOut = path.join(tmpDir, 'out/report.md');
    const report = await runVerification({
      repoRoot: tmpDir,
      jsonPath: jsonOut,
      markdownPath: mdOut,
    });

    if (!report.packagingAudit.ok) {
      throw new Error(`packagingAudit self-test failed: ${JSON.stringify(report.packagingAudit)}`);
    }
    if (report.artifacts.tauri.status !== 'not_built' || report.artifacts.electron.status !== 'not_built') {
      throw new Error('graceful not_built status self-test failed');
    }
    if (!fs.existsSync(jsonOut) || !fs.existsSync(mdOut)) {
      throw new Error('report output files self-test failed');
    }

    return { ok: true, checksPassed: 4 };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function printUsage() {
  console.log(`Usage: node scripts/verify-desktop-tauri-vs-electron.mjs [options]

Options:
  --json <path>       Write full JSON verification report to <path>
  --markdown <path>   Write Markdown comparison summary to <path>
  --repo-root <path>  Override repository root directory
  --timeout-ms <ms>   Timeout for sidecar startup probe (default: 10000)
  --self-test         Run built-in self-test against an isolated fixture
  --strict            Fail if either Tauri or sidecar binary is not built
  --help, -h          Show this help message
`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  if (opts.selfTest) {
    const res = await runSelfTest();
    console.log(`[verify-desktop] self-test passed (${res.checksPassed} checks)`);
    return;
  }

  const report = await runVerification(opts);
  console.log(formatMarkdownReport(report));

  if (!report.packagingAudit.ok) {
    console.error('[verify-desktop] ERROR: Tauri packaging/security audit failed.');
    process.exitCode = 1;
    return;
  }

  if (report.sidecarMetrics.status === 'failed') {
    console.error(`[verify-desktop] ERROR: sidecar lifecycle failed: ${report.sidecarMetrics.error}`);
    process.exitCode = 1;
    return;
  }

  if (opts.strict && (!report.comparison.tauriBuilt || !report.comparison.sidecarBuilt)) {
    console.error('[verify-desktop] ERROR: --strict requires built Tauri & workspacex-core release binaries.');
    process.exitCode = 1;
  }
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  main().catch((err) => {
    console.error(`[verify-desktop] fatal error: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
