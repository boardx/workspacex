import { lstat } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

type ReceiptVersion = { name: string; contents: string };
const requireBuiltin = createRequire(import.meta.url);

/** Local NTFS does not provide the POSIX directory sync used by the server outbox. */
export class SqliteCreditReceipts {
  private readonly path: string;

  constructor(directory: string) {
    this.path = join(directory, "journal.sqlite");
  }

  private async open(): Promise<DatabaseSync> {
    for (const suffix of ["", "-wal", "-shm"]) {
      const entry = await lstat(this.path + suffix).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (entry && (!entry.isFile() || entry.nlink !== 1)) throw new Error("credit_spool_invalid_journal_file");
    }
    const { DatabaseSync } = requireBuiltin("node:sqlite") as typeof import("node:sqlite");
    const db = new DatabaseSync(this.path);
    try {
      db.exec("PRAGMA busy_timeout = 1000");
      if (db.prepare("PRAGMA journal_mode = WAL").get()?.journal_mode !== "wal") {
        throw new Error("credit_spool_durable_mode_unavailable");
      }
      db.exec(`
        PRAGMA synchronous = FULL;
        CREATE TABLE IF NOT EXISTS starts (request_key TEXT PRIMARY KEY, subject TEXT NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS versions (
          request_key TEXT NOT NULL, name TEXT NOT NULL, contents TEXT NOT NULL,
          PRIMARY KEY (request_key, name)
        ) STRICT;
      `);
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  private async write<T>(operation: (db: DatabaseSync) => T): Promise<T> {
    const db = await this.open();
    try {
      db.exec("BEGIN IMMEDIATE");
      const result = operation(db);
      db.exec("COMMIT");
      return result;
    } finally {
      // Closing a connection with an open transaction rolls back interrupted writes.
      db.close();
    }
  }

  async reserve(key: string, subject: string, maximum: number): Promise<void> {
    await this.write(db => {
      const previous = db.prepare("SELECT subject FROM starts WHERE request_key = ?").get(key);
      if (previous) {
        if (previous.subject !== subject) throw new Error("credit_spool_replay_mismatch");
        return;
      }
      const recorded = db.prepare("SELECT 1 FROM versions WHERE request_key = ? LIMIT 1").get(key);
      const count = db.prepare("SELECT count(*) AS n FROM (SELECT request_key FROM starts UNION SELECT request_key FROM versions)").get()?.n;
      if (!recorded && Number(count) >= maximum) throw new Error("credit_spool_capacity_exhausted");
      db.prepare("INSERT INTO starts VALUES (?, ?)").run(key, subject);
    });
  }

  async discard(key: string, subject: string): Promise<boolean> {
    return this.write(db => {
      if (db.prepare("SELECT 1 FROM versions WHERE request_key = ? LIMIT 1").get(key)) return true;
      const current = db.prepare("SELECT subject FROM starts WHERE request_key = ?").get(key);
      if (!current) return true;
      if (current.subject !== subject) return false;
      db.prepare("DELETE FROM starts WHERE request_key = ?").run(key);
      return true;
    });
  }

  async append(key: string, versionsFor: (previous: ReceiptVersion[]) => ReceiptVersion[]): Promise<string[]> {
    return this.write(db => {
      const previous = db.prepare("SELECT name, contents FROM versions WHERE request_key = ? ORDER BY name").all(key) as ReceiptVersion[];
      const versions = versionsFor(previous);
      const insert = db.prepare("INSERT INTO versions VALUES (?, ?, ?) ON CONFLICT DO NOTHING");
      for (const version of versions) insert.run(key, version.name, version.contents);
      return [...previous, ...versions].map(version => version.name);
    });
  }

  async pending() {
    const db = await this.open();
    try {
      return db.prepare("SELECT request_key AS key, name, contents FROM versions ORDER BY request_key, name").all() as (ReceiptVersion & { key: string })[];
    } finally {
      db.close();
    }
  }

  async acknowledge(key: string, names: readonly string[]): Promise<void> {
    await this.write(db => {
      const remove = db.prepare("DELETE FROM versions WHERE request_key = ? AND name = ?");
      for (const name of names) remove.run(key, name);
      db.prepare("DELETE FROM starts WHERE request_key = ? AND NOT EXISTS (SELECT 1 FROM versions WHERE request_key = ?)").run(key, key);
    });
  }
}
