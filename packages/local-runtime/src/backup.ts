/**
 * Local edition data backup and verification.
 *
 * ## Why not just copy the directory
 * Running `cp -R pgdata` directly is a classic source of corruption for this class of app:
 * while the app is still writing, copying captures a torn state (the same failure mode as
 * "separating a hot journal from the main database" in SQLite's corruption guide,
 * <https://sqlite.org/howtocorrupt.html>). PGlite's own `dumpDataDir()` is produced by the
 * instance holding the database and yields a consistent snapshot — backups must go through it.
 *
 * ## Why include a manifest and verification
 * Scorecard dimension 5 requires that backups verify themselves. The highest-severity complaint
 * in competitive research is "data was lost or can no longer be opened", and the lesson from
 * Logseq is: **"data is persisted" is a runtime invariant that must be verified every time,
 * not an architectural assumption** — even with plain markdown files, lagging writes from an
 * in-memory store still lost users a month of notes.
 * Therefore we immediately re-read the backup and verify every sha256; any mismatch marks the
 * backup as **failed** instead of handing the user a file that only looks successful.
 *
 * ## Why models are excluded
 * The models directory is ~10 GB and can be re-downloaded; the user's irreplaceable data
 * (database + uploaded files) is only ~400 MB. Packing re-downloadable assets into backups
 * makes them too large for anyone to run — and a backup nobody runs is no backup at all.
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

/** Backup format version. The restore side uses this to check compatibility. */
export const BACKUP_FORMAT_VERSION = 1;

/** Entry required to be recorded in the manifest. */
export interface BackupEntry {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface BackupManifest {
  readonly formatVersion: number;
  readonly appVersion: string;
  readonly createdAt: string;
  readonly entries: readonly BackupEntry[];
  /**
   * Row counts of key tables. **This is a human-readable receipt**: users opening the manifest
   * can see "my 37 chats are in here" instead of only a hash. Also compared after restore.
   */
  readonly rowCounts: Readonly<Record<string, number>>;
  /** Explicitly lists what this backup does **not** include. */
  readonly excluded: readonly string[];
}

export async function sha256File(path: string): Promise<string> {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(path)) h.update(chunk as Buffer);
  return h.digest("hex");
}

/** Write a file and immediately record its size and digest. */
export async function writeEntry(destDir: string, name: string, bytes: Uint8Array): Promise<BackupEntry> {
  const full = join(destDir, name);
  await mkdir(join(full, ".."), { recursive: true });
  await writeFile(full, bytes);
  return { path: name, bytes: bytes.byteLength, sha256: await sha256File(full) };
}

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validate that a manifest entry path is a clean, normalized relative POSIX path with no
 * traversal (`..`, `.`), drive letters, backslashes, null bytes, or `manifest.json` itself.
 */
export function isSafeRelativeEntryPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  if (value.includes("\0") || value.includes("\\")) return false;
  if (value.startsWith("/") || value.endsWith("/") || isAbsolute(value)) return false;
  if (/^[A-Za-z]:/.test(value)) return false;
  if (value === "manifest.json") return false;
  const segments = value.split("/");
  return segments.every((seg) => seg.length > 0 && seg !== "." && seg !== "..");
}

function isPathWithinRoot(rootPath: string, candidatePath: string): boolean {
  const rel = relative(rootPath, candidatePath);
  return rel.length > 0 && !rel.startsWith("..") && !isAbsolute(rel);
}

/**
 * Recursively collect all non-directory entries (files and symlinks) under a backup directory
 * using `lstat` so symlinks are reported as-is and never followed outside the backup directory.
 */
async function collectBackupEntries(root: string, prefix = ""): Promise<readonly string[]> {
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const name of names) {
    const rel = prefix === "" ? name : `${prefix}/${name}`;
    const full = join(root, name);
    const s = await lstat(full).catch(() => null);
    if (s === null) continue;
    if (s.isDirectory() && !s.isSymbolicLink()) {
      out.push(...(await collectBackupEntries(full, rel)));
    } else {
      out.push(rel);
    }
  }
  return out;
}

/**
 * Re-read the backup and verify every entry. **This is part of the backup flow, not an optional
 * self-check** — if verification fails, report backup failure rather than giving the user a file
 * that only appears to have succeeded.
 */
export async function verifyBackup(destDir: string): Promise<
  { ok: true; manifest: BackupManifest } | { ok: false; reason: string }
> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(join(destDir, "manifest.json"), "utf8")) as unknown;
  } catch (e) {
    return { ok: false, reason: `读不到清单：${e instanceof Error ? e.message : String(e)}` };
  }

  if (!isPlainObject(raw)) {
    return { ok: false, reason: "清单格式无效：根节点必须是 JSON 对象" };
  }
  if (typeof raw.formatVersion !== "number" || !Number.isFinite(raw.formatVersion)) {
    return { ok: false, reason: `备份格式版本无效：${String(raw.formatVersion)}` };
  }
  if (raw.formatVersion !== BACKUP_FORMAT_VERSION) {
    return { ok: false, reason: `备份格式版本是 ${raw.formatVersion}，这个版本只认得 ${BACKUP_FORMAT_VERSION}` };
  }
  if (!Array.isArray(raw.entries)) {
    return { ok: false, reason: "清单格式无效：entries 必须是数组" };
  }
  if (raw.entries.length === 0) {
    return { ok: false, reason: "清单里一个文件都没有" };
  }
  if (!isPlainObject(raw.rowCounts)) {
    return { ok: false, reason: "清单格式无效：rowCounts 必须是对象" };
  }
  const validatedRowCounts: Record<string, number> = {};
  for (const [table, count] of Object.entries(raw.rowCounts)) {
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
      return { ok: false, reason: `清单格式无效：rowCounts.${table} 不是有效的非负整数` };
    }
    validatedRowCounts[table] = count;
  }
  if (raw.excluded !== undefined && (!Array.isArray(raw.excluded) || !raw.excluded.every((x) => typeof x === "string"))) {
    return { ok: false, reason: "清单格式无效：excluded 必须是字符串数组" };
  }

  const resolvedRoot = resolve(destDir);
  let realRoot: string;
  try {
    realRoot = await realpath(destDir);
  } catch (e) {
    return { ok: false, reason: `无法访问备份目录：${e instanceof Error ? e.message : String(e)}` };
  }

  const validatedEntries: BackupEntry[] = [];
  const listedPaths = new Set<string>();
  for (let i = 0; i < raw.entries.length; i += 1) {
    const item: unknown = raw.entries[i];
    if (!isPlainObject(item)) {
      return { ok: false, reason: `清单第 ${i + 1} 条文件记录格式无效` };
    }
    if (!isSafeRelativeEntryPath(item.path)) {
      return { ok: false, reason: `清单里的文件路径不合法：${String(item.path)}` };
    }
    if (listedPaths.has(item.path)) {
      return { ok: false, reason: `清单里有重复的文件条目：${item.path}` };
    }
    if (typeof item.bytes !== "number" || !Number.isSafeInteger(item.bytes) || item.bytes < 0) {
      return { ok: false, reason: `清单里 ${item.path} 的大小字段无效` };
    }
    if (typeof item.sha256 !== "string" || !SHA256_HEX_RE.test(item.sha256)) {
      return { ok: false, reason: `清单里 ${item.path} 的摘要格式无效` };
    }
    const candidateFull = resolve(resolvedRoot, item.path);
    if (!isPathWithinRoot(resolvedRoot, candidateFull)) {
      return { ok: false, reason: `清单里的文件路径越界：${item.path}` };
    }
    listedPaths.add(item.path);
    validatedEntries.push({ path: item.path, bytes: item.bytes, sha256: item.sha256 });
  }

  for (const e of validatedEntries) {
    const full = resolve(resolvedRoot, e.path);
    let ls: Awaited<ReturnType<typeof lstat>>;
    try {
      ls = await lstat(full);
    } catch {
      return { ok: false, reason: `清单里有 ${e.path}，但备份里没有这个文件` };
    }
    if (ls.isSymbolicLink() || !ls.isFile()) {
      return { ok: false, reason: `${e.path} 不是普通文件（拒绝符号链接或目录）` };
    }
    let realFile: string;
    try {
      realFile = await realpath(full);
    } catch {
      return { ok: false, reason: `清单里有 ${e.path}，但无法解析该文件路径` };
    }
    if (!realFile.startsWith(`${realRoot}${sep}`)) {
      return { ok: false, reason: `${e.path} 指向备份目录之外，已拒绝` };
    }
    if (ls.size !== e.bytes) {
      return { ok: false, reason: `${e.path} 大小对不上：清单说 ${e.bytes}，实际 ${ls.size}` };
    }
    let digest: string;
    try {
      digest = await sha256File(full);
    } catch (err) {
      return { ok: false, reason: `读取 ${e.path} 计算摘要失败：${err instanceof Error ? err.message : String(err)}` };
    }
    if (digest !== e.sha256) {
      return { ok: false, reason: `${e.path} 的内容与清单里的摘要对不上` };
    }
  }

  // Reject any unexpected unlisted files or symlinks inside the backup directory.
  const actualEntries = await collectBackupEntries(resolvedRoot);
  const unlisted = actualEntries.filter((rel) => rel !== "manifest.json" && !listedPaths.has(rel));
  if (unlisted.length > 0) {
    return {
      ok: false,
      reason: `备份目录中存在未在清单登记的多余文件：${unlisted.sort().join(", ")}`,
    };
  }

  const manifest: BackupManifest = {
    formatVersion: raw.formatVersion,
    appVersion: typeof raw.appVersion === "string" ? raw.appVersion : "",
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : "",
    entries: validatedEntries,
    rowCounts: validatedRowCounts,
    excluded: Array.isArray(raw.excluded) ? (raw.excluded as string[]) : [],
  };
  return { ok: true, manifest };
}

/** Backup directory name with timestamp to avoid overwriting previous backups. Never overwriting is basic backup etiquette. */
export function backupDirName(now: Date = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  return `workspacex-backup-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
}

/** Recursively collect all files under a directory (relative paths); empty directories produce no entries. */
export async function collectFiles(root: string, prefix = ""): Promise<readonly string[]> {
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const name of names) {
    const rel = prefix === "" ? name : `${prefix}/${name}`;
    const full = join(root, name);
    const s = await stat(full).catch(() => null);
    if (s === null) continue;
    if (s.isDirectory()) out.push(...(await collectFiles(full, rel)));
    else out.push(rel);
  }
  return out;
}

/**
 * Human-readable byte size. The backup UI should say "about 380 MB", not 398458880.
 */
export function humanBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

/**
 * Tables listed on the receipt. **Chosen to be recognizable to users** — seeing "37 chat_threads"
 * reassures them the backup is intact, whereas `pg_largeobject 12 rows` does not. Missing tables
 * are recorded truthfully as absent rather than fabricating 0.
 */
export const RECEIPT_TABLES = [
  "organizations", "projects", "chat_threads", "chat_messages",
  "artifacts", "agents", "skills", "canvas_templates", "agent_runs",
] as const;

export interface CreateBackupOptions {
  /** User-selected target directory; the backup creates a timestamped subdirectory inside it. */
  readonly destRoot: string;
  readonly appVersion: string;
  /** Provided by the PGlite owner; must be a consistent snapshot (`dumpDataDir`). */
  readonly dumpDatabase: () => Promise<Uint8Array>;
  /** Return null when the table does not exist; do not return 0. */
  readonly countRows: (table: string) => Promise<number | null>;
  /** Directory containing uploaded files; treated as empty if absent. */
  readonly objectsDir: string;
  readonly log?: (line: string) => void;
  readonly now?: Date;
  /**
   * Test-only injection hook; defaults to `verifyBackup` above.
   *
   * Why it is needed: nothing external modifies the files after `createBackup` writes them, so in
   * tests verification **always passes** — leaving the "verification failure must fail the backup"
   * wiring untested. Verified empirically: deleting the verify call in `createBackup` still left
   * all 13 tests green. The verifier itself is tested against real files; this tests the **wiring**.
   */
  readonly verify?: (dir: string) => Promise<{ ok: true; manifest: BackupManifest } | { ok: false; reason: string }>;
}

export type CreateBackupResult =
  | { ok: true; dir: string; manifest: BackupManifest; totalBytes: number }
  | { ok: false; reason: string };

/**
 * Atomically reserve a brand-new backup directory inside `destRoot`.
 * Uses non-recursive `mkdir` so same-second or concurrent backups never collide or overwrite
 * an existing backup directory.
 */
async function createUniqueBackupDir(destRoot: string, baseName: string): Promise<string> {
  await mkdir(destRoot, { recursive: true });
  for (let suffix = 1; suffix <= 10_000; suffix += 1) {
    const candidate = join(destRoot, suffix === 1 ? baseName : `${baseName}-${suffix}`);
    try {
      await mkdir(candidate, { recursive: false });
      return candidate;
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === "EEXIST") continue;
      throw e;
    }
  }
  throw new Error(`无法在 ${destRoot} 下分配唯一的备份目录名（基名：${baseName}）`);
}

export async function createBackup(o: CreateBackupOptions): Promise<CreateBackupResult> {
  const log = o.log ?? (() => {});
  const dir = await createUniqueBackupDir(o.destRoot, backupDirName(o.now));

  const entries: BackupEntry[] = [];
  log("[backup] 正在从数据库取一致快照…");
  let dump: Uint8Array;
  try {
    dump = await o.dumpDatabase();
  } catch (e) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    return { ok: false, reason: `取数据库快照失败：${e instanceof Error ? e.message : String(e)}` };
  }
  entries.push(await writeEntry(dir, "database.tar.gz", dump));
  log(`[backup] 数据库 ${humanBytes(dump.byteLength)}`);

  const objectFiles = await collectFiles(o.objectsDir);
  for (const rel of objectFiles) {
    const bytes = await readFile(join(o.objectsDir, rel));
    entries.push(await writeEntry(dir, `objects/${rel}`, bytes));
  }
  log(`[backup] 上传的文件 ${objectFiles.length} 个`);

  const rowCounts: Record<string, number> = {};
  const missing: string[] = [];
  for (const t of RECEIPT_TABLES) {
    const n = await o.countRows(t).catch(() => null);
    if (n === null) missing.push(t);
    else rowCounts[t] = n;
  }
  if (missing.length > 0) log(`[backup] 这些表不在库里，收据上不列：${missing.join(", ")}`);

  const manifest: BackupManifest = {
    formatVersion: BACKUP_FORMAT_VERSION,
    appVersion: o.appVersion,
    createdAt: (o.now ?? new Date()).toISOString(),
    entries,
    rowCounts,
    excluded: [
      "本机下载的模型（可重新获取，通常 10 GB 左右）",
      "运行日志",
      "本地账号密码（secrets.json，换机后由新安装重新生成）",
    ],
  };
  await writeFile(join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  log("[backup] 正在重读并逐个核对摘要…");
  const v = await (o.verify ?? verifyBackup)(dir);
  if (!v.ok) return { ok: false, reason: `备份写出来了但校验没过：${v.reason}` };

  const totalBytes = entries.reduce((s, e) => s + e.bytes, 0);
  log(`[backup] 完成并校验通过：${dir}（${humanBytes(totalBytes)}）`);
  return { ok: true, dir, manifest, totalBytes };
}
