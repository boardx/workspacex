/**
 * Restore data from a backup — **the path for migrating machines or recovering from an incident**.
 *
 * ## Why this is essential
 * R1 built backup, which is only half the story: exporting without importing still locks users to
 * one machine. The highest-severity complaints in competitive research share this shape — Apple
 * Notes has no real "export all" (one note at a time), and Bear stores notes in opaque SQLite rows
 * unreachable by backup tools. Scorecard dimension 5's 9/10 bar requires "one-click reveal data
 * location / export / **import**".
 *
 * ## Three non-negotiable rules
 *
 * **1. Verify before writing.** If verification fails, never start — never discover corruption
 * half-way through writing. Reuses backup's own per-file sha256 + size check (`verifyBackup`).
 *
 * **2. Never overwrite silently.** Existing data is **moved aside** with a timestamped name rather
 * than deleted. A "restore" that irreversibly destroys current data is worse than no restore.
 * Logseq's lesson (plain files in architecture, still lost a month of notes): "data is intact" is
 * a runtime invariant enforced at every step, not a promise.
 *
 * **3. Verify row counts after restore.** An unverified restore is the same trap as an unverified
 * backup: it claims "success" when data failed to come back. Compare every table against the
 * manifest's recorded row counts.
 */

import { copyFile, lstat, mkdir, readFile, readdir, realpath, rename, rm, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isSafeRelativeEntryPath, verifyBackup, type BackupManifest } from "./backup";

export interface RestoreOptions {
  /** Backup directory containing `manifest.json`, `database.tar.gz`, and `objects/`. */
  readonly backupDir: string;
  /** Target data directory (parent of `paths.pgData(c)`); restore writes `pgdata` and `objects` under it. */
  readonly dataDir: string;
  /** Supplied by caller to materialize a database snapshot into `pgDataDir` (injectable for tests). */
  readonly writeDatabase: (pgDataDir: string, dump: Uint8Array) => Promise<void>;
  /** Count rows in a table after restore; return null if the table does not exist. */
  readonly countRows: (table: string) => Promise<number | null>;
  readonly log?: (line: string) => void;
  readonly now?: Date;
}

export type RestoreResult =
  | {
      ok: true;
      /** Where previous pgdata was moved — must be told to the user so "moved aside" never feels like "lost". */
      readonly movedAsideTo: string | null;
      /** Where previous objects were moved — null when there were no existing uploaded files. */
      readonly movedObjectsAsideTo: string | null;
      readonly manifest: BackupManifest;
      readonly verified: Readonly<Record<string, { expected: number; actual: number | null }>>;
    }
  | { ok: false; readonly reason: string };

/** Name for moved-aside old data. Timestamped so names are never reused. */
export function replacedDirName(base: string, now: Date = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${base}.replaced-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
}

async function exists(p: string): Promise<boolean> {
  try { await stat(p); return true; } catch { return false; }
}

/** Whether a directory has any entries. Empty directories do not count as existing data worth moving aside. */
async function hasContent(p: string): Promise<boolean> {
  try { return (await readdir(p)).length > 0; } catch { return false; }
}

/**
 * Move an existing directory aside to a unique timestamped sibling path without ever overwriting
 * an existing moved-aside directory (even for same-second restores).
 */
async function moveAside(sourceDir: string, now: Date): Promise<string> {
  const baseName = replacedDirName(sourceDir, now);
  for (let suffix = 1; suffix <= 10_000; suffix += 1) {
    const candidate = suffix === 1 ? baseName : `${baseName}-${suffix}`;
    if (await exists(candidate)) continue;
    try {
      await rename(sourceDir, candidate);
      return candidate;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException)?.code;
      if (code === "EEXIST" || code === "ENOTEMPTY") continue;
      throw e;
    }
  }
  throw new Error(`无法为 ${sourceDir} 分配唯一的挪移目录`);
}

async function rollbackDir(
  targetDir: string,
  movedFrom: string | null,
): Promise<{ rolledBack: boolean; preservedAt: string | null }> {
  try {
    await rm(targetDir, { recursive: true, force: true });
  } catch {
    return { rolledBack: false, preservedAt: movedFrom };
  }
  if (movedFrom === null) {
    return { rolledBack: true, preservedAt: null };
  }
  try {
    await rename(movedFrom, targetDir);
    return { rolledBack: true, preservedAt: null };
  } catch {
    return { rolledBack: false, preservedAt: movedFrom };
  }
}

export async function restoreBackup(o: RestoreOptions): Promise<RestoreResult> {
  const log = o.log ?? (() => {});
  const now = o.now ?? new Date();

  // 1. Verify before writing. Never start if verification fails.
  log("[restore] 正在校验这份备份…");
  const v = await verifyBackup(o.backupDir);
  if (!v.ok) return { ok: false, reason: `这份备份没通过校验，没有动你现在的数据：${v.reason}` };
  const manifest = v.manifest;
  /*
    ⚠ Do **not** re-check `formatVersion` here: `verifyBackup` already checks it and rejects above.
    An earlier version duplicated that check here and deleting it still left tests green — an
    untested branch is dead complexity. Keep the check in `verifyBackup` only.
  */

  if (!manifest.entries.some((e) => e.path === "database.tar.gz")) {
    return { ok: false, reason: "这份备份清单里缺少 database.tar.gz，没有动你现在的数据" };
  }

  let dump: Uint8Array;
  try {
    dump = await readFile(join(o.backupDir, "database.tar.gz"));
  } catch (e) {
    return { ok: false, reason: `读不到备份里的数据库文件：${e instanceof Error ? e.message : String(e)}` };
  }

  // 2. Never overwrite silently: move BOTH existing pgdata and objects aside without deleting.
  const pgDataDir = join(o.dataDir, "pgdata");
  const objectsDir = join(o.dataDir, "objects");
  let movedAsideTo: string | null = null;
  let movedObjectsAsideTo: string | null = null;

  if (await hasContent(pgDataDir)) {
    try {
      movedAsideTo = await moveAside(pgDataDir, now);
    } catch (e) {
      return { ok: false, reason: `挪不开现有数据，恢复中止，你的数据没有被改动：${e instanceof Error ? e.message : String(e)}` };
    }
    log(`[restore] 原来的数据库已挪到 ${movedAsideTo}（没有删除）`);
  }

  if (await hasContent(objectsDir)) {
    try {
      movedObjectsAsideTo = await moveAside(objectsDir, now);
    } catch (e) {
      if (movedAsideTo !== null) {
        await rename(movedAsideTo, pgDataDir).catch(() => undefined);
      }
      return {
        ok: false,
        reason: `挪不开现有上传文件，恢复中止，你的数据没有被改动：${e instanceof Error ? e.message : String(e)}`,
      };
    }
    log(`[restore] 原来的上传文件已挪到 ${movedObjectsAsideTo}（没有删除）`);
  }

  const rollbackAll = async (): Promise<string> => {
    const pgRb = await rollbackDir(pgDataDir, movedAsideTo);
    const objRb = await rollbackDir(objectsDir, movedObjectsAsideTo);
    if (pgRb.rolledBack && objRb.rolledBack) {
      return "原来的数据已自动回滚到原处，没有被删除。";
    }
    const locations: string[] = [];
    locations.push(`数据库在 ${pgRb.preservedAt ?? "原处"}`);
    locations.push(`上传文件在 ${objRb.preservedAt ?? "原处"}`);
    return `原来的数据没有被删除（${locations.join("，")}）。`;
  };

  try {
    await mkdir(o.dataDir, { recursive: true });
    await o.writeDatabase(pgDataDir, dump);
  } catch (e) {
    const recoveryNote = await rollbackAll();
    return { ok: false, reason: `写入数据库失败：${e instanceof Error ? e.message : String(e)}。${recoveryNote}` };
  }

  // Restore ONLY manifest-listed objects/* entries into a clean objectsDir (never blind cp).
  const objectEntries = manifest.entries.filter((entry) => entry.path.startsWith("objects/"));
  if (objectEntries.length > 0) {
    try {
      const realBackupRoot = await realpath(o.backupDir);
      const resolvedObjectsDir = resolve(objectsDir);
      await mkdir(resolvedObjectsDir, { recursive: true });
      for (const entry of objectEntries) {
        if (!isSafeRelativeEntryPath(entry.path)) {
          throw new Error(`清单里的附件路径不合法：${entry.path}`);
        }
        const relInsideObjects = entry.path.slice("objects/".length);
        if (relInsideObjects.length === 0) {
          throw new Error(`清单里的附件路径为空：${entry.path}`);
        }
        const srcPath = resolve(o.backupDir, entry.path);
        const ls = await lstat(srcPath);
        if (ls.isSymbolicLink() || !ls.isFile()) {
          throw new Error(`备份附件不是普通文件：${entry.path}`);
        }
        const realSrc = await realpath(srcPath);
        if (!realSrc.startsWith(`${realBackupRoot}${sep}`)) {
          throw new Error(`备份附件指向备份目录之外：${entry.path}`);
        }
        const destPath = resolve(resolvedObjectsDir, relInsideObjects);
        const destRel = relative(resolvedObjectsDir, destPath);
        if (destRel.length === 0 || destRel.startsWith("..") || isAbsolute(destRel)) {
          throw new Error(`目标附件路径越界：${entry.path}`);
        }
        await mkdir(dirname(destPath), { recursive: true });
        await copyFile(srcPath, destPath);
      }
    } catch (e) {
      const recoveryNote = await rollbackAll();
      return {
        ok: false,
        reason: `恢复上传文件失败：${e instanceof Error ? e.message : String(e)}。${recoveryNote}`,
      };
    }
  }

  // 3. Verify row counts after restore. An unverified restore is the same trap as an unverified backup.
  log("[restore] 正在逐张表核对行数…");
  const verified: Record<string, { expected: number; actual: number | null }> = {};
  const mismatched: string[] = [];
  for (const [table, expected] of Object.entries(manifest.rowCounts)) {
    const actual = await o.countRows(table).catch(() => null);
    verified[table] = { expected, actual };
    if (actual !== expected) mismatched.push(`${table}：清单说 ${expected}，读回来 ${actual ?? "读不到"}`);
  }
  if (mismatched.length > 0) {
    const recoveryNote = await rollbackAll();
    return {
      ok: false,
      reason: `数据读回来了，但和清单对不上：${mismatched.join("；")}。${recoveryNote}`,
    };
  }

  log("[restore] 恢复完成，行数与清单一致");
  return { ok: true, movedAsideTo, movedObjectsAsideTo, manifest, verified };
}

/**
 * One-step helper for shells: restore a backup directory into the local data dir.
 *
 * ⚠ **The stack must be stopped before calling this.** PGlite's `loadDataDir` is a creation-time
 * option and PGlite has single-session ownership — swapping the directory underneath a live
 * instance causes the classic corruption recorded in this repo.
 */
export async function restoreIntoDataDir(opts: {
  readonly backupDir: string;
  readonly dataDir: string;
  readonly postgresPort: number;
  readonly log?: (line: string) => void;
}): Promise<RestoreResult> {
  const { ensureDatabaseExists, restoreDatabaseDump, startPgliteServer } = await import("./pglite-server");
  const pgDataDir = join(opts.dataDir, "pgdata");
  const verifyRef: { current: Awaited<ReturnType<typeof startPgliteServer>> | null } = { current: null };
  try {
    return await restoreBackup({
      backupDir: opts.backupDir,
      dataDir: opts.dataDir,
      log: opts.log,
      writeDatabase: (dir, dump) => restoreDatabaseDump(dir, dump),
      countRows: async (table) => {
        // Open PGlite once across all receipt table checks (avoids 18x WASM cold boots)
        // and guarantee cleanup in the outer finally block.
        if (!verifyRef.current) {
          await ensureDatabaseExists(pgDataDir);
          verifyRef.current = await startPgliteServer({ dataDir: pgDataDir, port: opts.postgresPort, username: "postgres" });
        }
        return verifyRef.current.countRows(table);
      },
    });
  } finally {
    if (verifyRef.current) {
      await verifyRef.current.stop().catch(() => undefined);
    }
  }
}
