/**
 * Comprehensive unit & negative-regression test suite for
 * `scripts/verify-wsx-m3-preflight.mjs` (Round 15 — M3-A + G-03 3-Tier Evidence Gate).
 *
 * Pure Node built-ins ONLY (`node:test`, `node:assert/strict`, `node:child_process`,
 * `node:crypto`, `node:fs`, `node:os`, `node:path`, `node:url`).
 * Uses isolated temp directories under `os.tmpdir()` — never touches real `$HOME` data
 * and never probes host network ports (including 11434).
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  MIN_REAL_MODEL_BYTES,
  REQUIRED_MODELS,
} from './verify-wsx-m3-preflight.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCRIPT_PATH = path.join(__dirname, 'verify-wsx-m3-preflight.mjs');

function runPreflightCli(args, extraEnv = {}) {
  const result = spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...process.env, ...extraEnv },
  });
  assert.equal(result.error, undefined, `CLI spawn error: ${result.error}`);
  assert.equal(result.stderr, '', `Unexpected stderr: ${result.stderr}`);
  const report = JSON.parse(result.stdout);
  return { status: result.status, stdout: result.stdout, report };
}

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function writeCandidateRepoFixture(repoRoot, {
  pkgVersion = '0.3.22',
  tauriCargoVersion = '0.3.22',
  tauriConfVersion = '0.3.22',
  coreCargoVersion = '0.3.22',
  academyAudio = 272,
  assetsAudio = 70,
  assetsSamples = 4,
  logoFiles = 5,
  sbplContent = '(version 1)\n(deny default)\n',
} = {}) {
  const tauriPkgDir = path.join(repoRoot, 'apps', 'desktop-tauri');
  const srcTauriDir = path.join(tauriPkgDir, 'src-tauri');
  const tauriScriptsDir = path.join(tauriPkgDir, 'scripts');
  const coreDir = path.join(repoRoot, 'crates', 'workspacex-core');
  const aidtPublicDir = path.join(repoRoot, 'apps', 'aidt-studio', 'public');

  fs.mkdirSync(srcTauriDir, { recursive: true });
  fs.mkdirSync(tauriScriptsDir, { recursive: true });
  fs.mkdirSync(coreDir, { recursive: true });
  fs.mkdirSync(path.join(aidtPublicDir, 'academy-audio'), { recursive: true });
  fs.mkdirSync(path.join(aidtPublicDir, 'assets', 'audio'), { recursive: true });
  fs.mkdirSync(path.join(aidtPublicDir, 'assets', 'samples'), { recursive: true });

  fs.writeFileSync(
    path.join(tauriPkgDir, 'package.json'),
    JSON.stringify({ name: '@repo/desktop-tauri', version: pkgVersion }, null, 2),
  );
  fs.writeFileSync(
    path.join(srcTauriDir, 'Cargo.toml'),
    `[package]\nname = "workspacex-desktop-tauri"\nversion = "${tauriCargoVersion}"\nedition = "2021"\n\n[dependencies]\ntauri = { version = "2", features = [] }\n`,
  );
  fs.writeFileSync(
    path.join(srcTauriDir, 'tauri.conf.json'),
    JSON.stringify({ productName: 'WorkspaceX', version: tauriConfVersion }, null, 2),
  );
  fs.writeFileSync(
    path.join(coreDir, 'Cargo.toml'),
    `[package]\nname = "workspacex-core"\nversion = "${coreCargoVersion}"\nedition = "2021"\n`,
  );

  const sbplPath = path.join(tauriScriptsDir, 'isolated-preview.sb.tmpl');
  fs.writeFileSync(sbplPath, sbplContent, 'utf8');

  for (let i = 0; i < academyAudio; i += 1) {
    fs.writeFileSync(
      path.join(aidtPublicDir, 'academy-audio', `vid-${String(i).padStart(3, '0')}.m4a`),
      `m4a-payload-${i}\n`,
    );
  }
  for (let i = 0; i < assetsAudio; i += 1) {
    fs.writeFileSync(
      path.join(aidtPublicDir, 'assets', 'audio', `voice-${String(i).padStart(3, '0')}.mp3`),
      `audio-payload-${i}\n`,
    );
  }
  for (let i = 0; i < assetsSamples; i += 1) {
    fs.writeFileSync(
      path.join(aidtPublicDir, 'assets', 'samples', `sample-${i}.png`),
      `sample-payload-${i}\n`,
    );
  }
  for (let i = 0; i < logoFiles; i += 1) {
    fs.writeFileSync(
      path.join(aidtPublicDir, 'assets', `logo-${i}.png`),
      `logo-payload-${i}\n`,
    );
  }

  return {
    aidtPublicDir,
    sbplPath,
    sbplSha256: sha256Hex(sbplContent),
  };
}

function buildSeatbeltProofObject(templateSha256, { evidenceKind } = {}) {
  const obj = {
    round: 'RC-13',
    sentinel: 'Team-Sec-SeatbeltDynamicSentinel',
    host: { kernel: 'Darwin 25.5.0' },
    template: {
      relativePath: 'apps/desktop-tauri/scripts/isolated-preview.sb.tmpl',
      sha256: templateSha256,
    },
    safetyBoundaries: {
      realUserHomeTouched: false,
      guiAppLaunched: false,
      unsandboxedPort11434Probed: false,
      tempDirCleanedUp: true,
    },
    summary: {
      totalProbes: 6,
      passedProbes: 6,
      allPassed: true,
    },
    probes: [
      { id: 1, name: 'fake_home_read_denied', type: 'negative', exitCode: 1, errno: 1, errname: 'EPERM', assertionPassed: true },
      { id: 2, name: 'fake_home_write_denied', type: 'negative', exitCode: 1, errno: 1, errname: 'EPERM', fileExistsOnDisk: false, assertionPassed: true },
      { id: 3, name: 'unallowlisted_loopback_port_denied', type: 'negative', port: 55028, exitCode: 1, errno: 1, errname: 'EPERM', rogueAcceptedConnections: 0, assertionPassed: true },
      { id: 4, name: 'host_default_ollama_11434_kernel_eperm', type: 'negative', port: 11434, exitCode: 1, errno: 1, errname: 'EPERM', assertionPassed: true },
      { id: 5, name: 'isolated_data_dir_rw_allowed', type: 'positive', exitCode: 0, assertionPassed: true },
      { id: 6, name: 'allowlisted_core_gateway_loopback_allowed', type: 'positive', port: 55027, exitCode: 0, httpStatus: 200, serverHits: 1, assertionPassed: true },
    ],
  };
  if (evidenceKind !== undefined) {
    obj.evidenceKind = evidenceKind;
  }
  return obj;
}

function populateModelsDir(modelsDir, {
  bytesPerModel = 64,
  sanitizeColons = false,
} = {}) {
  for (const modelId of REQUIRED_MODELS) {
    const dirName = sanitizeColons ? modelId.replace(/:/g, '_') : modelId;
    const dir = path.join(modelsDir, dirName);
    fs.mkdirSync(dir, { recursive: true });
    const header = Buffer.from(`wsx-v0322-weight:${modelId}:`, 'utf8');
    const payload = Buffer.alloc(Math.max(bytesPerModel, header.length), 0x5a);
    header.copy(payload, 0);
    const weightName = 'model.safetensors';
    fs.writeFileSync(path.join(dir, weightName), payload);
    fs.writeFileSync(
      path.join(dir, '.complete.json'),
      JSON.stringify(
        {
          modelId,
          completed: true,
          files: [
            {
              path: weightName,
              sizeBytes: payload.length,
              sha256: sha256Hex(payload),
            },
          ],
        },
        null,
        2,
      ),
    );
  }
}

function createFixture(t, {
  evidenceKind = 'synthetic-fixture',
  weightBytes = 64,
  sanitizeColons = false,
  repoOptions = {},
} = {}) {
  const root = makeTempDir(t, 'wsx-r15-m3-');
  const repoRoot = path.join(root, 'candidate-repo');
  const dataDir = path.join(root, 'isolated-data-dir');
  const modelsDir = path.join(root, 'isolated-models-dir');
  const thinClientDir = path.join(root, 'thin-client-resources');
  const artifactsDir = path.join(root, 'compiled-artifacts');
  const proofsDir = path.join(root, 'proofs');

  for (const d of [repoRoot, dataDir, modelsDir, thinClientDir, artifactsDir, proofsDir]) {
    fs.mkdirSync(d, { recursive: true });
  }

  const repoMeta = writeCandidateRepoFixture(repoRoot, repoOptions);
  populateModelsDir(modelsDir, { bytesPerModel: weightBytes, sanitizeColons });

  fs.writeFileSync(
    path.join(thinClientDir, 'bundle-manifest.json'),
    JSON.stringify({ app: 'WorkspaceX', version: '0.3.22', bundledWeights: 0 }),
  );

  const desktopBin = path.join(artifactsDir, 'workspacex-desktop-tauri');
  const coreBin = path.join(artifactsDir, 'workspacex-core');
  const aidtBin = path.join(artifactsDir, 'aidt-engine');
  fs.writeFileSync(desktopBin, 'compiled-mach-o-desktop-0.3.22-binary\n');
  fs.writeFileSync(coreBin, 'compiled-mach-o-core-0.3.22-binary\n');
  fs.writeFileSync(aidtBin, 'compiled-mach-o-aidt-2.2.83-binary\n');

  const desktopSha256 = sha256Hex(fs.readFileSync(desktopBin));
  const coreSha256 = sha256Hex(fs.readFileSync(coreBin));
  const aidtSha256 = sha256Hex(fs.readFileSync(aidtBin));

  const tier1ProofPath = path.join(proofsDir, 'tier1-browser-synthetic.json');
  fs.writeFileSync(
    tier1ProofPath,
    JSON.stringify({
      verdict: 'PROVEN',
      headlessChrome: true,
      rustCore: true,
      syntheticMockAsrLlm: true,
    }),
  );

  const thinClientReceiptPath = path.join(proofsDir, 'thin-client-receipt.json');
  fs.writeFileSync(
    thinClientReceiptPath,
    JSON.stringify({
      ok: true,
      evidenceKind,
      dir: thinClientDir,
      maxMb: 600,
      maxSingleBlobMb: 30,
      totalBytes: 256,
      fileCount: 1,
      violations: [],
    }),
  );

  const seatbeltProofPath = path.join(proofsDir, 'seatbelt-kernel-proof.json');
  fs.writeFileSync(
    seatbeltProofPath,
    JSON.stringify(buildSeatbeltProofObject(repoMeta.sbplSha256, { evidenceKind }), null, 2),
  );

  const livePostgresProofPath = path.join(proofsDir, 'live-postgres-proof.json');
  fs.writeFileSync(
    livePostgresProofPath,
    JSON.stringify({
      verdict: 'PROVEN',
      evidenceKind,
      engine: 'postgresql',
      postgresServerVersion: '16.4',
      migrationSha256: sha256Hex('20261215_local_sync_aidt_workshops.sql'),
      rlsCrossTenantBlocked: true,
    }),
  );

  const platformRuntimeProofPath = path.join(proofsDir, 'platform-runtime-proof.json');
  fs.writeFileSync(
    platformRuntimeProofPath,
    JSON.stringify({
      verdict: 'PROVEN',
      evidenceKind,
      hostPlatform: process.platform,
      desktopArtifactSha256: desktopSha256,
      simulatedInferenceCount: 0,
      verifiedModels: [...REQUIRED_MODELS],
    }),
  );

  const windowsHostProofPath = path.join(proofsDir, 'windows-host-proof.json');
  fs.writeFileSync(
    windowsHostProofPath,
    JSON.stringify({
      verdict: 'PROVEN',
      evidenceKind,
      osPlatform: 'win32',
      artifactSha256: sha256Hex('WorkspaceX-Setup-0.3.22-x64.exe'),
    }),
  );

  function buildArgs(overrides = {}) {
    const map = new Map([
      ['--repo-root', repoRoot],
      ['--runtime-harness', 'tauri-desktop'],
      ['--tier1-proof', tier1ProofPath],
      ['--data-dir', dataDir],
      ['--desktop-artifact', desktopBin],
      ['--desktop-sha256', desktopSha256],
      ['--core-artifact', coreBin],
      ['--core-sha256', coreSha256],
      ['--aidt-artifact', aidtBin],
      ['--aidt-sha256', aidtSha256],
      ['--aidt-public-dir', repoMeta.aidtPublicDir],
      ['--thin-client-receipt', thinClientReceiptPath],
      ['--thin-client-resources-dir', thinClientDir],
      ['--seatbelt-proof', seatbeltProofPath],
      ['--models-dir', modelsDir],
      ['--live-postgres-proof', livePostgresProofPath],
      ['--platform-runtime-proof', platformRuntimeProofPath],
      ['--windows-host-proof', windowsHostProofPath],
    ]);
    for (const [k, v] of Object.entries(overrides)) {
      if (v === undefined) map.delete(k);
      else map.set(k, v);
    }
    const args = ['--json'];
    for (const [k, v] of map.entries()) {
      args.push(k, v);
    }
    return args;
  }

  return {
    root,
    repoRoot,
    repoMeta,
    dataDir,
    modelsDir,
    thinClientDir,
    desktopBin,
    desktopSha256,
    coreBin,
    coreSha256,
    aidtBin,
    aidtSha256,
    tier1ProofPath,
    thinClientReceiptPath,
    seatbeltProofPath,
    livePostgresProofPath,
    platformRuntimeProofPath,
    windowsHostProofPath,
    buildArgs,
  };
}

test('P2: unknown, spoofed-boolean, duplicate, missing-value, and positional CLI options fail closed with exit 2', (t) => {
  const fx = createFixture(t);

  const badArgVectors = [
    [...fx.buildArgs(), '--assume-windows'],
    [...fx.buildArgs(), '--assume-windows=true'],
    [...fx.buildArgs(), '--gui-isolated=true'],
    [...fx.buildArgs(), '--gui-isolated'],
    [...fx.buildArgs(), '--has-gui-isolation-proof', '1'],
    [...fx.buildArgs(), '--has-live-postgres', '1'],
    [...fx.buildArgs(), '--platform', 'win32'],
    [...fx.buildArgs(), '--allow-cross-platform', '1'],
    [...fx.buildArgs(), '--unknown-option', 'abc'],
    ['--models-dir'],
    ['--models-dir', '--json'],
    ['--models-dir='],
    [...fx.buildArgs(), '--json'], // duplicate --json
    [...fx.buildArgs(), '--gui-isolation-proof', fx.seatbeltProofPath], // duplicate alias of --seatbelt-proof
    [...fx.buildArgs(), '--json=true'],
    [...fx.buildArgs(), '--allow-synthetic-verdict=1'],
    [...fx.buildArgs(), '-v'],
    [...fx.buildArgs(), 'positional-token'],
  ];

  for (const args of badArgVectors) {
    const { status, stdout, report } = runPreflightCli(args);
    assert.equal(status, 2, `Expected exit 2 for CLI args: ${args.join(' ')}`);
    assert.equal(report.verdict, 'BLOCKED');
    assert.deepEqual(report.blockers, ['BLOCKED_INVALID_CLI_ARGS']);
    assert.ok(Array.isArray(report.blockingReasons) && report.blockingReasons.length > 0);
    assert.equal(report.blockingReasons[0].code, 'BLOCKED_INVALID_CLI_ARGS');
    assert.equal(stdout.includes('READY_FOR_REAL_E2E'), false);
  }
});

test('G-03 Tier 1: tier1_browser_synthetic READY never promotes to Tier 2, Tier 3, or READY_FOR_REAL_E2E', (t) => {
  const fx = createFixture(t);

  const { status, stdout, report } = runPreflightCli([
    '--json',
    '--repo-root',
    fx.repoRoot,
    '--runtime-harness',
    'standalone-core-chrome',
    '--tier1-proof',
    fx.tier1ProofPath,
  ]);

  assert.equal(status, 2);
  assert.equal(report.verdict, 'BLOCKED');
  assert.equal(stdout.includes('READY_FOR_REAL_E2E'), false);

  assert.equal(report.tiers.tier1_browser_synthetic.status, 'READY');
  assert.equal(report.tiers.tier1_browser_synthetic.notRealDesktopE2E, true);
  assert.equal(report.tiers.tier1_browser_synthetic.notReal8ModelE2E, true);
  assert.equal(report.tiers.tier1_browser_synthetic.promotableToTier2, false);
  assert.equal(report.tiers.tier1_browser_synthetic.promotableToTier3, false);

  assert.equal(report.tiers.tier2_isolated_desktop_candidate.status, 'BLOCKED');
  assert.ok(report.tiers.tier2_isolated_desktop_candidate.blockers.includes('BLOCKED_NON_DESKTOP_HARNESS'));
  assert.equal(report.tiers.tier3_real_full_8model_e2e.status, 'BLOCKED');
});

test('G-03 Tier 2 vs Tier 3: Tier 2 can be READY while Tier 3 and overall verdict remain BLOCKED without 8 model weights', (t) => {
  const fx = createFixture(t, { evidenceKind: 'real-host' });

  const { status, stdout, report } = runPreflightCli(
    fx.buildArgs({
      '--models-dir': undefined,
      '--live-postgres-proof': undefined,
      '--platform-runtime-proof': undefined,
      '--windows-host-proof': undefined,
    }),
  );

  assert.equal(status, 2);
  assert.equal(report.verdict, 'BLOCKED');
  assert.equal(stdout.includes('READY_FOR_REAL_E2E'), false);

  assert.equal(report.tiers.tier2_isolated_desktop_candidate.status, 'READY');
  assert.equal(report.tiers.tier2_isolated_desktop_candidate.pass, true);
  assert.equal(report.tiers.tier2_isolated_desktop_candidate.verified_version, '0.3.22');
  assert.equal(report.tiers.tier2_isolated_desktop_candidate.aidt_assets_total, 351);
  assert.equal(report.tiers.tier2_isolated_desktop_candidate.seatbelt_kernel_proof_verified, true);
  assert.equal(
    report.tiers.tier2_isolated_desktop_candidate.isolated_data_dir_canonical,
    fs.realpathSync(fx.dataDir),
  );

  assert.equal(report.tiers.tier3_real_full_8model_e2e.status, 'BLOCKED');
  assert.ok(report.blockers.includes('BLOCKED_MODELS_DIR_MISSING'));
  assert.ok(report.blockers.includes('BLOCKED_MISSING_WEIGHTS'));
  assert.ok(report.blockers.includes('BLOCKED_NO_LIVE_PG'));
  assert.ok(report.blockers.includes('BLOCKED_PLATFORM_RUNTIME_UNPROVEN'));
});

test('G-03 Version Parity: rejects stale hardcoded 0.3.19, dirty/preview tags, and cross-manifest version drift', (t) => {
  // 1. Even if ALL manifests agree on stale "0.3.19", it MUST fail closed!
  const fxStale = createFixture(t, {
    repoOptions: {
      pkgVersion: '0.3.19',
      tauriCargoVersion: '0.3.19',
      tauriConfVersion: '0.3.19',
      coreCargoVersion: '0.3.19',
    },
  });
  const staleRes = runPreflightCli([...fxStale.buildArgs(), '--allow-synthetic-verdict']);
  assert.equal(staleRes.status, 2);
  assert.equal(staleRes.report.verdict, 'BLOCKED');
  assert.ok(staleRes.report.blockers.includes('BLOCKED_STALE_VERSION_0_3_19'));
  assert.ok(staleRes.report.blockers.includes('BLOCKED_VERSION_PARITY_MISMATCH'));

  // 2. Single-manifest drift (tauri.conf.json = 0.3.21 vs 0.3.22 elsewhere)
  const fxDrift = createFixture(t, {
    repoOptions: { tauriConfVersion: '0.3.21' },
  });
  const driftRes = runPreflightCli([...fxDrift.buildArgs(), '--allow-synthetic-verdict']);
  assert.equal(driftRes.status, 2);
  assert.ok(driftRes.report.blockers.includes('BLOCKED_VERSION_PARITY_MISMATCH'));

  // 3. Stale or dirty runtime --backend-version
  const fxDirty = createFixture(t);
  const dirtyRes = runPreflightCli([
    ...fxDirty.buildArgs({ '--backend-version': '0.3.22-dirty' }),
    '--allow-synthetic-verdict',
  ]);
  assert.equal(dirtyRes.status, 2);
  assert.ok(dirtyRes.report.blockers.includes('BLOCKED_STALE_OR_DIRTY_PREVIEW_BUILD'));
});

test('G-03 Artifacts & Seatbelt Kernel Proof: enforces desktop/core/aidt SHA-256 bindings and 6-probe EPERM sentinel proof', (t) => {
  // 1. Missing core artifact -> BLOCKED_CORE_ARTIFACT_MISSING
  const fxMissingCore = createFixture(t);
  const missingCoreRes = runPreflightCli([
    ...fxMissingCore.buildArgs({ '--core-artifact': undefined }),
    '--allow-synthetic-verdict',
  ]);
  assert.equal(missingCoreRes.status, 2);
  assert.ok(missingCoreRes.report.blockers.includes('BLOCKED_CORE_ARTIFACT_MISSING'));

  // 2. 1-byte tampered aidt-engine binary -> BLOCKED_ARTIFACT_SHA256_MISMATCH
  const fxTamperedAidt = createFixture(t);
  fs.appendFileSync(fxTamperedAidt.aidtBin, 'x');
  const tamperedAidtRes = runPreflightCli([
    ...fxTamperedAidt.buildArgs(),
    '--allow-synthetic-verdict',
  ]);
  assert.equal(tamperedAidtRes.status, 2);
  assert.ok(tamperedAidtRes.report.blockers.includes('BLOCKED_ARTIFACT_SHA256_MISMATCH'));

  // 3. Seatbelt proof fails when SBPL template on disk changes by 1 byte
  const fxSbplDrift = createFixture(t);
  fs.appendFileSync(fxSbplDrift.repoMeta.sbplPath, '\n; drift\n');
  const sbplDriftRes = runPreflightCli([
    ...fxSbplDrift.buildArgs(),
    '--allow-synthetic-verdict',
  ]);
  assert.equal(sbplDriftRes.status, 2);
  assert.ok(sbplDriftRes.report.blockers.includes('BLOCKED_SEATBELT_KERNEL_PROOF_UNPROVEN'));

  // 4. Seatbelt proof fails when port 11434 probe did not return kernel EPERM (errno=1)
  const fxBadProbe = createFixture(t);
  const badProof = buildSeatbeltProofObject(fxBadProbe.repoMeta.sbplSha256, {
    evidenceKind: 'synthetic-fixture',
  });
  badProof.probes[3].errno = 61; // ECONNREFUSED instead of kernel EPERM (1)
  badProof.probes[3].errname = 'ECONNREFUSED';
  fs.writeFileSync(fxBadProbe.seatbeltProofPath, JSON.stringify(badProof));
  const badProbeRes = runPreflightCli([
    ...fxBadProbe.buildArgs(),
    '--allow-synthetic-verdict',
  ]);
  assert.equal(badProbeRes.status, 2);
  assert.ok(badProbeRes.report.blockers.includes('BLOCKED_SEATBELT_KERNEL_PROOF_UNPROVEN'));
});

test('G-03 AIDT Assets & Thin-Client Gate: rejects 0-byte assets, < 351 files, invalid receipts, and disguised GGUF blobs', (t) => {
  // 1. 0-byte AIDT asset file
  const fxZero = createFixture(t);
  fs.writeFileSync(path.join(fxZero.repoMeta.aidtPublicDir, 'academy-audio', 'vid-000.m4a'), '');
  const zeroRes = runPreflightCli([...fxZero.buildArgs(), '--allow-synthetic-verdict']);
  assert.equal(zeroRes.status, 2);
  assert.ok(zeroRes.report.blockers.includes('BLOCKED_EMPTY_OR_SYMLINK_ASSET'));
  assert.ok(zeroRes.report.blockers.includes('BLOCKED_MISSING_AIDT_ASSETS'));

  // 2. Thin-client receipt reporting a violation
  const fxBadThin = createFixture(t);
  fs.writeFileSync(
    fxBadThin.thinClientReceiptPath,
    JSON.stringify({
      ok: false,
      evidenceKind: 'synthetic-fixture',
      totalBytes: 1024,
      fileCount: 1,
      violations: [{ type: 'forbidden_magic_gguf', path: 'disguised.bin' }],
    }),
  );
  const badThinRes = runPreflightCli([...fxBadThin.buildArgs(), '--allow-synthetic-verdict']);
  assert.equal(badThinRes.status, 2);
  assert.ok(badThinRes.report.blockers.includes('BLOCKED_THIN_CLIENT_GATE_UNPROVEN'));

  // 3. Extensionless disguised GGUF magic header inside --thin-client-resources-dir
  const fxDisguised = createFixture(t);
  fs.writeFileSync(
    path.join(fxDisguised.thinClientDir, 'sneaky-blob-no-ext'),
    Buffer.from([0x47, 0x47, 0x55, 0x46, 0x03, 0x00, 0x00, 0x00]),
  );
  const disguisedRes = runPreflightCli([...fxDisguised.buildArgs(), '--allow-synthetic-verdict']);
  assert.equal(disguisedRes.status, 2);
  assert.ok(disguisedRes.report.blockers.includes('BLOCKED_FORBIDDEN_WEIGHT_IN_THIN_CLIENT'));
});

test('P1 Symlink & HOME Boundary: canonicalizes isolated roots and rejects lexical, parent-symlink, and child-symlink escapes into real $HOME', (t) => {
  const fx = createFixture(t);
  const realHome = os.homedir();
  const inHomeTarget = path.join(realHome, '.wsx-r15-never-touch');

  const homeFlagChecks = [
    ['--data-dir', 'BLOCKED_DATA_DIR_IN_HOME'],
    ['--models-dir', 'BLOCKED_MODELS_DIR_IN_HOME'],
    ['--aidt-public-dir', 'BLOCKED_AIDT_DIR_IN_HOME'],
    ['--thin-client-resources-dir', 'BLOCKED_THIN_CLIENT_DIR_IN_HOME'],
    ['--thin-client-receipt', 'BLOCKED_THIN_CLIENT_RECEIPT_IN_HOME'],
    ['--desktop-artifact', 'BLOCKED_ARTIFACT_PATH_IN_HOME'],
    ['--seatbelt-proof', 'BLOCKED_SEATBELT_PROOF_IN_HOME'],
    ['--live-postgres-proof', 'BLOCKED_LIVE_PG_PROOF_IN_HOME'],
    ['--platform-runtime-proof', 'BLOCKED_PLATFORM_PROOF_IN_HOME'],
    ['--windows-host-proof', 'BLOCKED_WINDOWS_HOST_PROOF_IN_HOME'],
  ];

  for (const [flag, expectedCode] of homeFlagChecks) {
    const res = runPreflightCli([
      ...fx.buildArgs({ [flag]: inHomeTarget }),
      '--allow-synthetic-verdict',
    ]);
    assert.equal(res.status, 2, `Expected exit 2 for ${flag} in $HOME`);
    assert.ok(res.report.blockers.includes('BLOCKED_HOME_BOUNDARY_VIOLATION'));
    assert.ok(
      res.report.blockers.includes(expectedCode),
      `Expected ${expectedCode} for ${flag}, got ${JSON.stringify(res.report.blockers)}`,
    );
  }

  // Parent symlink in tmpdir resolving inside real $HOME
  const parentSym = path.join(fx.root, 'sym-to-real-home');
  fs.symlinkSync(realHome, parentSym);
  const parentSymRes = runPreflightCli([
    ...fx.buildArgs({ '--data-dir': path.join(parentSym, '.wsx-r15-never-touch') }),
    '--allow-synthetic-verdict',
  ]);
  assert.equal(parentSymRes.status, 2);
  assert.ok(parentSymRes.report.blockers.includes('BLOCKED_HOME_BOUNDARY_VIOLATION'));
  assert.ok(parentSymRes.report.blockers.includes('BLOCKED_DATA_DIR_IN_HOME'));

  // Child symlink inside isolated --data-dir pointing to a dangling path inside real $HOME
  const fxChildSym = createFixture(t);
  const nestedDir = path.join(fxChildSym.dataDir, 'nested');
  fs.mkdirSync(nestedDir, { recursive: true });
  fs.symlinkSync(
    path.join(realHome, '.wsx-dangling-home-escape'),
    path.join(nestedDir, 'home-link'),
  );
  const childSymRes = runPreflightCli([
    ...fxChildSym.buildArgs(),
    '--allow-synthetic-verdict',
  ]);
  assert.equal(childSymRes.status, 2);
  assert.ok(childSymRes.report.blockers.includes('BLOCKED_HOME_BOUNDARY_VIOLATION'));
  assert.ok(childSymRes.report.blockers.includes('BLOCKED_DATA_DIR_IN_HOME'));
  assert.ok(childSymRes.report.blockers.includes('BLOCKED_SYMLINK_ESCAPE'));

  // /Users/<USER> environment variable boundary check
  const userEnvRes = runPreflightCli(
    [
      ...fx.buildArgs({ '--data-dir': '/Users/wsx-r15-synthetic-user/isolated-data' }),
      '--allow-synthetic-verdict',
    ],
    { USER: 'wsx-r15-synthetic-user' },
  );
  assert.equal(userEnvRes.status, 2);
  assert.ok(userEnvRes.report.blockers.includes('BLOCKED_HOME_BOUNDARY_VIOLATION'));
});

test('P0/P1 Tier 3 Model Weights: rejects tampered bytes, .part partial downloads, path traversal, symlinks, and sub-1MiB weights in real-host mode', (t) => {
  // 1. 1-byte tampered model weight -> BLOCKED_WEIGHT_SHA256_MISMATCH
  const fxTampered = createFixture(t);
  const w0 = path.join(fxTampered.modelsDir, REQUIRED_MODELS[0], 'model.safetensors');
  const buf = Buffer.from(fs.readFileSync(w0));
  buf[buf.length - 1] ^= 0xff;
  fs.writeFileSync(w0, buf);
  const tamperedRes = runPreflightCli([...fxTampered.buildArgs(), '--allow-synthetic-verdict']);
  assert.equal(tamperedRes.status, 2);
  assert.equal(tamperedRes.report.gates.eight_model_weights.ready, 7);
  assert.ok(tamperedRes.report.blockers.includes('BLOCKED_WEIGHT_SHA256_MISMATCH'));

  // 2. Leftover .part incomplete download file -> BLOCKED_MISSING_WEIGHTS
  const fxPart = createFixture(t);
  fs.writeFileSync(
    path.join(fxPart.modelsDir, REQUIRED_MODELS[2], 'model.safetensors.part'),
    'incomplete',
  );
  const partRes = runPreflightCli([...fxPart.buildArgs(), '--allow-synthetic-verdict']);
  assert.equal(partRes.status, 2);
  assert.equal(partRes.report.gates.eight_model_weights.ready, 7);
  assert.ok(partRes.report.blockers.includes('BLOCKED_MISSING_WEIGHTS'));

  // 3. Path traversal `../` in .complete.json -> BLOCKED_SYMLINK_ESCAPE
  const fxTraversal = createFixture(t);
  fs.writeFileSync(
    path.join(fxTraversal.modelsDir, REQUIRED_MODELS[3], '.complete.json'),
    JSON.stringify({
      modelId: REQUIRED_MODELS[3],
      files: [{ path: '../u2netp/model.safetensors', sizeBytes: 64, sha256: 'a'.repeat(64) }],
    }),
  );
  const travRes = runPreflightCli([...fxTraversal.buildArgs(), '--allow-synthetic-verdict']);
  assert.equal(travRes.status, 2);
  assert.ok(travRes.report.blockers.includes('BLOCKED_SYMLINK_ESCAPE'));

  // 4. Tiny 64-byte weights spoofing evidenceKind: "real-host" MUST fail closed below 1 MiB floor!
  const fxTinySpoof = createFixture(t, { evidenceKind: 'real-host', weightBytes: 64 });
  const tinySpoofRes = runPreflightCli(fxTinySpoof.buildArgs());
  assert.equal(tinySpoofRes.status, 2);
  assert.equal(tinySpoofRes.report.verdict, 'BLOCKED');
  assert.ok(tinySpoofRes.report.blockers.includes('BLOCKED_WEIGHT_BELOW_REAL_FLOOR'));
  assert.equal(tinySpoofRes.stdout.includes('READY_FOR_REAL_E2E'), false);
});

test('P0 Verdict Separation: synthetic fixtures block by default, emit SYNTHETIC_GATE_VERIFIED_NOT_REAL_E2E only with --allow-synthetic-verdict, and READY_FOR_REAL_E2E requires full real-host Tier 3 evidence', (t) => {
  // 1. Complete synthetic fixture WITHOUT --allow-synthetic-verdict -> BLOCKED (exit 2)
  const fxSynth = createFixture(t, { evidenceKind: 'synthetic-fixture', sanitizeColons: true });
  const blockedSynth = runPreflightCli(fxSynth.buildArgs());
  assert.equal(blockedSynth.status, 2);
  assert.equal(blockedSynth.report.verdict, 'BLOCKED');
  assert.ok(blockedSynth.report.blockers.includes('BLOCKED_SYNTHETIC_EVIDENCE_NOT_REAL_E2E'));
  assert.equal(blockedSynth.stdout.includes('READY_FOR_REAL_E2E'), false);

  // 2. Complete synthetic fixture WITH --synthetic-fixture-mode --allow-synthetic-verdict
  const allowedSynth = runPreflightCli([
    ...fxSynth.buildArgs(),
    '--synthetic-fixture-mode',
    '--allow-synthetic-verdict',
  ]);
  assert.equal(allowedSynth.status, 0);
  assert.equal(allowedSynth.report.verdict, 'SYNTHETIC_GATE_VERIFIED_NOT_REAL_E2E');
  assert.equal(allowedSynth.report.tiers.tier2_isolated_desktop_candidate.status, 'SYNTHETIC_VERIFIED');
  assert.equal(allowedSynth.report.tiers.tier3_real_full_8model_e2e.status, 'SYNTHETIC_VERIFIED');
  assert.equal(allowedSynth.stdout.includes('READY_FOR_REAL_E2E'), false);

  // 3. Mock PostgreSQL engine ("pglite") or simulatedInferenceCount > 0 blocks real-host Tier 3
  const fxMockPg = createFixture(t, {
    evidenceKind: 'real-host',
    weightBytes: MIN_REAL_MODEL_BYTES,
  });
  fs.writeFileSync(
    fxMockPg.livePostgresProofPath,
    JSON.stringify({
      verdict: 'PROVEN',
      evidenceKind: 'real-host',
      engine: 'pglite',
      migrationSha256: 'b'.repeat(64),
      rlsCrossTenantBlocked: true,
    }),
  );
  const mockPgRes = runPreflightCli(fxMockPg.buildArgs());
  assert.equal(mockPgRes.status, 2);
  assert.equal(mockPgRes.report.verdict, 'BLOCKED');
  assert.ok(mockPgRes.report.blockers.includes('BLOCKED_NO_LIVE_PG'));

  // 4. Full real-host cryptographic & on-disk evidence across all 3 tiers -> READY_FOR_REAL_E2E
  const fxReal = createFixture(t, {
    evidenceKind: 'real-host',
    weightBytes: MIN_REAL_MODEL_BYTES,
  });
  const realRes = runPreflightCli(fxReal.buildArgs());
  assert.equal(realRes.status, 0);
  assert.equal(realRes.report.verdict, 'READY_FOR_REAL_E2E');
  assert.equal(realRes.report.synthetic_evidence, false);
  assert.deepEqual(realRes.report.blockingReasons, []);
  assert.deepEqual(realRes.report.blockers, []);
  assert.equal(realRes.report.tiers.tier1_browser_synthetic.status, 'READY');
  assert.equal(realRes.report.tiers.tier2_isolated_desktop_candidate.status, 'READY');
  assert.equal(realRes.report.tiers.tier3_real_full_8model_e2e.status, 'READY');
  assert.equal(realRes.report.tiers.tier3_real_full_8model_e2e.models_ready, '8/8');
});
