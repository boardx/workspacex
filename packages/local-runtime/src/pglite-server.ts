/**
 * PostgreSQL for one machine: PGlite (Postgres compiled to WASM, pgvector built in) behind
 * `pglite-socket`, so the unmodified API / seed scripts / Python service talk plain
 * PostgreSQL wire protocol to 127.0.0.1.
 *
 * ## Two phases, one data dir (spike result, issue #3716)
 *
 * pglite-socket ignores the client's login role: every connection IS the role the PGlite
 * instance was opened as. The API's RLS story requires the serving connection to be
 * `app_rw` (not the table owner), while migrations and seeds need the owner. So:
 *
 *   phase "owner"  -- open as `postgres`, run migrations + seeds, close;
 *   phase "app"    -- reopen the same data dir as `app_rw`, serve.
 *
 * Known deviation, accepted for a single-user loopback deployment: `session_user` stays
 * `postgres`, so `SET ROLE postgres` is not refused. The only client is our own API.
 */
import net from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { DB_NAME, DB_OWNER_ROLE } from "./config";
import { SessionAwareQueryQueue } from "./pglite-queue";
import { assertPortFree } from "./processes";

export interface PgliteServerOptions {
  readonly dataDir: string;
  /** Zero lets the OS bind an available loopback port atomically. */
  readonly port: number;
  readonly username: string;
  readonly maxConnections?: number;
}

export interface PgliteHandle {
  readonly port: number;
  readonly username: string;
  /**
   * Consistent snapshot. **Backups must go through this rather than copying `pgdata`** — copying
   * while the app is writing produces a torn state, the classic corruption source for this class
   * of app. Produced directly by the instance owning the database.
   */
  dumpDatabase(): Promise<Uint8Array>;
  /** Return null if the table does not exist (do not return 0): on a backup receipt, "0 rows" and "table absent" are different. */
  countRows(table: string): Promise<number | null>;
  /**
   * Number of AI runs still active (or waiting on human input).
   *
   * Dedicated method rather than opening an arbitrary WHERE clause on `countRows`, preserving the
   * invariant that no external input is ever interpolated into SQL.
   *
   * Non-terminal states from `AgentRunStatus`: `queued` / `running` / `writeback_pending` / `paused`.
   * `paused` counts as active — the run is waiting for a human decision on a tool call, and
   * treating it as idle would let an update swap processes underneath the user.
   */
  countActiveRuns(): Promise<number | null>;
  stop(): Promise<void>;
}

export async function startPgliteServer(opts: PgliteServerOptions): Promise<PgliteHandle> {
  if (opts.port !== 0) await assertPostgresPortFree(opts.port);
  const db = await openPglite(opts.dataDir, () => PGlite.create({
    dataDir: opts.dataDir,
    extensions: { vector },
    username: opts.username,
    database: DB_NAME,
  }));
  const server = new PGLiteSocketServer({
    db,
    host: "127.0.0.1",
    port: opts.port,
    // Default is 1, and the API's pool (max 5) + pg-boss + Python would ECONNRESET.
    maxConnections: opts.maxConnections ?? 32,
  });
  // Replace the per-message queue with a session-aware one (see pglite-queue.ts): the
  // built-in one interleaves clients between Parse and Bind and shares statement names.
  const queue = new SessionAwareQueryQueue(db);
  queue.onIdleRelease = (i) => console.warn(`[pglite] backend taken from idle connection #${i.handlerId} after ${i.heldMs}ms (why=${i.why} types=${i.lastTypes}) last sql: ${i.lastSql}`);
  queue.onLongWait = (i) => console.warn(`[pglite] connection #${i.handlerId} waited ${i.waitedMs}ms for the backend (busy: #${i.busyHandlerId} ${i.busySql || "?"}; queued=${i.queued})`);
  (server as unknown as { queryQueue: unknown }).queryQueue = queue;
  await server.start();
  let stopped = false;
  return {
    port: Number(server.getServerConn().split(":").at(-1)),
    username: opts.username,
    async dumpDatabase() {
      const blob = await db.dumpDataDir("gzip");
      return new Uint8Array(await blob.arrayBuffer());
    },
    async countRows(table: string) {
      // Never interpolate arbitrary table names: only hard-coded allowlist names (RECEIPT_TABLES)
      // are passed here, yet we still validate identifier shape defensively in case future callers wire input here.
      if (!/^[a-z_][a-z0-9_]*$/.test(table)) return null;
      try {
        const r = await db.query<{ n: number | string }>(`SELECT count(*)::int AS n FROM ${table}`);
        const n = r.rows[0]?.n;
        return typeof n === "number" ? n : typeof n === "string" ? Number(n) : null;
      } catch {
        return null;   // Table missing / permission denied: report absent honestly, do not fabricate 0
      }
    },
    async countActiveRuns() {
      try {
        const r = await db.query<{ n: number | string }>(
          "SELECT count(*)::int AS n FROM agent_runs WHERE status IN ('queued','running','writeback_pending','paused')",
        );
        const n = r.rows[0]?.n;
        return typeof n === "number" ? n : typeof n === "string" ? Number(n) : null;
      } catch {
        return null;   // Table missing / unreadable: report unknown honestly instead of 0 (which looks idle)
      }
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      // Reject queued work, drain active SQL and make late detach callbacks inert.
      await queue.stop();
      await server.stop();
      await db.close();
    },
  };
}

/**
 * PGlite is single-process: a second open of the same data dir aborts deep inside the WASM
 * build ("RuntimeError: Aborted()") with no readable cause, and so does a directory left
 * inconsistent by a hard kill. PGlite's own postmaster.pid carries a fake pid (-42), so it
 * cannot tell us who owns the directory; the port can. Anything already listening on our
 * PostgreSQL port is another WorkspaceX Local, and we say so instead of letting PGlite abort.
 */
/**
 * Materialize a `dumpDataDir()` snapshot into a usable data directory.
 *
 * PGlite's `loadDataDir` is a **creation-time** option, so restore must happen before the database
 * is opened — which is why the desktop shell stops the stack first: swapping the directory beneath
 * a live instance causes the classic PGlite single-session corruption.
 */
export async function restoreDatabaseDump(pgDataDir: string, dump: Uint8Array): Promise<void> {
  const db = await PGlite.create({
    dataDir: pgDataDir,
    extensions: { vector },
    username: DB_OWNER_ROLE,
    database: DB_NAME,
    loadDataDir: new Blob([dump]),
  });
  await db.close();
}

export async function assertPostgresPortFree(port: number): Promise<void> {
  await assertPortFree(port, "PostgreSQL");
}

/** Turn PGlite's opaque WASM abort into an actionable message. */
async function openPglite<T>(dataDir: string, open: () => Promise<T>): Promise<T> {
  try {
    return await open();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/Aborted\(\)/.test(msg)) {
      throw new Error(
        `PGlite could not open ${dataDir}: it is either open in another process or was left ` +
          "inconsistent by a hard kill. If no other WorkspaceX Local is running, move the " +
          "directory aside (it is rebuilt from migrations + seeds) and start again.",
      );
    }
    throw e;
  }
}

/**
 * The very first open of a data dir creates the cluster as `postgres` with database
 * `postgres`; `workspacex` must exist before anything opens with `database: DB_NAME`.
 */
export async function ensureDatabaseExists(dataDir: string): Promise<boolean> {
  const db = await openPglite(dataDir, () => PGlite.create({ dataDir, extensions: { vector } }));
  try {
    const r = await db.query<{ n: number }>("select count(*)::int as n from pg_database where datname = $1", [DB_NAME]);
    if ((r.rows[0]?.n ?? 0) > 0) return false;
    await db.exec(`CREATE DATABASE ${DB_NAME}`);
    return true;
  } finally {
    await db.close();
  }
}
