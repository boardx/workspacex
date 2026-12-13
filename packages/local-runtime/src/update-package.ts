/**
 * Offline updates: apply an update package, support rollback, and reject downgrades (#3872 R20).
 *
 * ## Why we need this, and why it does not wait on code-signing certificates
 *
 * Scorecard dim 8 (updates, rollback, accessibility) previously scored **4**, and the rule "any
 * dimension <=5 caps the overall score at 6" made it the sole ceiling even if all other nine
 * dimensions scored 10.
 *
 * Blaming the entire dimension on "blocked by signing" was too hasty. Breaking it down:
 *   · **Auto-update channel** requires signature verification — yes, needs a certificate.
 *   · **Offline update package / forward-versioned rollback / non-interrupting updates / keyboard
 *     accessibility** — none of these require a certificate.
 *
 * ## Unit of update is `Resources/bundle`, not the entire `.app`
 *
 * Replacing the Electron shell equals a reinstall and triggers Gatekeeper (which requires signing).
 * `bundle/` (source + `node_modules` for `apps/*` and `packages/*`) is what we iterate on every
 * release (~30% of artifact size), is **read at runtime by tsx**, and swapping it does not touch
 * signed executables.
 *
 * Trade-off to state plainly: **Electron shell, Ollama binary, and bundled models cannot be
 * updated via this path** — changes to those still require reinstalling. This is therefore an
 * "offline app-logic update", not a full auto-updater, and the UI must say so honestly.
 *
 * ## Three invariants
 *
 * 1. **Reject downgrades** unless explicitly rolling back. Compare semver numerically, not lexicographically.
 * 2. **Verify before touching disk**: every file in the manifest must match its sha256; zero bytes
 *    change on verification failure.
 * 3. **Keep the previous version**: before swapping in the new version, move the current bundle to
 *    `bundle.prev-<version>`. Rollback swaps it back and **records a new forward `applied` entry**
 *    rather than erasing history, keeping the audit trail readable.
 */
import { createHash } from "node:crypto";
import { createReadStream, cpSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { pipeline } from "node:stream/promises";

/** Manifest filename at the root of an update package. */
export const UPDATE_MANIFEST = "workspacex-update.json";

export interface UpdateManifest {
  readonly formatVersion: 1;
  /** Semver version; must be strictly greater than current to install. */
  readonly version: string;
  readonly createdAt: string;
  /** Which part this package replaces. Currently only `bundle`. */
  readonly payload: "bundle";
  /** Relative path -> sha256 digest. Verified per file before installation. */
  readonly files: Readonly<Record<string, string>>;
  /** One-sentence user-facing summary of what changed in this version. */
  readonly summary?: string;
}

/** Semver comparison: -1 / 0 / 1. Returns null on invalid input without guessing. */
export function compareVersions(a: string, b: string): -1 | 0 | 1 | null {
  const parse = (v: string): number[] | null => {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
    return m === null ? null : [Number(m[1]), Number(m[2]), Number(m[3])];
  };
  const pa = parse(a);
  const pb = parse(b);
  if (pa === null || pb === null) return null;
  for (let i = 0; i < 3; i++) {
    if (pa[i]! > pb[i]!) return 1;
    if (pa[i]! < pb[i]!) return -1;
  }
  return 0;
}

export type UpdateVerdict =
  | { readonly ok: true; readonly manifest: UpdateManifest }
  | { readonly ok: false; readonly reason: string };

/**
 * Read the manifest and check whether it can be installed. **Read-only; touches no files.**
 *
 * Checking and applying are separate so the user can see what the update is, how big it is, and
 * whether data is affected before confirming — same discipline as backup/restore.
 */
export async function inspectUpdate(dir: string, currentVersion: string): Promise<UpdateVerdict> {
  let manifest: UpdateManifest;
  try {
    manifest = JSON.parse(await readFile(join(dir, UPDATE_MANIFEST), "utf8")) as UpdateManifest;
  } catch {
    return { ok: false, reason: `这个目录里没有 ${UPDATE_MANIFEST}——它不是一个 WorkspaceX 更新包。` };
  }
  if (manifest.formatVersion !== 1) {
    return { ok: false, reason: `更新包的格式版本是 ${String(manifest.formatVersion)}，这个应用只认 1。多半是包比应用新，先换应用。` };
  }
  if (manifest.payload !== "bundle") {
    return { ok: false, reason: `这个包要替换的是「${String(manifest.payload)}」，而离线更新只能换应用逻辑（bundle）。Electron 外壳、本地模型、Ollama 二进制变了都要重新安装。` };
  }
  const cmp = compareVersions(manifest.version, currentVersion);
  if (cmp === null) {
    return { ok: false, reason: `版本号读不出来（包里是「${manifest.version}」，当前是「${currentVersion}」）。为了不装错，这里不做猜测。` };
  }
  if (cmp === 0) return { ok: false, reason: `这个包就是当前版本 ${currentVersion}，不用装。` };
  if (cmp < 0) {
    return {
      ok: false,
      reason: `这个包是 ${manifest.version}，比当前的 ${currentVersion} 旧——装它等于降级。`
        + `如果你想回到上一版，用「回滚到上一版」，那条路会保留这一版、并把回滚本身记成一次新的更新。`,
    };
  }
  if (Object.keys(manifest.files).length === 0) {
    return { ok: false, reason: "更新包的清单是空的，没有任何文件要装。" };
  }
  return { ok: true, manifest };
}

export async function sha256File(path: string): Promise<string> {
  const h = createHash("sha256");
  await pipeline(createReadStream(path), h);
  return h.digest("hex");
}

/**
 * Check whether a relative manifest path is safe: not absolute, and **no segment** equals `..`.
 * Names like `[[...slug]]`, `...rest`, and `a..b` are legitimate file/dir names, not traversal.
 */
export function isSafeRelativePath(rel: string): boolean {
  if (rel === "" || rel.startsWith("/") || rel.startsWith("\\") || /^[A-Za-z]:[\\/]/.test(rel)) return false;
  return !rel.split(/[\\/]/).some((seg) => seg === "..");
}

export interface VerifyResult {
  readonly ok: boolean;
  /** Mismatched files: path -> problem description. Empty means all passed. */
  readonly bad: Readonly<Record<string, string>>;
  readonly checked: number;
}

/**
 * Verify sha256 of every file in the manifest. **If anything fails, zero bytes are touched** —
 * same discipline as backup/restore.
 */
export async function verifyUpdatePayload(dir: string, manifest: UpdateManifest): Promise<VerifyResult> {
  const bad: Record<string, string> = {};
  let checked = 0;
  for (const [rel, want] of Object.entries(manifest.files)) {
    // Path traversal guard: update packages are untrusted input and must not write outside bundle.
    //
    // ⚠ Check by **path segment**, never substring `rel.includes("..")`. V1 used substring matching
    //   and rejected **every real update package** during device testing: Next.js optional catch-all
    //   routes use directory names like `[[...slug]]` (containing `...`), falsely flagging
    //   `apps/web/.next/server/app/api/copilotkit/[[...slug]]/route.js` as traversal.
    //   Unit tests only used simple paths and missed this until tested on a real build.
    if (!isSafeRelativePath(rel)) { bad[rel] = "清单里的路径不合法（绝对路径或含 .. 这一段）"; continue; }
    try {
      const got = await sha256File(join(dir, "payload", rel));
      checked += 1;
      if (got !== want) bad[rel] = `内容校验不通过（期望 ${want.slice(0, 12)}…，实际 ${got.slice(0, 12)}…）`;
    } catch {
      bad[rel] = "清单里有这个文件，包里没有";
    }
  }
  return { ok: Object.keys(bad).length === 0, bad, checked };
}

/** Every applied step is recorded — including rollbacks. Rollback moves forward rather than erasing history. */
export interface AppliedRecord {
  readonly at: string;
  readonly from: string;
  readonly to: string;
  readonly kind: "update" | "rollback";
  readonly keptAt: string | null;
}

export function rollbackTargetOf(history: readonly AppliedRecord[]): string | null {
  for (let i = history.length - 1; i >= 0; i--) {
    const r = history[i]!;
    if (r.kind === "update" && r.keptAt !== null) return r.from;
  }
  return null;
}

/**
 * ## Version must be carried by **the updated artifact itself** (#3872 R20 device-test finding)
 *
 * V1 used `app.getVersion()` as "current version" — which reads
 * `Contents/Resources/app/package.json`, whereas updates replace `Contents/Resources/bundle/`.
 * **Those are two different places**, and `bundle/package.json` is the monorepo root without a
 * `version` field.
 *
 * On a real device this caused three bugs invisible to unit tests:
 *   1. After installing 0.3.0, the app still reported 0.2.0;
 *   2. The same package could be **installed repeatedly** (current stayed 0.2.0), moving bundle to
 *      `bundle.prev-0.2.0` each time — **the second install overwrote the true original**;
 *   3. Downgrade rejection and forward rollback compared against an unchanging value and broke.
 *
 * Therefore the bundle carries its own version marker written during update. If absent (fresh
 * install), fall back to `shellVersion` without guessing.
 */
export const BUNDLE_VERSION_FILE = "workspacex-bundle.json";

export interface BundleVersionMarker {
  readonly version: string;
  /** How this bundle arrived: original installer, offline update, or rollback. */
  readonly origin: "installed" | "offline-update" | "rollback";
  readonly at: string;
}

/**
 * Current bundle version. `shellVersion` is the fallback when no marker exists — indicating the
 * bundle is still the original installer copy matching the shell version.
 */
export async function readBundleVersion(bundleDir: string, shellVersion: string): Promise<string> {
  try {
    const m = JSON.parse(await readFile(join(bundleDir, BUNDLE_VERSION_FILE), "utf8")) as BundleVersionMarker;
    return typeof m.version === "string" && compareVersions(m.version, "0.0.0") !== null ? m.version : shellVersion;
  } catch {
    return shellVersion;   // No marker = original installed copy
  }
}

export function bundleVersionMarker(version: string, origin: BundleVersionMarker["origin"]): string {
  return JSON.stringify({ version, origin, at: new Date().toISOString() } satisfies BundleVersionMarker, null, 2);
}


// ─────────────────────────────────────────────────────────────────────────────
// Core apply & rollback logic: shared by the desktop menu and CLI (#3872 R20 step 2)
//
// Extracted for two reasons:
//   1. Real-device tests need to run a full round-trip without clicking dialogs (same as R14);
//   2. V1 in `main.ts` had a real bug: when `cpSync` failed mid-copy, `bundle/` already existed
//      (half-new, half-old), while the restore check only ran if `bundle/` did not exist — so it
//      **did not restore** yet showed a dialog claiming "restored to previous version". The test
//      only grepped for `renameSync` and never simulated a mid-copy failure.
//
// Fix: copy into a staging directory first, then swap via two atomic renames on the same
// filesystem. A failed copy only deletes our staging dir; `bundle/` is untouched.
// ─────────────────────────────────────────────────────────────────────────────

/** Append a timestamp when target already exists so a kept previous version is **never overwritten**. */
function uniqueAside(base: string, now: Date): string {
  if (!existsSync(base)) return base;
  return `${base}-${now.toISOString().replace(/[:.]/g, "-")}`;
}

export function readHistory(path: string): AppliedRecord[] {
  try { return JSON.parse(readFileSync(path, "utf8")) as AppliedRecord[]; } catch { return []; }
}
function appendHistory(path: string, r: AppliedRecord): void {
  const h = readHistory(path);
  h.push(r);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, JSON.stringify(h, null, 2));
}

export type ApplyResult =
  | { readonly ok: true; readonly from: string; readonly to: string; readonly keptAt: string; readonly files: number }
  | { readonly ok: false; readonly reason: string; readonly touched: false };

export async function applyUpdate(o: {
  readonly bundleDir: string;
  readonly packageDir: string;
  readonly shellVersion: string;
  readonly historyPath: string;
  readonly now?: Date;
  /** Test seam: simulate a mid-copy failure. Production uses `cpSync`. */
  readonly copy?: (from: string, to: string) => void;
}): Promise<ApplyResult> {
  const now = o.now ?? new Date();
  const current = await readBundleVersion(o.bundleDir, o.shellVersion);
  const v = await inspectUpdate(o.packageDir, current);
  if (!v.ok) return { ok: false, reason: v.reason, touched: false };
  const check = await verifyUpdatePayload(o.packageDir, v.manifest);
  if (!check.ok) {
    const first = Object.entries(check.bad).slice(0, 3).map(([f, why]) => `${f}：${why}`).join("；");
    return { ok: false, reason: `更新包校验没通过（${String(Object.keys(check.bad).length)} 个文件）：${first}`, touched: false };
  }

  const staging = `${o.bundleDir}.staging-${now.getTime()}`;
  try {
    (o.copy ?? ((a, b) => cpSync(a, b, { recursive: true })))(join(o.packageDir, "payload"), staging);
    writeFileSync(join(staging, BUNDLE_VERSION_FILE), bundleVersionMarker(v.manifest.version, "offline-update"));
  } catch (e) {
    rmSync(staging, { recursive: true, force: true });   // Only remove the staging dir we just created
    return { ok: false, reason: `拷贝更新包失败，应用没有被改动：${e instanceof Error ? e.message : String(e)}`, touched: false };
  }

  // Staging is complete; swap via two renames. If the first fails nothing moved; if the second fails restore the old bundle.
  const keptAt = uniqueAside(`${o.bundleDir}.prev-${current}`, now);
  renameSync(o.bundleDir, keptAt);
  try {
    renameSync(staging, o.bundleDir);
  } catch (e) {
    renameSync(keptAt, o.bundleDir);
    rmSync(staging, { recursive: true, force: true });
    return { ok: false, reason: `换入新版本失败，已换回原版本：${e instanceof Error ? e.message : String(e)}`, touched: false };
  }
  appendHistory(o.historyPath, { at: now.toISOString(), from: current, to: v.manifest.version, kind: "update", keptAt });
  return { ok: true, from: current, to: v.manifest.version, keptAt, files: check.checked };
}

export type RollbackResult =
  | { readonly ok: true; readonly from: string; readonly to: string; readonly keptAt: string }
  | { readonly ok: false; readonly reason: string };

/**
 * Roll back to the most recent update whose preserved previous bundle still exists.
 *
 * Uses the **exact path recorded in history** rather than reconstructing from version — the
 * previous copy may have had a timestamp appended to avoid collision. Rollback moves forward: the
 * current version is also preserved and a `kind=rollback` record is appended.
 */
export async function rollbackBundle(o: {
  readonly bundleDir: string;
  readonly shellVersion: string;
  readonly historyPath: string;
  readonly now?: Date;
}): Promise<RollbackResult> {
  const now = o.now ?? new Date();
  const current = await readBundleVersion(o.bundleDir, o.shellVersion);
  const history = readHistory(o.historyPath);
  let rec: AppliedRecord | null = null;
  for (let i = history.length - 1; i >= 0; i--) {
    const r = history[i]!;
    if (r.kind === "update" && r.keptAt !== null && r.from !== current && existsSync(r.keptAt)) { rec = r; break; }
  }
  if (rec === null || rec.keptAt === null) {
    return { ok: false, reason: "没有可回滚的版本：还没装过离线更新，或上一版已经被清理掉了。" };
  }
  const asideNow = uniqueAside(`${o.bundleDir}.prev-${current}`, now);
  renameSync(o.bundleDir, asideNow);
  try {
    renameSync(rec.keptAt, o.bundleDir);
  } catch (e) {
    renameSync(asideNow, o.bundleDir);
    return { ok: false, reason: `回滚失败，已换回当前版本：${e instanceof Error ? e.message : String(e)}` };
  }
  writeFileSync(join(o.bundleDir, BUNDLE_VERSION_FILE), bundleVersionMarker(rec.from, "rollback"));
  appendHistory(o.historyPath, { at: now.toISOString(), from: current, to: rec.from, kind: "rollback", keptAt: asideNow });
  return { ok: true, from: current, to: rec.from, keptAt: asideNow };
}

/**
 * Package a directory into an update bundle: `<out>/payload/**` + manifest (per-file sha256).
 * Shared by release tooling and tests. The version marker file is excluded — it is written by the
 * app side and must not be overwritten by the package.
 */
export async function makeUpdatePackage(o: {
  readonly fromDir: string;
  readonly outDir: string;
  readonly version: string;
  readonly summary?: string;
}): Promise<UpdateManifest> {
  if (compareVersions(o.version, "0.0.0") === null) throw new Error(`版本号必须是 x.y.z：${o.version}`);
  const payload = join(o.outDir, "payload");
  cpSync(o.fromDir, payload, { recursive: true });
  rmSync(join(payload, BUNDLE_VERSION_FILE), { force: true });
  const files: Record<string, string> = {};
  const walk = async (d: string): Promise<void> => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isSymbolicLink()) continue;          // Skip symlinks: targets may lie outside the package
      if (e.isDirectory()) await walk(p);
      else if (e.isFile() && statSync(p).isFile()) files[relative(payload, p).split(sep).join("/")] = await sha256File(p);   // Always use `/` in manifest for cross-platform packages
    }
  };
  await walk(payload);
  const manifest: UpdateManifest = {
    formatVersion: 1, version: o.version, createdAt: new Date().toISOString(), payload: "bundle", files,
    ...(o.summary === undefined ? {} : { summary: o.summary }),
  };
  writeFileSync(join(o.outDir, UPDATE_MANIFEST), JSON.stringify(manifest, null, 2));
  return manifest;
}
