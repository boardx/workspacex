#!/usr/bin/env node
/**
 * WorkspaceX M3 Evidence-Bound Preflight & 3-Tier Acceptance Gate CLI (v3 / G-03).
 *
 * Pure Node built-ins only (`node:crypto`, `node:fs`, `node:os`, `node:path`, `node:url`).
 * Strictly read-only: never opens network sockets, never probes host port 11434,
 * never spawns GUI apps, and never touches real user `$HOME` data.
 *
 * 3-Tier Evidence Separation (`G-03`):
 *   - `tier1_browser_synthetic`: Headless Chrome / Rust Core + synthetic mock ASR/LLM.
 *     NEVER promoted to desktop GUI or real 8-model E2E.
 *   - `tier2_isolated_desktop_candidate`: Real compiled desktop/core/aidt binary SHA-256
 *     bindings, `0.3.24` version parity across `package.json` / `Cargo.toml` /
 *     `tauri.conf.json` (rejecting stale `"0.3.19"`), non-empty AIDT embedded assets
 *     (`>= 351` files, `0` empty files, `0` symlinks), verified thin-client gate receipt,
 *     canonicalized (`fs.realpathSync`) isolated `data_dir` outside real `$HOME`, and
 *     Darwin `sandbox-exec` kernel Seatbelt sentinel proof JSON.
 *   - `tier3_real_full_8model_e2e`: Tier 2 READY + on-disk SHA-256 & byte-size verification
 *     of all 8 v0.3.24 local model weights (`>= 1 MiB` real floor each) + live PostgreSQL
 *     RLS proof + platform/Windows host runtime proofs.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_CANONICAL_REPO_ROOT = (() => {
  try { return fs.realpathSync(DEFAULT_REPO_ROOT); } catch { return DEFAULT_REPO_ROOT; }
})();

export const EXPECTED_DEFAULT_VERSION = '0.3.24';
export const FORBIDDEN_STALE_VERSION = '0.3.19';
export const MIN_REAL_MODEL_BYTES = 1024 * 1024;

export const REQUIRED_MODELS = Object.freeze([
  'qwen3.5:4b', 'qwen3-embedding:0.6b', 'qwen3-asr-0.6b-int8', 'pp-ocrv5-mobile',
  'u2netp', 'flux2-klein-4b', 'qwen3-tts-0.6b-customvoice', 'depth-anything-v2-small',
]);

export const AIDT_ASSET_THRESHOLDS = Object.freeze({
  total_files: 351, academy_audio_m4a: 272, assets_audio: 70, assets_samples: 4,
});

export const ALLOWED_RUNTIME_HARNESSES = Object.freeze([
  'standalone-core-chrome', 'tauri-desktop', 'electron-desktop',
]);
export const DESKTOP_RUNTIME_HARNESSES = Object.freeze(['tauri-desktop', 'electron-desktop']);
export const ALLOWED_EVIDENCE_KINDS = Object.freeze(['real-host', 'synthetic-fixture']);
export const FORBIDDEN_THIN_CLIENT_WEIGHT_EXTS = Object.freeze([
  '.gguf', '.onnx', '.safetensors', '.ckpt', '.pt', '.pth', '.mlmodelc',
]);
export const REQUIRED_SEATBELT_PROBES = Object.freeze([
  'fake_home_read_denied', 'fake_home_write_denied', 'unallowlisted_loopback_port_denied',
  'host_default_ollama_11434_kernel_eperm', 'isolated_data_dir_rw_allowed',
  'allowlisted_core_gateway_loopback_allowed',
]);

const SHA256_HEX_RE = /^[0-9a-fA-F]{64}$/;
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;
const DIRTY_OR_PREVIEW_RE = /(?:dirty|preview)/i;
const SAFE_USERNAME_RE = /^[A-Za-z0-9._-]+$/;
const HASH_CHUNK_BYTES = 1024 * 1024;

const VALUE_FLAGS = new Map([
  ['--repo-root', 'repoRoot'], ['--expected-version', 'expectedVersion'],
  ['--runtime-harness', 'runtimeHarness'], ['--tier1-proof', 'tier1Proof'],
  ['--data-dir', 'dataDir'], ['--desktop-artifact', 'desktopArtifact'],
  ['--artifact-path', 'desktopArtifact'], ['--desktop-sha256', 'desktopSha256'],
  ['--artifact-sha256', 'desktopSha256'], ['--core-artifact', 'coreArtifact'],
  ['--core-sha256', 'coreSha256'], ['--aidt-artifact', 'aidtArtifact'],
  ['--aidt-sha256', 'aidtSha256'], ['--artifact-manifest', 'artifactManifest'],
  ['--aidt-public-dir', 'aidtPublicDir'], ['--thin-client-receipt', 'thinClientReceipt'],
  ['--thin-client-resources-dir', 'thinClientResourcesDir'], ['--seatbelt-proof', 'seatbeltProof'],
  ['--gui-isolation-proof', 'seatbeltProof'], ['--seatbelt-template', 'seatbeltTemplate'],
  ['--models-dir', 'modelsDir'], ['--live-postgres-proof', 'livePostgresProof'],
  ['--platform-runtime-proof', 'platformRuntimeProof'], ['--windows-host-proof', 'windowsHostProof'],
  ['--build-version', 'buildVersion'], ['--backend-version', 'backendVersion'],
]);

const BOOLEAN_FLAGS = new Map([
  ['--json', 'json'],
  ['--synthetic-fixture-mode', 'syntheticFixtureMode'],
  ['--allow-synthetic-verdict', 'allowSyntheticVerdict'],
]);

export function getRealHomeDirs() {
  const candidates = new Set();
  const rawList = [os.homedir(), process.env.HOME, process.env.USERPROFILE];
  for (const envUser of [process.env.USER, process.env.LOGNAME]) {
    if (typeof envUser === 'string' && SAFE_USERNAME_RE.test(envUser.trim())) {
      rawList.push(path.join('/Users', envUser.trim()));
    }
  }
  for (const raw of rawList) {
    if (typeof raw === 'string' && raw.trim().length > 0) {
      const resolved = path.resolve(raw);
      candidates.add(resolved);
      try { candidates.add(fs.realpathSync(resolved)); } catch { /* ignore */ }
    }
  }
  return [...candidates];
}

function isSameOrSubpath(parent, target) {
  const rel = path.relative(parent, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function isStrictSubpath(parent, target) {
  const rel = path.relative(parent, target);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function resolveCanonicalPath(targetPath) {
  const resolved = path.resolve(targetPath);
  const trailing = [];
  let cursor = resolved;
  while (true) {
    try {
      const real = fs.realpathSync(cursor);
      return trailing.length > 0 ? path.join(real, ...trailing.reverse()) : real;
    } catch {
      const parent = path.dirname(cursor);
      if (parent === cursor) return resolved;
      trailing.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

export function isInsideRealHome(targetPath, homeDirs = getRealHomeDirs()) {
  if (typeof targetPath !== 'string' || targetPath.trim().length === 0) return false;
  const lexical = path.resolve(targetPath);
  if (homeDirs.some((home) => isSameOrSubpath(home, lexical))) return true;
  const canonical = resolveCanonicalPath(lexical);
  return homeDirs.some((home) => isSameOrSubpath(home, canonical));
}

function lstatSafe(targetPath) {
  try {
    const stat = fs.lstatSync(targetPath);
    return { exists: true, isSymlink: stat.isSymbolicLink(), stat };
  } catch {
    return { exists: false, isSymlink: false, stat: null };
  }
}

function sha256FileSync(filePath) {
  let fd = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const hash = crypto.createHash('sha256');
    const buf = Buffer.allocUnsafe(HASH_CHUNK_BYTES);
    while (true) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      hash.update(n === buf.length ? buf : buf.subarray(0, n));
    }
    return hash.digest('hex');
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

function inspectDirectorySymlinks(rootDir, homeDirs, allowedRepoCanonical = null) {
  const symlinks = [];
  let resolvesInHome = false;
  const walk = (curr) => {
    let entries;
    try { entries = fs.readdirSync(curr, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const fullPath = path.join(curr, entry.name);
      const info = lstatSafe(fullPath);
      if (info.isSymlink) {
        let linkInHome = false;
        try {
          const rawTarget = fs.readlinkSync(fullPath);
          const lexicalTarget = path.resolve(path.dirname(fullPath), rawTarget);
          if (isInsideRealHome(lexicalTarget, homeDirs)) {
            const canonTarget = resolveCanonicalPath(lexicalTarget);
            const inRepo = allowedRepoCanonical && isStrictSubpath(allowedRepoCanonical, canonTarget);
            linkInHome = !inRepo;
          }
        } catch { linkInHome = true; }
        if (linkInHome) resolvesInHome = true;
        symlinks.push({ path: path.relative(rootDir, fullPath), resolves_in_home: linkInHome });
      } else if (info.exists && info.stat && info.stat.isDirectory()) {
        walk(fullPath);
      }
    }
  };
  walk(rootDir);
  return { count: symlinks.length, resolves_in_home: resolvesInHome, symlinks };
}

export function parseCliArgs(argv) {
  const opts = {
    repoRoot: null, expectedVersion: null, runtimeHarness: null, tier1Proof: null,
    dataDir: null, desktopArtifact: null, desktopSha256: null, coreArtifact: null,
    coreSha256: null, aidtArtifact: null, aidtSha256: null, artifactManifest: null,
    aidtPublicDir: null, thinClientReceipt: null, thinClientResourcesDir: null,
    seatbeltProof: null, seatbeltTemplate: null, modelsDir: null, livePostgresProof: null,
    platformRuntimeProof: null, windowsHostProof: null, buildVersion: null,
    backendVersion: null, json: false, syntheticFixtureMode: false,
    allowSyntheticVerdict: false, cliErrors: [],
  };
  const seenKeys = new Set();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (typeof token !== 'string' || !token.startsWith('--') || token === '--') {
      opts.cliErrors.push(`unexpected_arg:${String(token)}`);
      continue;
    }
    const eqIdx = token.indexOf('=');
    if (eqIdx !== -1) {
      const flag = token.slice(0, eqIdx);
      const val = token.slice(eqIdx + 1);
      if (BOOLEAN_FLAGS.has(flag)) opts.cliErrors.push(`boolean_flag_with_value:${flag}`);
      else if (!VALUE_FLAGS.has(flag)) opts.cliErrors.push(`unknown_flag:${flag}`);
      else if (seenKeys.has(VALUE_FLAGS.get(flag))) opts.cliErrors.push(`duplicate_flag:${flag}`);
      else {
        seenKeys.add(VALUE_FLAGS.get(flag));
        if (val.trim().length === 0) opts.cliErrors.push(`missing_flag_value:${flag}`);
        else opts[VALUE_FLAGS.get(flag)] = val;
      }
      continue;
    }
    if (BOOLEAN_FLAGS.has(token)) {
      const bKey = BOOLEAN_FLAGS.get(token);
      if (seenKeys.has(bKey)) opts.cliErrors.push(`duplicate_flag:${token}`);
      else { seenKeys.add(bKey); opts[bKey] = true; }
      continue;
    }
    const key = VALUE_FLAGS.get(token);
    if (!key) { opts.cliErrors.push(`unknown_flag:${token}`); continue; }
    if (seenKeys.has(key)) {
      opts.cliErrors.push(`duplicate_flag:${token}`);
      if (typeof argv[i + 1] === 'string' && !argv[i + 1].startsWith('--')) i += 1;
      continue;
    }
    seenKeys.add(key);
    const next = argv[i + 1];
    if (typeof next !== 'string' || next.startsWith('--') || next.trim().length === 0) {
      opts.cliErrors.push(`missing_flag_value:${token}`);
      continue;
    }
    opts[key] = next;
    i += 1;
  }
  return opts;
}

function addReason(list, code, tier, gate, detail) {
  if (!list.some((r) => r.code === code && r.detail === detail)) {
    list.push({ code, tier, gate, detail });
  }
}

function codesOf(reasons) {
  return [...new Set(reasons.map((r) => r.code))];
}

function parseSemverTuple(raw) {
  if (typeof raw !== 'string') return null;
  const m = SEMVER_RE.exec(raw.trim());
  return m ? { raw: raw.trim(), major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) } : null;
}

function compareSemverCore(a, b) {
  return a.major !== b.major ? a.major - b.major : a.minor !== b.minor ? a.minor - b.minor : a.patch - b.patch;
}

function inspectCleanVersion(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  const parsed = parseSemverTuple(value);
  const isStale0319 =
    value === FORBIDDEN_STALE_VERSION ||
    value.startsWith(`${FORBIDDEN_STALE_VERSION}-`) ||
    value.startsWith(`${FORBIDDEN_STALE_VERSION}+`);
  const isDirtyOrPreview = value.length > 0 && DIRTY_OR_PREVIEW_RE.test(value);
  const minTuple = parseSemverTuple(EXPECTED_DEFAULT_VERSION);
  const meetsMin0322 = Boolean(parsed && minTuple && compareSemverCore(parsed, minTuple) >= 0);
  return {
    value: value || null, isStale0319, isDirtyOrPreview,
    pass: Boolean(parsed) && !isStale0319 && !isDirtyOrPreview && meetsMin0322,
  };
}

function extractCargoPackageVersion(tomlText) {
  let inPackage = false;
  for (const rawLine of tomlText.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    if (line.startsWith('[') && line.endsWith(']')) { inPackage = line === '[package]'; continue; }
    if (inPackage) {
      const m = /^version\s*=\s*"([^"]+)"/.exec(line);
      if (m) return m[1].trim();
    }
  }
  return null;
}

function loadIsolatedJsonProof(rawPath, homeDirs, { tier, gate, inHomeCode, invalidCode, label }) {
  const reasons = [];
  const fail = (code, detail) => addReason(reasons, code, tier, gate, detail);
  const base = { provided: false, inside_home: false, is_symlink: false, exists: false, valid_json: false, data: null, reasons };
  if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
    fail(invalidCode, `${label} JSON proof path not provided.`);
    return base;
  }
  if (isInsideRealHome(rawPath, homeDirs)) {
    fail('BLOCKED_HOME_BOUNDARY_VIOLATION', `${label} resolves inside real $HOME.`);
    fail(inHomeCode, `${label} path inside real $HOME is forbidden.`);
    fail(invalidCode, `${label} rejected due to $HOME boundary violation.`);
    return { ...base, provided: true, inside_home: true };
  }
  const resolved = path.resolve(rawPath);
  const info = lstatSafe(resolved);
  if (info.isSymlink) {
    fail('BLOCKED_SYMLINK_ESCAPE', `${label} must not be a symlink.`);
    fail(invalidCode, `${label} symlink rejected.`);
    return { ...base, provided: true, is_symlink: true, exists: true };
  }
  if (!info.exists || !info.stat || !info.stat.isFile() || info.stat.size <= 0) {
    fail(invalidCode, `${label} file does not exist or is empty.`);
    return { ...base, provided: true };
  }
  let canonicalPath;
  try { canonicalPath = fs.realpathSync(resolved); } catch {
    fail(invalidCode, `${label} realpath resolution failed.`);
    return { ...base, provided: true };
  }
  if (isInsideRealHome(canonicalPath, homeDirs)) {
    fail('BLOCKED_HOME_BOUNDARY_VIOLATION', `${label} canonical path resolves inside $HOME.`);
    fail(inHomeCode, `${label} canonical path inside $HOME.`);
    fail(invalidCode, `${label} canonical path rejected.`);
    return { ...base, provided: true, inside_home: true };
  }
  let data = null;
  let validJson = false;
  try {
    const parsed = JSON.parse(fs.readFileSync(canonicalPath, 'utf8'));
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      data = parsed;
      validJson = true;
    }
  } catch { validJson = false; }
  if (!validJson) fail(invalidCode, `${label} is not a valid JSON object.`);
  return { ...base, provided: true, exists: true, valid_json: validJson, data };
}

/**
 * Validates and canonicalizes an isolated directory (`fs.realpathSync`), rejecting
 * root/ancestor/child symlinks and any target resolving inside real `$HOME`.
 */
function checkIsolatedDir(rawPath, homeDirs, { tier, gate, missingCode, inHomeCode, label, allowInDefaultRepo = false }) {
  const reasons = [];
  const fail = (code, detail) => addReason(reasons, code, tier, gate, detail);
  if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
    fail(missingCode, `${label} not provided.`);
    return { ok: false, provided: false, canonicalPath: null, symlinks: 0, rootSymlink: false, reasons };
  }
  const resolved = path.resolve(rawPath);
  const allowedInRepo = allowInDefaultRepo && isStrictSubpath(DEFAULT_CANONICAL_REPO_ROOT, resolveCanonicalPath(resolved));
  if (!allowedInRepo && isInsideRealHome(resolved, homeDirs)) {
    fail('BLOCKED_HOME_BOUNDARY_VIOLATION', `${label} resolves inside real user $HOME.`);
    if (inHomeCode) fail(inHomeCode, `${label} inside real $HOME is forbidden.`);
    return { ok: false, provided: true, canonicalPath: null, symlinks: 0, rootSymlink: false, reasons };
  }
  const info = lstatSafe(resolved);
  if (info.isSymlink) {
    fail('BLOCKED_SYMLINK_ESCAPE', `${label} root must not be a symlink.`);
    return { ok: false, provided: true, canonicalPath: null, symlinks: 1, rootSymlink: true, reasons };
  }
  if (!info.exists || !info.stat || !info.stat.isDirectory()) {
    fail(missingCode, `${label} does not exist or is not a directory.`);
    return { ok: false, provided: true, canonicalPath: null, symlinks: 0, rootSymlink: false, reasons };
  }
  const canonicalPath = fs.realpathSync(resolved);
  const insideDefaultRepo = allowInDefaultRepo && isStrictSubpath(DEFAULT_CANONICAL_REPO_ROOT, canonicalPath);
  if (!insideDefaultRepo && isInsideRealHome(canonicalPath, homeDirs)) {
    fail('BLOCKED_HOME_BOUNDARY_VIOLATION', `Canonical ${label} resolves inside real user $HOME.`);
    if (inHomeCode) fail(inHomeCode, `Canonical ${label} inside real $HOME is forbidden.`);
    return { ok: false, provided: true, canonicalPath: null, symlinks: 0, rootSymlink: false, reasons };
  }
  const symScan = inspectDirectorySymlinks(canonicalPath, homeDirs, insideDefaultRepo ? DEFAULT_CANONICAL_REPO_ROOT : null);
  if (symScan.resolves_in_home) {
    fail('BLOCKED_HOME_BOUNDARY_VIOLATION', `Child symlink inside ${label} resolves inside real user $HOME.`);
    if (inHomeCode) fail(inHomeCode, `Child symlink inside ${label} targets real $HOME.`);
  }
  if (symScan.count > 0) fail('BLOCKED_SYMLINK_ESCAPE', `${label} contains ${symScan.count} forbidden symlink(s).`);
  return { ok: reasons.length === 0, provided: true, canonicalPath, symlinks: symScan.count, rootSymlink: false, reasons };
}

function resolveSafeRepoRoot(rawRepoRoot, homeDirs) {
  const reasons = [];
  const fail = (code, detail) => addReason(reasons, code, 'tier2_isolated_desktop_candidate', 'repo_root', detail);
  const explicit = typeof rawRepoRoot === 'string' && rawRepoRoot.trim().length > 0;
  const candidate = explicit ? path.resolve(rawRepoRoot) : DEFAULT_REPO_ROOT;
  if (explicit && homeDirs.some((h) => isSameOrSubpath(h, candidate)) && candidate !== DEFAULT_REPO_ROOT) {
    if (resolveCanonicalPath(candidate) !== DEFAULT_CANONICAL_REPO_ROOT) {
      fail('BLOCKED_HOME_BOUNDARY_VIOLATION', 'Explicit --repo-root resolves inside real $HOME.');
      return { ok: false, canonicalRepoRoot: null, explicit, reasons };
    }
  }
  const info = lstatSafe(candidate);
  if (info.isSymlink) {
    fail('BLOCKED_SYMLINK_ESCAPE', '--repo-root must not be a symbolic link.');
    return { ok: false, canonicalRepoRoot: null, explicit, reasons };
  }
  if (!info.exists || !info.stat || !info.stat.isDirectory()) {
    fail('BLOCKED_REPO_ROOT_MISSING', 'Candidate repository root directory does not exist.');
    return { ok: false, canonicalRepoRoot: null, explicit, reasons };
  }
  const canonicalRepoRoot = fs.realpathSync(candidate);
  if (canonicalRepoRoot !== DEFAULT_CANONICAL_REPO_ROOT && isInsideRealHome(canonicalRepoRoot, homeDirs)) {
    fail('BLOCKED_HOME_BOUNDARY_VIOLATION', 'Canonical --repo-root resolves inside real $HOME.');
    return { ok: false, canonicalRepoRoot: null, explicit, reasons };
  }
  return { ok: true, canonicalRepoRoot, explicit, reasons };
}

function readConfinedRepoFile(canonicalRepoRoot, relPath) {
  let cursor = canonicalRepoRoot;
  for (const seg of relPath.split('/')) {
    cursor = path.join(cursor, seg);
    const info = lstatSafe(cursor);
    if (info.isSymlink) return { ok: false, reason: 'symlink' };
    if (!info.exists) return { ok: false, reason: 'missing' };
  }
  const finalInfo = lstatSafe(cursor);
  if (!finalInfo.exists || !finalInfo.stat || !finalInfo.stat.isFile()) return { ok: false, reason: 'missing' };
  const real = fs.realpathSync(cursor);
  if (!isStrictSubpath(canonicalRepoRoot, real)) return { ok: false, reason: 'symlink' };
  return { ok: true, content: fs.readFileSync(real, 'utf8'), path: real };
}

function evaluateVersionParity(repoState, opts) {
  const reasons = [...repoState.reasons];
  const fail = (code, detail) => addReason(reasons, code, 'tier2_isolated_desktop_candidate', 'version_parity', detail);
  const expectedRaw = opts.expectedVersion ? opts.expectedVersion.trim() : EXPECTED_DEFAULT_VERSION;
  const expectedInfo = inspectCleanVersion(expectedRaw);
  const manifests = {};
  if (!expectedInfo.pass) {
    if (expectedInfo.isStale0319) fail('BLOCKED_STALE_VERSION_0_3_19', `Expected version '${expectedRaw}' uses stale 0.3.19.`);
    fail('BLOCKED_VERSION_PARITY_MISMATCH', `Invalid --expected-version '${expectedRaw}'.`);
  }
  const specs = [
    { key: 'desktop_tauri_package_json', rel: 'apps/desktop-tauri/package.json', kind: 'json' },
    { key: 'desktop_tauri_cargo_toml', rel: 'apps/desktop-tauri/src-tauri/Cargo.toml', kind: 'toml' },
    { key: 'desktop_tauri_conf_json', rel: 'apps/desktop-tauri/src-tauri/tauri.conf.json', kind: 'json' },
    { key: 'workspacex_core_cargo_toml', rel: 'crates/workspacex-core/Cargo.toml', kind: 'toml' },
  ];
  if (repoState.ok && repoState.canonicalRepoRoot) {
    for (const spec of specs) {
      const fileRes = readConfinedRepoFile(repoState.canonicalRepoRoot, spec.rel);
      if (!fileRes.ok) {
        manifests[spec.key] = { path: spec.rel, version: null, status: fileRes.reason };
        if (fileRes.reason === 'symlink') fail('BLOCKED_SYMLINK_ESCAPE', `Manifest ${spec.rel} contains a symlink.`);
        fail('BLOCKED_VERSION_PARITY_MISMATCH', `Manifest ${spec.rel} is missing or unreadable.`);
        continue;
      }
      let extracted = null;
      try {
        if (spec.kind === 'json') {
          const parsed = JSON.parse(fileRes.content);
          extracted = typeof parsed?.version === 'string' ? parsed.version.trim() : null;
        } else extracted = extractCargoPackageVersion(fileRes.content);
      } catch { extracted = null; }
      const vInfo = inspectCleanVersion(extracted);
      manifests[spec.key] = { path: spec.rel, version: vInfo.value, valid: vInfo.pass, is_stale_0_3_19: vInfo.isStale0319 };
      if (vInfo.isStale0319) fail('BLOCKED_STALE_VERSION_0_3_19', `Manifest ${spec.rel} has stale hardcoded version '${vInfo.value}'.`);
      if (vInfo.isDirtyOrPreview) fail('BLOCKED_STALE_OR_DIRTY_PREVIEW_BUILD', `Manifest ${spec.rel} has dirty/preview version '${vInfo.value}'.`);
      if (!vInfo.pass || (expectedInfo.pass && vInfo.value !== expectedInfo.value)) {
        fail('BLOCKED_VERSION_PARITY_MISMATCH', `Manifest ${spec.rel} version '${vInfo.value ?? 'null'}' mismatches expected '${expectedInfo.value}'.`);
      }
    }
  }
  for (const [label, rawOpt] of [['--build-version', opts.buildVersion], ['--backend-version', opts.backendVersion]]) {
    if (typeof rawOpt === 'string' && rawOpt.trim().length > 0) {
      const info = inspectCleanVersion(rawOpt);
      if (info.isStale0319) fail('BLOCKED_STALE_VERSION_0_3_19', `${label} '${info.value}' is forbidden stale 0.3.19.`);
      if (!info.pass) fail('BLOCKED_STALE_OR_DIRTY_PREVIEW_BUILD', `${label} '${info.value}' failed clean semver >= ${EXPECTED_DEFAULT_VERSION} check.`);
      else if (expectedInfo.pass && info.value !== expectedInfo.value) fail('BLOCKED_VERSION_PARITY_MISMATCH', `${label} '${info.value}' mismatches '${expectedInfo.value}'.`);
    }
  }
  return { pass: reasons.length === 0, expected_version: expectedInfo.value, manifests, reasons, blockers: codesOf(reasons) };
}

function evaluateCompiledArtifacts(opts, homeDirs) {
  const reasons = [];
  const fail = (code, detail) => addReason(reasons, code, 'tier2_isolated_desktop_candidate', 'compiled_artifacts', detail);
  let evidenceKind = null;
  const runtimeHarness = typeof opts.runtimeHarness === 'string' ? opts.runtimeHarness.trim() : null;
  if (runtimeHarness !== null) {
    if (!ALLOWED_RUNTIME_HARNESSES.includes(runtimeHarness)) fail('BLOCKED_INVALID_RUNTIME_HARNESS', `Unsupported --runtime-harness '${runtimeHarness}'.`);
    else if (!DESKTOP_RUNTIME_HARNESSES.includes(runtimeHarness)) fail('BLOCKED_NON_DESKTOP_HARNESS', `Harness '${runtimeHarness}' is Tier 1 synthetic only.`);
  }
  const specs = {
    desktop: { path: opts.desktopArtifact, sha256: opts.desktopSha256 },
    core: { path: opts.coreArtifact, sha256: opts.coreSha256 },
    aidt: { path: opts.aidtArtifact, sha256: opts.aidtSha256 },
  };
  if (opts.artifactManifest) {
    const loaded = loadIsolatedJsonProof(opts.artifactManifest, homeDirs, {
      tier: 'tier2_isolated_desktop_candidate', gate: 'compiled_artifacts',
      inHomeCode: 'BLOCKED_ARTIFACT_PATH_IN_HOME', invalidCode: 'BLOCKED_ARTIFACT_MANIFEST_INVALID', label: 'Artifact manifest',
    });
    reasons.push(...loaded.reasons);
    if (loaded.valid_json && loaded.data) {
      if (typeof loaded.data.evidenceKind === 'string') {
        if (ALLOWED_EVIDENCE_KINDS.includes(loaded.data.evidenceKind)) evidenceKind = loaded.data.evidenceKind;
        else fail('BLOCKED_ARTIFACT_MANIFEST_INVALID', `Invalid artifactManifest evidenceKind '${loaded.data.evidenceKind}'.`);
      }
      const arts = loaded.data.artifacts;
      if (arts && typeof arts === 'object') {
        for (const role of ['desktop', 'core', 'aidt']) {
          if (!specs[role].path && typeof arts[role]?.path === 'string') specs[role].path = arts[role].path;
          if (!specs[role].sha256 && typeof arts[role]?.sha256 === 'string') specs[role].sha256 = arts[role].sha256;
        }
      }
    }
  }
  const verified = {};
  for (const role of ['desktop', 'core', 'aidt']) {
    const missingCode = `BLOCKED_${role.toUpperCase()}_ARTIFACT_MISSING`;
    const rawPath = specs[role].path;
    const rawSha = typeof specs[role].sha256 === 'string' ? specs[role].sha256.trim() : '';
    if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
      fail(missingCode, `Compiled ${role} binary path not provided.`);
      verified[role] = { provided: false, exists: false, sha256_matched: false, actual_sha256: null };
      continue;
    }
    if (isInsideRealHome(rawPath, homeDirs)) {
      fail('BLOCKED_HOME_BOUNDARY_VIOLATION', `Compiled ${role} artifact path resolves inside real $HOME.`);
      fail('BLOCKED_ARTIFACT_PATH_IN_HOME', `Compiled ${role} artifact inside real $HOME is forbidden.`);
      verified[role] = { provided: true, inside_home: true, exists: false, sha256_matched: false, actual_sha256: null };
      continue;
    }
    const resolved = path.resolve(rawPath);
    const info = lstatSafe(resolved);
    if (info.isSymlink) {
      fail('BLOCKED_SYMLINK_ESCAPE', `Compiled ${role} artifact must not be a symlink.`);
      verified[role] = { provided: true, is_symlink: true, exists: false, sha256_matched: false, actual_sha256: null };
      continue;
    }
    if (!info.exists || !info.stat || !info.stat.isFile() || info.stat.size <= 0) {
      fail(missingCode, `Compiled ${role} artifact file is missing, non-regular, or 0 bytes.`);
      verified[role] = { provided: true, exists: false, sha256_matched: false, actual_sha256: null };
      continue;
    }
    const canonical = fs.realpathSync(resolved);
    if (isInsideRealHome(canonical, homeDirs)) {
      fail('BLOCKED_HOME_BOUNDARY_VIOLATION', `Canonical ${role} artifact resolves inside real $HOME.`);
      verified[role] = { provided: true, inside_home: true, exists: false, sha256_matched: false, actual_sha256: null };
      continue;
    }
    const actualSha = sha256FileSync(canonical);
    const matched = Boolean(actualSha && SHA256_HEX_RE.test(rawSha) && actualSha.toLowerCase() === rawSha.toLowerCase());
    if (!matched) fail('BLOCKED_ARTIFACT_SHA256_MISMATCH', `Compiled ${role} artifact SHA-256 mismatch.`);
    verified[role] = { provided: true, exists: true, canonical_path: canonical, size_bytes: info.stat.size, expected_sha256: rawSha || null, actual_sha256: actualSha, sha256_matched: matched };
  }
  return { pass: reasons.length === 0, runtime_harness: runtimeHarness, evidence_kind: evidenceKind, artifacts: verified, reasons, blockers: codesOf(reasons) };
}

function evaluateAidtAndThinClient(repoState, opts, homeDirs) {
  const reasons = [];
  const fail = (code, gate, detail) => addReason(reasons, code, 'tier2_isolated_desktop_candidate', gate, detail);
  let evidenceKind = null;
  const explicitAidt = typeof opts.aidtPublicDir === 'string' && opts.aidtPublicDir.trim().length > 0;
  const rawAidtPath = explicitAidt
    ? opts.aidtPublicDir
    : repoState.ok && repoState.canonicalRepoRoot
      ? path.join(repoState.canonicalRepoRoot, 'apps', 'aidt-studio', 'public')
      : null;

  let academyAudioM4a = 0, assetsAudio = 0, assetsSamples = 0, totalFiles = 0, zeroByteFiles = 0;
  const aidtCheck = checkIsolatedDir(rawAidtPath, homeDirs, {
    tier: 'tier2_isolated_desktop_candidate', gate: 'aidt_assets',
    missingCode: 'BLOCKED_MISSING_AIDT_ASSETS', inHomeCode: 'BLOCKED_AIDT_DIR_IN_HOME',
    label: 'AIDT public directory', allowInDefaultRepo: true,
  });
  reasons.push(...aidtCheck.reasons);
  if (aidtCheck.symlinks > 0) fail('BLOCKED_EMPTY_OR_SYMLINK_ASSET', 'aidt_assets', 'AIDT assets contain symlink entries.');

  if (aidtCheck.canonicalPath) {
    const walkAidt = (dir) => {
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        const info = lstatSafe(full);
        if (info.isSymlink || !info.exists || !info.stat) continue;
        if (info.stat.isDirectory()) walkAidt(full);
        else if (info.stat.isFile()) {
          if (info.stat.size <= 0) { zeroByteFiles += 1; continue; }
          totalFiles += 1;
          const rel = path.relative(aidtCheck.canonicalPath, full).replace(/\\/g, '/');
          if (rel.startsWith('academy-audio/') && entry.name.toLowerCase().endsWith('.m4a')) academyAudioM4a += 1;
          else if (rel.startsWith('assets/audio/')) assetsAudio += 1;
          else if (rel.startsWith('assets/samples/')) assetsSamples += 1;
        }
      }
    };
    walkAidt(aidtCheck.canonicalPath);
    if (zeroByteFiles > 0) fail('BLOCKED_EMPTY_OR_SYMLINK_ASSET', 'aidt_assets', `AIDT assets contain ${zeroByteFiles} empty (0-byte) file(s).`);
    if (
      totalFiles < AIDT_ASSET_THRESHOLDS.total_files ||
      academyAudioM4a < AIDT_ASSET_THRESHOLDS.academy_audio_m4a ||
      assetsAudio < AIDT_ASSET_THRESHOLDS.assets_audio ||
      assetsSamples < AIDT_ASSET_THRESHOLDS.assets_samples
    ) {
      fail('BLOCKED_MISSING_AIDT_ASSETS', 'aidt_assets', `AIDT assets below required 351 threshold (found ${totalFiles}).`);
    }
  }

  const receiptLoaded = loadIsolatedJsonProof(opts.thinClientReceipt, homeDirs, {
    tier: 'tier2_isolated_desktop_candidate', gate: 'thin_client_gate',
    inHomeCode: 'BLOCKED_THIN_CLIENT_RECEIPT_IN_HOME', invalidCode: 'BLOCKED_THIN_CLIENT_RECEIPT_MISSING', label: 'Thin-client gate receipt',
  });
  reasons.push(...receiptLoaded.reasons);
  let receiptValid = false;
  if (receiptLoaded.valid_json && receiptLoaded.data) {
    const d = receiptLoaded.data;
    if (typeof d.evidenceKind === 'string' && ALLOWED_EVIDENCE_KINDS.includes(d.evidenceKind)) evidenceKind = d.evidenceKind;
    const okFlag = d.ok === true || d.verdict === 'PROVEN';
    const violations = Array.isArray(d.violations) ? d.violations : null;
    const fileCount = Number.isInteger(d.fileCount) ? d.fileCount : Number.isInteger(d.dirCheck?.fileCount) ? d.dirCheck.fileCount : 0;
    const totalBytes = Number.isFinite(d.totalBytes) ? d.totalBytes : Number.isFinite(d.dirCheck?.totalBytes) ? d.dirCheck.totalBytes : 0;
    const kindValid = d.evidenceKind === undefined || (typeof d.evidenceKind === 'string' && ALLOWED_EVIDENCE_KINDS.includes(d.evidenceKind));
    receiptValid = Boolean(okFlag && violations && violations.length === 0 && fileCount > 0 && totalBytes > 0 && kindValid);
    if (!receiptValid) fail('BLOCKED_THIN_CLIENT_GATE_UNPROVEN', 'thin_client_gate', 'Thin-client receipt failed schema or zero-violations check.');
  }

  let thinResourcesSummary = null;
  if (typeof opts.thinClientResourcesDir === 'string' && opts.thinClientResourcesDir.trim().length > 0) {
    const thinCheck = checkIsolatedDir(opts.thinClientResourcesDir, homeDirs, {
      tier: 'tier2_isolated_desktop_candidate', gate: 'thin_client_gate',
      missingCode: 'BLOCKED_MISSING_THIN_CLIENT_RESOURCES', inHomeCode: 'BLOCKED_THIN_CLIENT_DIR_IN_HOME', label: '--thin-client-resources-dir',
    });
    reasons.push(...thinCheck.reasons);
    if (thinCheck.canonicalPath) {
      let nonEmpty = 0;
      const forbiddenFiles = [];
      const walkThin = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          const st = lstatSafe(full);
          if (st.isSymlink || !st.exists || !st.stat) continue;
          if (st.stat.isDirectory()) walkThin(full);
          else if (st.stat.isFile()) {
            const lower = entry.name.toLowerCase();
            if (FORBIDDEN_THIN_CLIENT_WEIGHT_EXTS.some((ext) => lower.endsWith(ext))) {
              forbiddenFiles.push(path.relative(thinCheck.canonicalPath, full));
              continue;
            }
            if (st.stat.size >= 4) {
              const fd = fs.openSync(full, 'r');
              const magic = Buffer.alloc(4);
              fs.readSync(fd, magic, 0, 4, 0);
              fs.closeSync(fd);
              if (magic[0] === 0x47 && magic[1] === 0x47 && magic[2] === 0x55 && magic[3] === 0x46) {
                forbiddenFiles.push(path.relative(thinCheck.canonicalPath, full));
                continue;
              }
            }
            if (st.stat.size > 0) nonEmpty += 1;
          }
        }
      };
      walkThin(thinCheck.canonicalPath);
      thinResourcesSummary = { canonical_path: thinCheck.canonicalPath, non_empty_files: nonEmpty, symlinks: thinCheck.symlinks, forbidden_weight_files: forbiddenFiles };
      if (forbiddenFiles.length > 0) fail('BLOCKED_FORBIDDEN_WEIGHT_IN_THIN_CLIENT', 'thin_client_gate', `Forbidden weight blob(s): ${forbiddenFiles.join(', ')}.`);
      if (nonEmpty === 0) fail('BLOCKED_EMPTY_THIN_CLIENT_DIR', 'thin_client_gate', '--thin-client-resources-dir has 0 non-empty files.');
    }
  }

  return {
    pass: reasons.length === 0, evidence_kind: evidenceKind,
    aidt_assets: {
      canonical_path: aidtCheck.canonicalPath, total_files: totalFiles, zero_byte_files: zeroByteFiles, symlinks: aidtCheck.symlinks,
      counts: { academy_audio_m4a: academyAudioM4a, assets_audio: assetsAudio, assets_samples: assetsSamples, total: totalFiles },
      thresholds: { ...AIDT_ASSET_THRESHOLDS },
    },
    thin_client_receipt: { provided: receiptLoaded.provided, valid: receiptValid, evidence_kind: evidenceKind },
    thin_client_resources: thinResourcesSummary, reasons, blockers: codesOf(reasons),
  };
}

function evaluateIsolationAndSeatbelt(repoState, opts, homeDirs) {
  const dataCheck = checkIsolatedDir(opts.dataDir, homeDirs, {
    tier: 'tier2_isolated_desktop_candidate', gate: 'isolation_and_seatbelt',
    missingCode: 'BLOCKED_ISOLATED_DATA_DIR_MISSING', inHomeCode: 'BLOCKED_DATA_DIR_IN_HOME', label: 'Isolated --data-dir',
  });
  const reasons = [...dataCheck.reasons];
  const fail = (code, detail) => addReason(reasons, code, 'tier2_isolated_desktop_candidate', 'isolation_and_seatbelt', detail);

  const sbLoaded = loadIsolatedJsonProof(opts.seatbeltProof, homeDirs, {
    tier: 'tier2_isolated_desktop_candidate', gate: 'isolation_and_seatbelt',
    inHomeCode: 'BLOCKED_SEATBELT_PROOF_IN_HOME', invalidCode: 'BLOCKED_SEATBELT_KERNEL_PROOF_UNPROVEN', label: 'Darwin Seatbelt kernel sentinel proof',
  });
  reasons.push(...sbLoaded.reasons);

  let seatbeltValid = false, seatbeltEvidenceKind = null, templateShaMatched = false, onDiskTemplateSha = null;
  if (typeof opts.seatbeltTemplate === 'string' && opts.seatbeltTemplate.trim().length > 0) {
    if (isInsideRealHome(opts.seatbeltTemplate, homeDirs)) fail('BLOCKED_HOME_BOUNDARY_VIOLATION', '--seatbelt-template resolves inside real $HOME.');
    else {
      const tResolved = path.resolve(opts.seatbeltTemplate);
      const tInfo = lstatSafe(tResolved);
      if (tInfo.isSymlink) fail('BLOCKED_SYMLINK_ESCAPE', '--seatbelt-template must not be a symlink.');
      else if (tInfo.exists && tInfo.stat && tInfo.stat.isFile()) onDiskTemplateSha = sha256FileSync(fs.realpathSync(tResolved));
    }
  } else if (repoState.ok && repoState.canonicalRepoRoot) {
    const tplPath = path.join(repoState.canonicalRepoRoot, 'apps', 'desktop-tauri', 'scripts', 'isolated-preview.sb.tmpl');
    const tInfo = lstatSafe(tplPath);
    if (tInfo.exists && !tInfo.isSymlink && tInfo.stat && tInfo.stat.isFile()) {
      const realTpl = fs.realpathSync(tplPath);
      if (isStrictSubpath(repoState.canonicalRepoRoot, realTpl)) onDiskTemplateSha = sha256FileSync(realTpl);
    }
  }

  if (sbLoaded.valid_json && sbLoaded.data) {
    const d = sbLoaded.data;
    if (typeof d.evidenceKind === 'string' && ALLOWED_EVIDENCE_KINDS.includes(d.evidenceKind)) seatbeltEvidenceKind = d.evidenceKind;
    else if (d.evidenceKind === undefined) seatbeltEvidenceKind = 'real-host';
    const kernelOk = typeof d.host?.kernel === 'string' && /^Darwin\b/.test(d.host.kernel);
    const proofTplSha = typeof d.template?.sha256 === 'string' ? d.template.sha256.trim() : '';
    templateShaMatched = Boolean(SHA256_HEX_RE.test(proofTplSha) && onDiskTemplateSha && proofTplSha.toLowerCase() === onDiskTemplateSha.toLowerCase());
    const boundariesOk = d.safetyBoundaries?.realUserHomeTouched === false && d.safetyBoundaries?.unsandboxedPort11434Probed === false;
    const summaryOk =
      d.summary?.allPassed === true && Number.isInteger(d.summary?.totalProbes) &&
      d.summary.totalProbes >= REQUIRED_SEATBELT_PROBES.length && d.summary?.passedProbes === d.summary?.totalProbes;

    const byName = new Map((Array.isArray(d.probes) ? d.probes : []).filter((p) => p && typeof p === 'object' && typeof p.name === 'string').map((p) => [p.name, p]));
    const negOk = (p) => Boolean(p && p.type === 'negative' && p.assertionPassed === true && p.exitCode !== 0 && p.errno === 1 && p.errname === 'EPERM');
    const p1 = byName.get('fake_home_read_denied'), p2 = byName.get('fake_home_write_denied'), p3 = byName.get('unallowlisted_loopback_port_denied');
    const p4 = byName.get('host_default_ollama_11434_kernel_eperm'), p5 = byName.get('isolated_data_dir_rw_allowed'), p6 = byName.get('allowlisted_core_gateway_loopback_allowed');
    const probesOk =
      negOk(p1) && negOk(p2) && p2.fileExistsOnDisk === false && negOk(p3) && p3.rogueAcceptedConnections === 0 &&
      negOk(p4) && p4.port === 11434 &&
      Boolean(p5 && p5.type === 'positive' && p5.assertionPassed === true && p5.exitCode === 0) &&
      Boolean(p6 && p6.type === 'positive' && p6.assertionPassed === true && p6.exitCode === 0 && p6.httpStatus === 200);

    seatbeltValid = Boolean(seatbeltEvidenceKind && kernelOk && templateShaMatched && boundariesOk && summaryOk && probesOk);
    if (!seatbeltValid) fail('BLOCKED_SEATBELT_KERNEL_PROOF_UNPROVEN', 'Seatbelt kernel sentinel proof failed 6-probe EPERM or SBPL SHA-256 binding check.');
  }

  return {
    pass: reasons.length === 0,
    data_dir: { provided: dataCheck.provided, canonical_path: dataCheck.canonicalPath, child_symlinks: dataCheck.symlinks },
    seatbelt_kernel_proof: { provided: sbLoaded.provided, valid: seatbeltValid, evidence_kind: seatbeltEvidenceKind, on_disk_template_sha256: onDiskTemplateSha, template_sha256_matched: templateShaMatched },
    reasons, blockers: codesOf(reasons),
  };
}

function modelSubdirCandidates(modelId) {
  return modelId.includes(':') ? [modelId, modelId.replace(/:/g, '_'), modelId.replace(/:/g, '-')] : [modelId];
}

function resolveSafeWeightFile(subdirPath, canonicalSubdir, relPath, homeDirs) {
  if (typeof relPath !== 'string' || relPath.trim().length === 0 || relPath.includes('\0') || relPath.includes('\\') || path.isAbsolute(relPath)) {
    return { ok: false, reason: 'symlink_escape' };
  }
  const segs = relPath.split('/');
  if (segs.some((s) => s === '' || s === '.' || s === '..')) return { ok: false, reason: 'symlink_escape' };
  let cursor = subdirPath;
  for (const seg of segs) {
    cursor = path.join(cursor, seg);
    const info = lstatSafe(cursor);
    if (info.isSymlink) return { ok: false, reason: 'symlink_escape' };
    if (!info.exists) return { ok: false, reason: 'missing' };
  }
  const fInfo = lstatSafe(cursor);
  if (fInfo.isSymlink) return { ok: false, reason: 'symlink_escape' };
  if (!fInfo.exists || !fInfo.stat || !fInfo.stat.isFile()) return { ok: false, reason: 'missing' };
  const canonicalFile = fs.realpathSync(cursor);
  if (!isStrictSubpath(canonicalSubdir, canonicalFile) || isInsideRealHome(canonicalFile, homeDirs)) {
    return { ok: false, reason: 'symlink_escape' };
  }
  return { ok: true, filePath: canonicalFile, size: fInfo.stat.size };
}

function evaluateEightModelWeights(modelsDir, homeDirs, enforceRealSizeFloor) {
  const dirCheck = checkIsolatedDir(modelsDir, homeDirs, {
    tier: 'tier3_real_full_8model_e2e', gate: 'eight_model_weights',
    missingCode: 'BLOCKED_MODELS_DIR_MISSING', inHomeCode: 'BLOCKED_MODELS_DIR_IN_HOME', label: '--models-dir',
  });
  const reasons = [...dirCheck.reasons];
  const fail = (code, detail) => addReason(reasons, code, 'tier3_real_full_8model_e2e', 'eight_model_weights', detail);
  if (!dirCheck.canonicalPath) {
    fail('BLOCKED_MISSING_WEIGHTS', `0/${REQUIRED_MODELS.length} local model weights verified on disk.`);
    return {
      pass: false, ready: 0, total: REQUIRED_MODELS.length, summary: `0/${REQUIRED_MODELS.length}`,
      missing_weights: [...REQUIRED_MODELS], missing_sha256: [], sha256_mismatch: [], below_real_floor: [],
      symlink_escapes: dirCheck.rootSymlink ? ['<models-dir>'] : [], models: [], reasons, blockers: codesOf(reasons),
    };
  }

  const canonicalModelsDir = dirCheck.canonicalPath;
  const missingWeights = [], missingSha256 = [], sha256Mismatch = [], belowRealFloor = [], models = [];
  const symlinkEscapes = dirCheck.symlinks > 0 ? ['<models-dir-tree>'] : [];
  let ready = 0;

  for (const modelId of REQUIRED_MODELS) {
    let subdirPath = null, completePath = null, chosenSubdir = modelId, hitSymlink = false;
    for (const sub of modelSubdirCandidates(modelId)) {
      const candDir = path.join(canonicalModelsDir, sub);
      const sInfo = lstatSafe(candDir);
      if (sInfo.isSymlink) { hitSymlink = true; chosenSubdir = sub; break; }
      if (!sInfo.exists || !sInfo.stat || !sInfo.stat.isDirectory()) continue;
      const candComp = path.join(candDir, '.complete.json');
      const cInfo = lstatSafe(candComp);
      if (cInfo.isSymlink) { hitSymlink = true; chosenSubdir = sub; break; }
      if (cInfo.exists && cInfo.stat && cInfo.stat.isFile()) {
        chosenSubdir = sub; subdirPath = candDir; completePath = candComp; break;
      }
    }
    if (hitSymlink) {
      symlinkEscapes.push(modelId);
      models.push({ id: modelId, subdir: chosenSubdir, status: 'symlink_escape', verified_bytes: 0 });
      continue;
    }
    if (!subdirPath || !completePath) {
      missingWeights.push(modelId);
      models.push({ id: modelId, subdir: chosenSubdir, status: 'missing_weight', verified_bytes: 0 });
      continue;
    }
    const canonicalSubdir = fs.realpathSync(subdirPath);
    if (!isStrictSubpath(canonicalModelsDir, canonicalSubdir)) {
      symlinkEscapes.push(modelId);
      models.push({ id: modelId, subdir: chosenSubdir, status: 'symlink_escape', verified_bytes: 0 });
      continue;
    }
    if (fs.readdirSync(canonicalSubdir).some((name) => name.toLowerCase().endsWith('.part'))) {
      missingWeights.push(modelId);
      models.push({ id: modelId, subdir: chosenSubdir, status: 'incomplete_part_file', verified_bytes: 0 });
      continue;
    }
    let parsed = null;
    try {
      const d = JSON.parse(fs.readFileSync(completePath, 'utf8'));
      if (d && typeof d === 'object' && !Array.isArray(d)) parsed = d;
    } catch { parsed = null; }
    if (!parsed || !Array.isArray(parsed.files) || parsed.files.length === 0) {
      missingWeights.push(modelId);
      models.push({ id: modelId, subdir: chosenSubdir, status: 'invalid_complete_json', verified_bytes: 0 });
      continue;
    }

    let verifiedFiles = 0, verifiedBytes = 0, mSym = false, mMiss = false, mNoSha = false, mMismatch = false;
    for (const entry of parsed.files) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) { mMiss = true; continue; }
      const expectedSha = typeof entry.sha256 === 'string' ? entry.sha256.trim() : '';
      const expectedSize = entry.sizeBytes;
      if (!SHA256_HEX_RE.test(expectedSha)) mNoSha = true;
      if (!Number.isInteger(expectedSize) || expectedSize <= 0) { mMiss = true; continue; }
      const safeFile = resolveSafeWeightFile(canonicalSubdir, canonicalSubdir, entry.path, homeDirs);
      if (!safeFile.ok) {
        if (safeFile.reason === 'symlink_escape') mSym = true; else mMiss = true;
        continue;
      }
      if (safeFile.size <= 0) { mMiss = true; continue; }
      if (safeFile.size !== expectedSize) { mMismatch = true; continue; }
      if (!SHA256_HEX_RE.test(expectedSha)) continue;
      const actualSha = sha256FileSync(safeFile.filePath);
      if (!actualSha || actualSha.toLowerCase() !== expectedSha.toLowerCase()) { mMismatch = true; continue; }
      verifiedFiles += 1;
      verifiedBytes += safeFile.size;
    }

    const mBelowFloor = enforceRealSizeFloor && verifiedFiles === parsed.files.length && verifiedBytes < MIN_REAL_MODEL_BYTES;
    if (mSym) symlinkEscapes.push(modelId);
    if (mMiss) missingWeights.push(modelId);
    if (mNoSha) missingSha256.push(modelId);
    if (mMismatch) sha256Mismatch.push(modelId);
    if (mBelowFloor) belowRealFloor.push(modelId);

    const modelOk = !mSym && !mMiss && !mNoSha && !mMismatch && !mBelowFloor && verifiedFiles === parsed.files.length && dirCheck.symlinks === 0;
    if (modelOk) ready += 1;
    models.push({
      id: modelId, subdir: chosenSubdir,
      status: modelOk ? 'ready' : mSym ? 'symlink_escape' : mMismatch ? 'weight_sha256_mismatch' : mNoSha ? 'missing_sha256' : mBelowFloor ? 'below_real_model_floor' : 'missing_weight',
      files_verified: verifiedFiles, files_total: parsed.files.length, verified_bytes: verifiedBytes,
    });
  }

  if (symlinkEscapes.length > 0) fail('BLOCKED_SYMLINK_ESCAPE', `Symlink or traversal escape in models: ${[...new Set(symlinkEscapes)].join(', ')}.`);
  if (missingWeights.length > 0) fail('BLOCKED_MISSING_WEIGHTS', `Missing/incomplete model weights (${missingWeights.length}/8): ${[...new Set(missingWeights)].join(', ')}.`);
  if (missingSha256.length > 0) fail('BLOCKED_MISSING_SHA256', `Missing valid 64-hex SHA-256 for: ${[...new Set(missingSha256)].join(', ')}.`);
  if (sha256Mismatch.length > 0) fail('BLOCKED_WEIGHT_SHA256_MISMATCH', `Weight size or SHA-256 mismatch for: ${[...new Set(sha256Mismatch)].join(', ')}.`);
  if (belowRealFloor.length > 0) fail('BLOCKED_WEIGHT_BELOW_REAL_FLOOR', `Weights below real-host 1 MiB floor for: ${[...new Set(belowRealFloor)].join(', ')}.`);

  return {
    pass: ready === REQUIRED_MODELS.length && reasons.length === 0,
    ready, total: REQUIRED_MODELS.length, summary: `${ready}/${REQUIRED_MODELS.length}`,
    missing_weights: [...new Set(missingWeights)], missing_sha256: [...new Set(missingSha256)],
    sha256_mismatch: [...new Set(sha256Mismatch)], below_real_floor: [...new Set(belowRealFloor)],
    symlink_escapes: [...new Set(symlinkEscapes)], models, reasons, blockers: codesOf(reasons),
  };
}

function evaluatePlatformAndPostgres(opts, verifiedDesktopSha256, hostPlatform, homeDirs) {
  const reasons = [];
  const fail = (code, detail) => addReason(reasons, code, 'tier3_real_full_8model_e2e', 'platform_and_postgres', detail);

  const pgLoaded = loadIsolatedJsonProof(opts.livePostgresProof, homeDirs, {
    tier: 'tier3_real_full_8model_e2e', gate: 'platform_and_postgres',
    inHomeCode: 'BLOCKED_LIVE_PG_PROOF_IN_HOME', invalidCode: 'BLOCKED_NO_LIVE_PG', label: 'Live PostgreSQL proof',
  });
  reasons.push(...pgLoaded.reasons);
  let pgValid = false, pgEvidenceKind = null;
  if (pgLoaded.valid_json && pgLoaded.data) {
    const d = pgLoaded.data;
    if (typeof d.evidenceKind === 'string' && ALLOWED_EVIDENCE_KINDS.includes(d.evidenceKind)) pgEvidenceKind = d.evidenceKind;
    const pgEngine = typeof d.engine === 'string' ? d.engine.trim().toLowerCase() : 'postgresql';
    const nonMockEngine = !['pglite', 'sqlite', 'mock', 'in-memory'].includes(pgEngine);
    const migOk = typeof d.migrationSha256 === 'string' && SHA256_HEX_RE.test(d.migrationSha256.trim());
    pgValid = Boolean(d.verdict === 'PROVEN' && pgEvidenceKind && migOk && d.rlsCrossTenantBlocked === true && nonMockEngine);
    if (!pgValid) fail('BLOCKED_NO_LIVE_PG', 'Live PostgreSQL proof failed RLS cross-tenant, migration SHA-256, or real PostgreSQL engine verification.');
  }

  const rtLoaded = loadIsolatedJsonProof(opts.platformRuntimeProof, homeDirs, {
    tier: 'tier3_real_full_8model_e2e', gate: 'platform_and_postgres',
    inHomeCode: 'BLOCKED_PLATFORM_PROOF_IN_HOME', invalidCode: 'BLOCKED_PLATFORM_RUNTIME_UNPROVEN', label: 'Platform 8-model runtime proof',
  });
  reasons.push(...rtLoaded.reasons);
  let rtValid = false, rtEvidenceKind = null;
  if (rtLoaded.valid_json && rtLoaded.data) {
    const d = rtLoaded.data;
    if (typeof d.evidenceKind === 'string' && ALLOWED_EVIDENCE_KINDS.includes(d.evidenceKind)) rtEvidenceKind = d.evidenceKind;
    const proofDesktopSha = typeof d.desktopArtifactSha256 === 'string' ? d.desktopArtifactSha256.trim() : '';
    const shaMatches = Boolean(SHA256_HEX_RE.test(proofDesktopSha) && verifiedDesktopSha256 && proofDesktopSha.toLowerCase() === verifiedDesktopSha256.toLowerCase());
    const modelsSet = new Set(Array.isArray(d.verifiedModels) ? d.verifiedModels : []);
    rtValid = Boolean(
      d.verdict === 'PROVEN' && rtEvidenceKind && d.hostPlatform === hostPlatform &&
      shaMatches && d.simulatedInferenceCount === 0 && REQUIRED_MODELS.every((m) => modelsSet.has(m)),
    );
    if (!rtValid) fail('BLOCKED_PLATFORM_RUNTIME_UNPROVEN', 'Platform runtime proof failed desktop SHA-256 binding, hostPlatform match, 0 simulated inferences, or 8-model coverage.');
  }

  let winValid = hostPlatform === 'win32' && !opts.windowsHostProof;
  let winEvidenceKind = winValid ? 'real-host' : null;
  if (!winValid) {
    const winLoaded = loadIsolatedJsonProof(opts.windowsHostProof, homeDirs, {
      tier: 'tier3_real_full_8model_e2e', gate: 'platform_and_postgres',
      inHomeCode: 'BLOCKED_WINDOWS_HOST_PROOF_IN_HOME', invalidCode: 'BLOCKED_NO_WINDOWS_HOST', label: 'Windows host execution proof',
    });
    reasons.push(...winLoaded.reasons);
    if (winLoaded.valid_json && winLoaded.data) {
      const d = winLoaded.data;
      if (typeof d.evidenceKind === 'string' && ALLOWED_EVIDENCE_KINDS.includes(d.evidenceKind)) winEvidenceKind = d.evidenceKind;
      const winSha = typeof d.artifactSha256 === 'string' ? d.artifactSha256.trim() : '';
      winValid = Boolean(d.verdict === 'PROVEN' && winEvidenceKind && d.osPlatform === 'win32' && SHA256_HEX_RE.test(winSha));
      if (!winValid) fail('BLOCKED_NO_WINDOWS_HOST', 'Windows host proof failed osPlatform=win32 or artifactSha256 validation.');
    }
  }

  return {
    pass: reasons.length === 0, host_platform: hostPlatform,
    live_postgres_proof: { provided: pgLoaded.provided, valid: pgValid, evidence_kind: pgEvidenceKind },
    platform_runtime_proof: { provided: rtLoaded.provided, valid: rtValid, evidence_kind: rtEvidenceKind },
    windows_host_proof: { required: hostPlatform !== 'win32', valid: winValid, evidence_kind: winEvidenceKind },
    reasons, blockers: codesOf(reasons),
  };
}

function evaluateTier1BrowserSynthetic(opts, versionGate, safetyReasons, homeDirs) {
  const reasons = [...safetyReasons];
  if (!versionGate.pass) {
    for (const r of versionGate.reasons) addReason(reasons, r.code, 'tier1_browser_synthetic', 'version_parity', r.detail);
  }
  const harness = typeof opts.runtimeHarness === 'string' ? opts.runtimeHarness.trim() : null;
  if (harness !== null && !ALLOWED_RUNTIME_HARNESSES.includes(harness)) {
    addReason(reasons, 'BLOCKED_INVALID_RUNTIME_HARNESS', 'tier1_browser_synthetic', 'tier1_harness', `Invalid --runtime-harness '${harness}'.`);
  }
  let tier1ProofValid = false;
  if (opts.tier1Proof) {
    const t1Loaded = loadIsolatedJsonProof(opts.tier1Proof, homeDirs, {
      tier: 'tier1_browser_synthetic', gate: 'tier1_proof',
      inHomeCode: 'BLOCKED_TIER1_PROOF_IN_HOME', invalidCode: 'BLOCKED_TIER1_PROOF_INVALID', label: 'Tier 1 synthetic browser proof',
    });
    reasons.push(...t1Loaded.reasons);
    if (t1Loaded.valid_json && t1Loaded.data) {
      const d = t1Loaded.data;
      tier1ProofValid = Boolean(d.verdict === 'PROVEN' && d.headlessChrome === true && d.rustCore === true && d.syntheticMockAsrLlm === true);
      if (!tier1ProofValid) addReason(reasons, 'BLOCKED_TIER1_PROOF_INVALID', 'tier1_browser_synthetic', 'tier1_proof', 'Tier 1 proof schema invalid.');
    }
  } else if (!harness) {
    addReason(reasons, 'BLOCKED_TIER1_UNVERIFIED', 'tier1_browser_synthetic', 'tier1_proof', 'Neither --tier1-proof nor --runtime-harness provided for Tier 1.');
  }
  const pass = reasons.length === 0;
  return {
    tier: 'tier1_browser_synthetic', status: pass ? 'READY' : 'BLOCKED', pass,
    notRealDesktopE2E: true, notReal8ModelE2E: true, promotableToTier2: false, promotableToTier3: false,
    runtime_harness: harness, tier1_proof_verified: tier1ProofValid,
    description: 'Headless Chrome / Rust Core + synthetic mock ASR/LLM integration only; NEVER promoted to desktop GUI or real 8-model E2E.',
    blockingReasons: reasons, blockers: codesOf(reasons),
  };
}

export function evaluateM3Preflight(opts, homeDirs = getRealHomeDirs(), hostPlatform = process.platform) {
  if (Array.isArray(opts.cliErrors) && opts.cliErrors.length > 0) {
    const cliReasons = opts.cliErrors.map((err) => ({ code: 'BLOCKED_INVALID_CLI_ARGS', tier: 'cli', gate: 'cli_args', detail: err }));
    const mkBlocked = (tier, extra = {}) => ({ tier, status: 'BLOCKED', pass: false, ...extra, blockingReasons: cliReasons, blockers: ['BLOCKED_INVALID_CLI_ARGS'] });
    return {
      schema_version: '3.1-g03', verdict: 'BLOCKED', exit_code: 2, exitCode: 2,
      synthetic_evidence: Boolean(opts.syntheticFixtureMode), blockingReasons: cliReasons,
      blockers: ['BLOCKED_INVALID_CLI_ARGS'], cli_errors: [...opts.cliErrors],
      tiers: {
        tier1_browser_synthetic: mkBlocked('tier1_browser_synthetic', { notRealDesktopE2E: true, notReal8ModelE2E: true, promotableToTier2: false, promotableToTier3: false }),
        tier2_isolated_desktop_candidate: mkBlocked('tier2_isolated_desktop_candidate'),
        tier3_real_full_8model_e2e: mkBlocked('tier3_real_full_8model_e2e', { requiresTier2Ready: true }),
      },
    };
  }

  const repoState = resolveSafeRepoRoot(opts.repoRoot, homeDirs);
  const versionGate = evaluateVersionParity(repoState, opts);
  const artifactsGate = evaluateCompiledArtifacts(opts, homeDirs);
  const aidtThinGate = evaluateAidtAndThinClient(repoState, opts, homeDirs);
  const isolationGate = evaluateIsolationAndSeatbelt(repoState, opts, homeDirs);
  const verifiedDesktopSha = artifactsGate.artifacts.desktop?.sha256_matched ? artifactsGate.artifacts.desktop.actual_sha256 : null;
  const platformPgGate = evaluatePlatformAndPostgres(opts, verifiedDesktopSha, hostPlatform, homeDirs);

  const declaredEvidenceKinds = [
    artifactsGate.evidence_kind, aidtThinGate.evidence_kind,
    isolationGate.seatbelt_kernel_proof.evidence_kind,
    platformPgGate.live_postgres_proof.evidence_kind,
    platformPgGate.platform_runtime_proof.evidence_kind,
    platformPgGate.windows_host_proof.evidence_kind,
  ].filter((k) => typeof k === 'string');

  const isSynthetic = Boolean(opts.syntheticFixtureMode) || declaredEvidenceKinds.some((k) => k !== 'real-host');
  const allowSyntheticVerdict = Boolean(opts.allowSyntheticVerdict);
  const weightsGate = evaluateEightModelWeights(opts.modelsDir, homeDirs, !isSynthetic);

  const safetyReasons = [
    ...versionGate.reasons, ...artifactsGate.reasons, ...aidtThinGate.reasons,
    ...isolationGate.reasons, ...weightsGate.reasons, ...platformPgGate.reasons,
  ].filter((r) => r.code === 'BLOCKED_HOME_BOUNDARY_VIOLATION' || r.code === 'BLOCKED_SYMLINK_ESCAPE' || r.code.endsWith('_IN_HOME'));

  const tier1 = evaluateTier1BrowserSynthetic(opts, versionGate, safetyReasons, homeDirs);
  const syntheticReasons = [];
  if (isSynthetic && !allowSyntheticVerdict) {
    addReason(
      syntheticReasons, 'BLOCKED_SYNTHETIC_EVIDENCE_NOT_REAL_E2E',
      'tier3_real_full_8model_e2e', 'evidence_authenticity',
      'Synthetic fixture evidence can NEVER be promoted to real full 8-model E2E readiness.',
    );
  }

  const tier2Reasons = [];
  for (const r of [...safetyReasons, ...versionGate.reasons, ...artifactsGate.reasons, ...aidtThinGate.reasons, ...isolationGate.reasons, ...syntheticReasons]) {
    addReason(tier2Reasons, r.code, 'tier2_isolated_desktop_candidate', r.gate, r.detail);
  }
  const tier2Pass = tier2Reasons.length === 0;
  const tier2 = {
    tier: 'tier2_isolated_desktop_candidate',
    status: !tier2Pass ? 'BLOCKED' : isSynthetic ? 'SYNTHETIC_VERIFIED' : 'READY',
    pass: tier2Pass, synthetic_evidence: isSynthetic, notReal8ModelE2E: true, promotableToReal8ModelE2E: false,
    version_parity_verified: versionGate.pass, verified_version: versionGate.pass ? versionGate.expected_version : null,
    compiled_artifacts_verified: artifactsGate.pass,
    aidt_assets_verified:
      aidtThinGate.aidt_assets.total_files >= AIDT_ASSET_THRESHOLDS.total_files &&
      aidtThinGate.aidt_assets.zero_byte_files === 0 && aidtThinGate.aidt_assets.symlinks === 0,
    aidt_assets_total: aidtThinGate.aidt_assets.total_files,
    thin_client_receipt_verified: aidtThinGate.thin_client_receipt.valid,
    isolated_data_dir_canonical: isolationGate.data_dir.canonical_path,
    seatbelt_kernel_proof_verified: isolationGate.seatbelt_kernel_proof.valid,
    blockingReasons: tier2Reasons, blockers: codesOf(tier2Reasons),
  };

  const tier3Reasons = [];
  for (const r of [...tier2Reasons, ...weightsGate.reasons, ...platformPgGate.reasons, ...syntheticReasons]) {
    addReason(tier3Reasons, r.code, 'tier3_real_full_8model_e2e', r.gate, r.detail);
  }
  const tier3Pass = tier2.pass && tier3Reasons.length === 0;
  const tier3 = {
    tier: 'tier3_real_full_8model_e2e',
    status: !tier3Pass ? 'BLOCKED' : isSynthetic ? 'SYNTHETIC_VERIFIED' : 'READY',
    pass: tier3Pass, requiresTier2Ready: true, synthetic_evidence: isSynthetic,
    models_ready: weightsGate.summary,
    live_postgres_proven: platformPgGate.live_postgres_proof.valid,
    platform_runtime_proven: platformPgGate.platform_runtime_proof.valid,
    windows_host_proven: platformPgGate.windows_host_proof.valid,
    host_platform: hostPlatform,
    blockingReasons: tier3Reasons, blockers: codesOf(tier3Reasons),
  };

  let verdict = 'BLOCKED', exitCode = 2;
  if (tier3.pass && !isSynthetic) { verdict = 'READY_FOR_REAL_E2E'; exitCode = 0; }
  else if (tier3.pass && isSynthetic && allowSyntheticVerdict) { verdict = 'SYNTHETIC_GATE_VERIFIED_NOT_REAL_E2E'; exitCode = 0; }

  return {
    schema_version: '3.1-g03', verdict, exit_code: exitCode, exitCode,
    synthetic_evidence: isSynthetic, allow_synthetic_verdict: allowSyntheticVerdict,
    blockingReasons: tier3Reasons, blockers: codesOf(tier3Reasons),
    tiers: {
      tier1_browser_synthetic: tier1,
      tier2_isolated_desktop_candidate: tier2,
      tier3_real_full_8model_e2e: tier3,
    },
    gates: {
      version_parity: versionGate, compiled_artifacts: artifactsGate,
      aidt_and_thin_client: aidtThinGate, isolation_and_seatbelt: isolationGate,
      eight_model_weights: weightsGate, platform_and_postgres: platformPgGate,
    },
  };
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const report = evaluateM3Preflight(opts);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  process.exitCode = report.exit_code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
