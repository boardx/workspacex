/**
 * A session-aware query queue for pglite-socket.
 *
 * ## The bug this replaces
 *
 * pglite-socket's built-in QueryQueueManager enqueues every frontend protocol MESSAGE as a
 * separate unit and only keeps a client "sticky" while PGlite reports an open transaction.
 * PGlite has exactly one backend session, so anything that is per-session in PostgreSQL --
 * the unnamed prepared statement, named prepared statements, portals -- is shared between
 * all TCP clients. psycopg (the deep-agent service) talks in two round trips: Parse+Describe+
 * Sync, then Bind+Execute+Sync. Between those, another client's Parse replaces the unnamed
 * statement and the second round trip fails with "unnamed prepared statement does not
 * exist" (measured on Mac, issue #3716). Named statements collide the same way ("_pg3_0" exists).
 *
 * ## What this does instead
 *
 *   1. Ownership: the first message from a client claims the backend; other clients' messages
 *      wait. Ownership is released only when the backend has answered with ReadyForQuery ('Z')
 *      -- i.e. after the client's Sync (or a simple Query) -- AND the client is not in the
 *      middle of a two-round-trip exchange: an unnamed Parse ('P' with empty name) keeps
 *      ownership across the intermediate 'Z' until a Bind ('B') from the same client.
 *      Within one round trip the messages arrive in one TCP packet but are enqueued one by
 *      one (PGLiteSocketHandler awaits each), so between Bind and Execute the owner's queue
 *      is momentarily empty; releasing there let another client's Query destroy the unnamed
 *      portal ("portal \"\" does not exist", measured on Mac, 2026-09-17). A client that goes quiet
 *      while owning the backend loses it after `ownerIdleMs` (a bug guard, not a normal path).
 *   2. Namespacing: named prepared statements and named portals are rewritten per client
 *      (`h<id>.<name>`) in Parse, Bind, Describe, Close and Execute, so two connections that
 *      both prepare "_pg3_0" no longer collide. Names are opaque to clients, so this is
 *      invisible to them. Unnamed ("") stays unnamed: its lifetime semantics matter.
 *   3. Transactions: while PGlite reports an open transaction, only the owner runs (as before).
 *
 * The class implements the same duck-typed surface pglite-socket's handlers call
 * (`enqueue`, `clearQueueForHandler`, `clearTransactionIfNeeded`, `getQueueLength`), and is
 * installed by replacing `server.queryQueue` before `start()`.
 */
import type { PGlite } from "@electric-sql/pglite";

interface QueueItem {
  readonly handlerId: number;
  readonly enqueuedAt: number;
  readonly message: Uint8Array;
  readonly onData: (chunk: Uint8Array) => void;
  readonly resolve: (bytes: number) => void;
  readonly reject: (e: unknown) => void;
}

const READY_FOR_QUERY = 0x5a; // 'Z'
const ERROR_RESPONSE = 0x45; // 'E'
const EMPTY_BYTES = new Uint8Array(0);
const SYNC_MESSAGE = new Uint8Array([0x53, 0, 0, 0, 4]);
/**
 * Extended-query sub-messages that MUST NEVER emit ReadyForQuery ('Z') in the PostgreSQL v3
 * wire protocol. PGlite's `execProtocolRawSync()` unconditionally calls
 * `_PostgresSendReadyForQueryIfNecessary()` in its `finally` block, which emits a premature
 * `'Z'` right after `'E'` on any Parse/Bind/Describe/Execute/Close error -- and then the
 * client's `Sync` emits a second `'Z'`. That extra `'Z'` desynchronizes `node-postgres` (`pg`)
 * and causes the next query on that connection to resolve prematurely and emit
 * "Received unexpected parseComplete/commandComplete message from backend." (issue #7988).
 */
const EXTENDED_SUB_MESSAGES = new Set([
  0x50, // 'P' Parse
  0x42, // 'B' Bind
  0x44, // 'D' Describe
  0x45, // 'E' Execute
  0x43, // 'C' Close
  0x48, // 'H' Flush
]);

export class SessionAwareQueryQueue {
  private queue: QueueItem[] = [];
  private processing = false;
  private pendingSyncBeforeNext = false;
  private pendingRollbackBeforeNext = false;
  private stopping = false;
  private stopPromise: Promise<void> | undefined;
  private finishProcessing: (() => void) | undefined;
  private cleanups = new Set<Promise<void>>();
  private owner: number | null = null;
  private ownerSince = 0;
  private wakeOwnerWait?: () => void;
  /** handler id → an unnamed Parse was sent and no Bind has followed yet */
  private pendingUnnamedParse = new Set<number>();
  /** the owner has sent at least one message since the backend last answered ReadyForQuery */
  private ownerAwaitingReady = false;
  /** SQL text of the owner's last Parse/Query, for the idle-release diagnostic */
  private ownerLastSql = "";
  /** called when a message waited longer than `longWaitMs` for the backend (who was busy, and with what) */
  onLongWait: (info: { handlerId: number; waitedMs: number; busyHandlerId: number | null; busySql: string; queued: number }) => void = () => {};
  longWaitMs = 3_000;
  /** called when an owner is taken away by the idle guard; an anomaly worth a log line */
  onIdleRelease: (info: { handlerId: number; heldMs: number; inTransaction: boolean; lastSql: string; why: string; lastTypes: string }) => void = () => {};
  /** frontend message types the owner sent since it claimed the backend (diagnostics) */
  private ownerTypes: string[] = [];
  /** who ran the previous message and its SQL (for the long-wait diagnostic) */
  private lastRunHandler: number | null = null;
  private lastRunSql = "";
  /** the last chunk of backend output for the in-flight message, to detect ReadyForQuery */
  constructor(private readonly db: PGlite, private readonly ownerIdleMs = 5_000) {}

  enqueue(handlerId: number, message: Uint8Array, onData: (chunk: Uint8Array) => void): Promise<number> {
    if (this.stopping) return Promise.reject(new Error("Database query queue is stopping"));
    return new Promise<number>((resolve, reject) => {
      this.queue.push({ handlerId, enqueuedAt: Date.now(), message: rewriteNames(handlerId, message), onData, resolve, reject });
      if (handlerId === this.owner) this.wakeOwnerWait?.();
      if (!this.processing) void this.processQueue();
    });
  }

  getQueueLength(): number {
    return this.queue.length;
  }

  clearQueueForHandler(handlerId: number): void {
    this.queue = this.queue.filter((item) => {
      if (item.handlerId !== handlerId) return true;
      item.reject(new Error("Handler disconnected"));
      return false;
    });
    this.pendingUnnamedParse.delete(handlerId);
    if (this.owner === handlerId) {
      if (this.ownerAwaitingReady) this.pendingSyncBeforeNext = true;
      // pglite-socket detaches in two calls. By clearTransactionIfNeeded
      // the owner is gone. Check after any in-flight frame and synthetic
      // Sync, before the next client can inherit this transaction.
      this.pendingRollbackBeforeNext = true;
      this.releaseOwner();
    }
    if (this.queue.length === 0) this.wakeOwnerWait?.();
    if (!this.processing) void this.processQueue();
  }

  private releaseOwner(): void {
    this.owner = null;
    this.ownerAwaitingReady = false;
    this.wakeOwnerWait?.();
  }

  // pglite-socket enqueues extended-query frames one at a time. When other
  // clients are queued, polling between frames adds several ticks per SQL
  // statement. Wake on the owner's next frame, keeping the same idle guard.
  private waitForOwner(): Promise<void> {
    return new Promise<void>((resolve) => {
      const wake = () => {
        clearTimeout(timer);
        this.wakeOwnerWait = undefined;
        resolve();
      };
      const timer = setTimeout(wake, Math.max(0, this.ownerSince + this.ownerIdleMs - Date.now()));
      this.wakeOwnerWait = wake;
    });
  }

  clearTransactionIfNeeded(handlerId: number): Promise<void> {
    // pglite-socket detaches asynchronously, including after its server closes.
    // A late socket callback must never inspect a database already closed by stop().
    if (this.stopping) return Promise.resolve();
    const cleanup = (async () => {
      if (this.db.isInTransaction() && this.owner === handlerId) {
        await this.db.exec("ROLLBACK");
      }
      if (this.owner === handlerId) this.releaseOwner();
      if (!this.processing) void this.processQueue();
    })();
    this.cleanups.add(cleanup);
    void cleanup.then(() => this.cleanups.delete(cleanup), () => this.cleanups.delete(cleanup));
    return cleanup;
  }

  /** Stop accepting work and finish active SQL before the database is closed. */
  stop(): Promise<void> {
    if (this.stopPromise) return this.stopPromise;
    this.stopping = true;
    this.wakeOwnerWait?.();
    for (const item of this.queue.splice(0)) item.reject(new Error("Database query queue is stopping"));
    const idle = this.processing ? new Promise<void>(resolve => { this.finishProcessing = resolve; }) : Promise.resolve();
    this.stopPromise = Promise.all([idle, ...this.cleanups]).then(() => undefined);
    return this.stopPromise;
  }

  private pickNext(): QueueItem | null {
    if (this.queue.length === 0) return null;
    if (this.owner !== null) {
      const i = this.queue.findIndex((q) => q.handlerId === this.owner);
      if (i >= 0) return this.queue.splice(i, 1)[0]!;
      // Owner has nothing queued. If it is mid-exchange, wait for it (bounded); otherwise release.
      const midExchange = this.ownerAwaitingReady || this.pendingUnnamedParse.has(this.owner) || this.db.isInTransaction();
      if (midExchange && Date.now() - this.ownerSince < this.ownerIdleMs) return null;
      if (midExchange) {
        const wasInTx = this.db.isInTransaction();
        const why = [this.ownerAwaitingReady ? "awaitingReady" : "", this.pendingUnnamedParse.has(this.owner) ? "unnamedParsePending" : "", wasInTx ? "inTransaction" : ""].filter(Boolean).join("+");
        this.onIdleRelease({ handlerId: this.owner, heldMs: Date.now() - this.ownerSince, inTransaction: wasInTx, lastSql: this.ownerLastSql, why, lastTypes: this.ownerTypes.slice(-12).join("") });
        if (this.ownerAwaitingReady) this.pendingSyncBeforeNext = true;
        if (wasInTx) this.pendingRollbackBeforeNext = true;
      }
      this.releaseOwner();
    }
    const next = this.queue.shift()!;
    this.owner = next.handlerId;
    this.ownerAwaitingReady = false;
    this.ownerTypes = [];
    this.ownerSince = Date.now();
    return next;
  }

  private async processQueue(): Promise<void> {
    if (this.processing || this.stopping) return;
    this.processing = true;
    try {
      for (;;) {
        const item = this.pickNext();
        if (!item) {
          if (this.owner !== null && this.queue.length > 0) { await this.waitForOwner(); continue; }
          break;
        }
        if (this.pendingSyncBeforeNext) {
          this.pendingSyncBeforeNext = false;
          await this.db.runExclusive(async () => {
            await this.db.execProtocolRawStream(SYNC_MESSAGE, { onRawData: () => {} });
          }).catch(() => undefined);
        }
        if (this.pendingRollbackBeforeNext) {
          try {
            if (this.db.isInTransaction()) await this.db.exec("ROLLBACK");
            this.pendingRollbackBeforeNext = false;
          } catch (error) {
            // Keep the guard armed. Never dispatch work on a failed cleanup.
            item.reject(error);
            this.releaseOwner();
            continue;
          }
        }
        // A queued client can itself disconnect while Sync or ROLLBACK is
        // pending. Its frame has already been removed from the queue.
        if (this.owner !== item.handlerId) {
          item.reject(new Error("Handler disconnected"));
          continue;
        }
        const waited = Date.now() - item.enqueuedAt;
        if (waited > this.longWaitMs) this.onLongWait({ handlerId: item.handlerId, waitedMs: waited, busyHandlerId: this.lastRunHandler, busySql: this.lastRunSql, queued: this.queue.length });
        const type = item.message[0];
        this.ownerTypes.push(String.fromCharCode(type!));
        if (type === 0x50 /* P */ && parseStatementName(item.message) === "") this.pendingUnnamedParse.add(item.handlerId);
        if (type === 0x50 || type === 0x51) this.ownerLastSql = sqlText(item.message);
        if (item.handlerId !== this.lastRunHandler) this.lastRunSql = "";
        this.lastRunHandler = item.handlerId;
        if (type === 0x50 || type === 0x51) this.lastRunSql = this.ownerLastSql;
        if (type === 0x42 /* B */ || type === 0x51 /* Q */) this.pendingUnnamedParse.delete(item.handlerId);
        let bytes = 0;
        const tracker = new BackendMessageTracker();
        const stripReadyForQuery = type !== undefined && EXTENDED_SUB_MESSAGES.has(type);
        // Flush ('H') and Terminate ('X') are never answered with ReadyForQuery; a lone Flush
        // (psycopg after COMMIT) must not put the owner into "waiting for Z" -- it held the
        // backend for the whole idle guard (measured on Mac, 2026-09-17, why=awaitingReady types=H).
        if (type !== 0x48 /* H */ && type !== 0x58 /* X */) this.ownerAwaitingReady = true;
        try {
          await this.db.runExclusive(async () => {
            await this.db.execProtocolRawStream(item.message, {
              onRawData: (chunk: Uint8Array) => {
                const out = stripReadyForQuery ? tracker.filter(chunk, true) : (tracker.feed(chunk), chunk);
                if (out.length > 0) {
                  bytes += out.length;
                  item.onData(out);
                }
              },
            });
          });
        } catch (e) {
          item.reject(e);
          if (this.owner === item.handlerId) this.releaseOwner();
          continue;
        }
        this.ownerSince = Date.now();
        item.resolve(bytes);
        // Terminate ('X') gets no reply at all (PGlite returns nothing), so it can never produce
        // a ReadyForQuery: treat it as the end of the client's session. pg-pool sends it when it
        // reaps an idle connection; without this the backend stayed with the dead connection
        // for the whole idle guard (measured on Mac, 2026-09-17, "last sql: COMMIT" then 5 s stall).
        if (tracker.sawError) this.pendingUnnamedParse.delete(item.handlerId);
        const sawReady = (!stripReadyForQuery && tracker.lastCompleteType === READY_FOR_QUERY) || type === 0x58 /* X */;
        if (type === 0x58) this.pendingUnnamedParse.delete(item.handlerId);
        if (sawReady) this.ownerAwaitingReady = false;
        if (sawReady && !this.pendingUnnamedParse.has(item.handlerId) && !this.db.isInTransaction()) {
          this.releaseOwner();
        }
      }
    } finally {
      this.processing = false;
      if (this.stopping) this.finishProcessing?.();
      else if (this.queue.length > 0) setTimeout(() => void this.processQueue(), 0);
    }
  }
}

/**
 * Tracks backend message boundaries across raw output chunks. Backend messages are
 * `type(1) length(4, includes itself) body`; PGlite streams them in fixed-size chunks, so a
 * chunk boundary can split a message (a large result set does this on every run). A per-chunk
 * "does it end with Z" check then misses the ReadyForQuery and the owner is only released by
 * the idle guard -- 5 s during which every other connection times out (measured on Mac, 2026-09-17).
 */
export class BackendMessageTracker {
  /** type of the last forwarded message whose bytes have fully arrived */
  lastCompleteType = -1;
  /** whether an ErrorResponse ('E') was seen in the stream */
  sawError = false;
  private header = new Uint8Array(5);
  private headerFilled = 0;
  private bodyRemaining = 0;
  private currentType = -1;
  private suppressing = false;

  feed(chunk: Uint8Array): void {
    this.filter(chunk, false);
  }

  filter(chunk: Uint8Array, stripReadyForQuery: boolean): Uint8Array {
    const outParts: Uint8Array[] | null = stripReadyForQuery ? [] : null;
    let i = 0;
    while (i < chunk.length) {
      if (this.bodyRemaining > 0) {
        const take = Math.min(this.bodyRemaining, chunk.length - i);
        if (outParts && !this.suppressing) outParts.push(chunk.subarray(i, i + take));
        this.bodyRemaining -= take;
        i += take;
        if (this.bodyRemaining === 0) {
          if (!this.suppressing) this.lastCompleteType = this.currentType;
          this.suppressing = false;
        }
        continue;
      }
      this.header[this.headerFilled++] = chunk[i++]!;
      if (this.headerFilled === 5) {
        this.headerFilled = 0;
        this.currentType = this.header[0]!;
        if (this.currentType === ERROR_RESPONSE) this.sawError = true;
        const len = new DataView(this.header.buffer).getInt32(1);
        this.bodyRemaining = Math.max(0, len - 4);
        this.suppressing = stripReadyForQuery && this.currentType === READY_FOR_QUERY;
        if (outParts && !this.suppressing) outParts.push(this.header.slice());
        if (this.bodyRemaining === 0) {
          if (!this.suppressing) this.lastCompleteType = this.currentType;
          this.suppressing = false;
        }
      }
    }
    if (!outParts) return chunk;
    if (outParts.length === 0) return EMPTY_BYTES;
    if (outParts.length === 1) return outParts[0]!;
    return concat(...outParts);
  }
}

function cstrEnd(buf: Uint8Array, from: number): number {
  let i = from;
  while (i < buf.length && buf[i] !== 0) i += 1;
  return i;
}

/** Query: sql\0 ; Parse: stmt\0 sql\0 -- first 160 chars for diagnostics. */
function sqlText(msg: Uint8Array): string {
  let start = 5;
  if (msg[0] === 0x50) start = cstrEnd(msg, 5) + 1;
  return new TextDecoder().decode(msg.subarray(start, cstrEnd(msg, start))).replace(/\s+/g, " ").slice(0, 160);
}

function parseStatementName(msg: Uint8Array): string {
  // 'P' int32 len, then statement name cstring
  const end = cstrEnd(msg, 5);
  return new TextDecoder().decode(msg.subarray(5, end));
}

/**
 * Rewrite named statements/portals to a per-handler namespace. Layouts (after type+len):
 *   P: stmt\0 query\0 ...            B: portal\0 stmt\0 ...
 *   D: kind(1) name\0                C: kind(1) name\0
 *   E: portal\0 int32
 * Empty names are left alone.
 */
export function rewriteNames(handlerId: number, msg: Uint8Array): Uint8Array {
  const type = msg[0];
  const prefix = `h${handlerId}.`;
  const enc = new TextEncoder();
  const rename = (name: Uint8Array): Uint8Array => (name.length === 0 ? name : concat(enc.encode(prefix), name));
  let fields: { start: number; end: number }[] = [];
  if (type === 0x50 /* P */) {
    const e1 = cstrEnd(msg, 5);
    fields = [{ start: 5, end: e1 }];
  } else if (type === 0x42 /* B */) {
    const e1 = cstrEnd(msg, 5);
    const e2 = cstrEnd(msg, e1 + 1);
    fields = [{ start: 5, end: e1 }, { start: e1 + 1, end: e2 }];
  } else if (type === 0x44 /* D */ || type === 0x43 /* C */) {
    const e1 = cstrEnd(msg, 6);
    fields = [{ start: 6, end: e1 }];
  } else if (type === 0x45 /* E */) {
    const e1 = cstrEnd(msg, 5);
    fields = [{ start: 5, end: e1 }];
  } else {
    return msg;
  }
  if (fields.every((f) => f.end === f.start)) return msg;
  const parts: Uint8Array[] = [];
  let cursor = 5;
  if (type === 0x44 || type === 0x43) { parts.push(msg.subarray(0, 6)); cursor = 6; } else parts.push(msg.subarray(0, 5));
  for (const f of fields) {
    if (f.start > cursor) parts.push(msg.subarray(cursor, f.start));
    parts.push(rename(msg.subarray(f.start, f.end)));
    cursor = f.end;
  }
  parts.push(msg.subarray(cursor));
  const out = concat(...parts);
  new DataView(out.buffer, out.byteOffset, out.byteLength).setInt32(1, out.length - 1);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
