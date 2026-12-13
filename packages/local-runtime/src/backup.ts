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
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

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

/**
 * Re-read the backup and verify every entry. **This is part of the backup flow, not an optional
 * self-check** — if verification fails, report backup failure rather than giving the user a file
 * that only appears to have succeeded.
 */
export async function verifyBackup(destDir: string): Promise<
  { ok: true; manifest: BackupManifest } | { ok: false; reason: string }
> {
  let manifest: BackupManifest;
  try {
    manifest = JSON.parse(await readFile(join(destDir, "manifest.json"), "utf8")) as BackupManifest;
  } catch (e) {
    return { ok: false, reason: `读不到清单：${e instanceof Error ? e.message : String(e)}` };
  }
  if (manifest.formatVersion !== BACKUP_FORMAT_VERSION) {
    return { ok: false, reason: `备份格式版本是 ${manifest.formatVersion}，这个版本只认得 ${BACKUP_FORMAT_VERSION}` };
  }
  if (!Array.isArray(manifest.entries) || manifest.entries.length === 0) {
    return { ok: false, reason: "清单里一个文件都没有" };
  }
  for (const e of manifest.entries) {
    const full = join(destDir, e.path);
    let size: number;
    try {
      size = (await stat(full)).size;
    } catch {
      return { ok: false, reason: `清单里有 ${e.path}，但备份里没有这个文件` };
    }
    if (size !== e.bytes) {
      return { ok: false, reason: `${e.path} 大小对不上：清单说 ${e.bytes}，实际 ${size}` };
    }
    if ((await sha256File(full)) !== e.sha256) {
      return { ok: false, reason: `${e.path} 的内容与清单里的摘要对不上` };
    }
  }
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

export async function createBackup(o: CreateBackupOptions): Promise<CreateBackupResult> {
  const log = o.log ?? (() => {});
  const dir = join(o.destRoot, backupDirName(o.now));
  await mkdir(dir, { recursive: true });

  const entries: BackupEntry[] = [];
  log("[backup] 正在从数据库取一致快照…");
  let dump: Uint8Array;
  try {
    dump = await o.dumpDatabase();
  } catch (e) {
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
