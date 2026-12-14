import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { BackendMessageTracker, SessionAwareQueryQueue } from "../src/pglite-queue";

// Frontend message builders (type + int32 length incl. itself + body).
const enc = new TextEncoder();
const cstr = (s: string) => enc.encode(`${s}\0`);
const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
function fe(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(5 + body.length);
  out[0] = type.charCodeAt(0);
  new DataView(out.buffer).setInt32(1, 4 + body.length);
  out.set(body, 5);
  return out;
}
const i16 = (n: number) => new Uint8Array([n >> 8, n & 0xff]);
const i32 = (n: number) => new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
const parse = (stmt: string, sql: string) => fe("P", cat(cstr(stmt), cstr(sql), i16(0)));
const bind = (portal: string, stmt: string, params: string[]) =>
  fe("B", cat(cstr(portal), cstr(stmt), i16(0), i16(params.length), ...params.map((p) => cat(i32(p.length), enc.encode(p))), i16(0)));
const describe_ = (kind: "S" | "P", name: string) => fe("D", cat(enc.encode(kind), cstr(name)));
const execute = (portal: string) => fe("E", cat(cstr(portal), i32(0)));
const sync = () => fe("S", new Uint8Array(0));
const query = (sql: string) => fe("Q", cstr(sql));

/** Collect backend messages types for one frontend message; throw on ErrorResponse. */
function decodeTypes(chunks: Uint8Array[]): { types: string[]; error?: string } {
  const buf = cat(...chunks);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const types: string[] = [];
  let error: string | undefined;
  let i = 0;
  while (i + 5 <= buf.length) {
    const t = String.fromCharCode(buf[i]!);
    const len = view.getInt32(i + 1);
    if (t === "E") error = new TextDecoder().decode(buf.subarray(i + 5, i + 1 + len)).replace(/\0/g, " ");
    types.push(t);
    i += 1 + len;
  }
  return { types, error };
}

async function send(q: SessionAwareQueryQueue, handler: number, msg: Uint8Array) {
  const chunks: Uint8Array[] = [];
  await q.enqueue(handler, msg, (c) => chunks.push(c));
  return decodeTypes(chunks);
}

describe("SessionAwareQueryQueue ownership across an extended-protocol exchange", () => {
  it("keeps the unnamed portal alive when another client's Query is queued between Bind and Execute (psycopg shape)", async () => {
    const db = await PGlite.create();
    await db.exec("create table t(id text primary key)");
    const q = new SessionAwareQueryQueue(db);
    const PSYCOPG = 1;
    const PG_NODE = 2;
    const sql = "INSERT INTO t(id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id";
    // round trip 1: Parse + Describe(S) + Sync, one message per enqueue like PGLiteSocketHandler does
    for (const m of [parse("", sql), describe_("S", ""), sync()]) {
      const r = await send(q, PSYCOPG, m);
      expect(r.error, `round trip 1: ${r.types.join("")}`).toBeUndefined();
    }
    // round trip 2: Bind, then another client's simple Query arrives while psycopg's Execute has not been enqueued yet
    const b = await send(q, PSYCOPG, bind("", "", ["x1"]));
    expect(b.error).toBeUndefined();
    const other = send(q, PG_NODE, query("select 1"));
    await new Promise((r) => setTimeout(r, 20)); // let the queue consider the other client's message
    const d = await send(q, PSYCOPG, describe_("P", ""));
    const e = await send(q, PSYCOPG, execute(""));
    const s = await send(q, PSYCOPG, sync());
    await other;
    expect(d.error).toBeUndefined();
    expect(e.error, `execute: ${e.types.join("")}`).toBeUndefined();
    expect(s.types).toContain("Z");
    const rows = await db.query<{ id: string }>("select id from t");
    expect(rows.rows.map((r) => r.id)).toEqual(["x1"]);
  });

  it("releases the backend after Sync so the other client is not starved", async () => {
    const db = await PGlite.create();
    const q = new SessionAwareQueryQueue(db);
    await send(q, 1, query("select 1"));
    const r = await send(q, 2, query("select 2"));
    expect(r.error).toBeUndefined();
    expect(r.types).toContain("Z");
  });
});

describe("SessionAwareQueryQueue ReadyForQuery detection on chunked output", () => {
  it("releases the backend promptly after a large result set that PGlite streams in several chunks", async () => {
    const db = await PGlite.create();
    const q = new SessionAwareQueryQueue(db);
    // ~1 MB of output -> many raw chunks; the ReadyForQuery must be found even when a chunk boundary splits a message
    const big = await send(q, 1, query("select repeat('x', 4096) as s from generate_series(1, 256)"));
    expect(big.error).toBeUndefined();
    const t0 = Date.now();
    const other = await send(q, 2, query("select 1"));
    expect(other.error).toBeUndefined();
    expect(other.types).toContain("Z");
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});

describe("SessionAwareQueryQueue and Terminate", () => {
  it("releases the backend when a client sends Terminate (pg-pool reaping an idle connection)", async () => {
    const db = await PGlite.create();
    const q = new SessionAwareQueryQueue(db);
    await send(q, 1, query("select 1"));
    await send(q, 1, fe("X", new Uint8Array(0)));
    const t0 = Date.now();
    const r = await send(q, 2, query("select 2"));
    expect(r.error).toBeUndefined();
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});

describe("SessionAwareQueryQueue and Flush", () => {
  it("a lone Flush after a completed exchange does not hold the backend (psycopg after COMMIT)", async () => {
    const db = await PGlite.create();
    const q = new SessionAwareQueryQueue(db);
    await send(q, 1, query("select 1"));
    await send(q, 1, fe("H", new Uint8Array(0)));
    const t0 = Date.now();
    const r = await send(q, 2, query("select 2"));
    expect(r.error).toBeUndefined();
    expect(Date.now() - t0).toBeLessThan(1000);
  });
  it("a Flush in the middle of an extended exchange still keeps ownership until Sync", async () => {
    const db = await PGlite.create();
    await db.exec("create table t(id text primary key)");
    const q = new SessionAwareQueryQueue(db);
    const sql = "INSERT INTO t(id) VALUES ($1) RETURNING id";
    await send(q, 1, parse("", sql));
    await send(q, 1, bind("", "", ["f1"]));
    await send(q, 1, fe("H", new Uint8Array(0)));
    const other = send(q, 2, query("select 1"));
    await new Promise((r) => setTimeout(r, 20));
    const e = await send(q, 1, execute(""));
    const s = await send(q, 1, sync());
    await other;
    expect(e.error).toBeUndefined();
    expect(s.types).toContain("Z");
  });
});

describe("SessionAwareQueryQueue extended-query error resynchronization (#7988)", () => {
  it("strips premature ReadyForQuery on Bind error, holds ownership until Sync, and releases cleanly on Sync", async () => {
    const db = await PGlite.create();
    const q = new SessionAwareQueryQueue(db);

    const p = await send(q, 1, parse("", "SELECT $1::int"));
    expect(p.types).toEqual(["1"]);

    // PGlite emits 'E' + premature 'Z' on Bind error; the queue must strip 'Z' so the client
    // waits for Sync and does not desynchronize on a second 'Z'.
    const b = await send(q, 1, bind("", "", ["not-an-int"]));
    expect(b.error).toMatch(/invalid input syntax/);
    expect(b.types).toEqual(["E"]);

    // Another client arriving before Sync must wait until handler 1's Sync completes.
    let otherFinished = false;
    const other = send(q, 2, query("select 1")).then((r) => { otherFinished = true; return r; });
    await new Promise((r) => setTimeout(r, 20));
    expect(otherFinished).toBe(false);

    const d = await send(q, 1, describe_("P", ""));
    const e = await send(q, 1, execute(""));
    expect(d.types).toEqual([]);
    expect(e.types).toEqual([]);

    const s = await send(q, 1, sync());
    expect(s.types).toEqual(["Z"]);

    const otherRes = await other;
    expect(otherRes.error).toBeUndefined();
    expect(otherRes.types).toContain("Z");
  });

  it("releases promptly after a failed unnamed Parse + Sync without waiting for ownerIdleMs", async () => {
    const db = await PGlite.create();
    const q = new SessionAwareQueryQueue(db);

    const p = await send(q, 1, parse("", "SELECT * FROM nonexistent_table_7988 WHERE id = $1"));
    expect(p.error).toMatch(/nonexistent_table_7988/);
    expect(p.types).toEqual(["E"]);

    const s = await send(q, 1, sync());
    expect(s.types).toEqual(["Z"]);

    const t0 = Date.now();
    const other = await send(q, 2, query("select 1"));
    expect(other.error).toBeUndefined();
    expect(other.types).toContain("Z");
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("recovers via synthetic Sync if a client disconnects mid-extended-query-error before sending Sync", async () => {
    const db = await PGlite.create();
    const q = new SessionAwareQueryQueue(db);

    const p = await send(q, 1, parse("", "SELECT * FROM missing_tbl_7988 WHERE id = $1"));
    expect(p.types).toEqual(["E"]);
    // Handler 1 disconnects without ever sending Sync; PGlite is in extended error-skip mode.
    q.clearQueueForHandler(1);

    // Handler 2 must still be able to run an extended query cleanly.
    const p2 = await send(q, 2, parse("", "SELECT $1::int AS n"));
    const b2 = await send(q, 2, bind("", "", ["7"]));
    const e2 = await send(q, 2, execute(""));
    const s2 = await send(q, 2, sync());
    expect(p2.types).toEqual(["1"]);
    expect(b2.types).toEqual(["2"]);
    expect(e2.types).toEqual(["D", "C"]);
    expect(s2.types).toEqual(["Z"]);
  });

  it("BackendMessageTracker.filter strips ReadyForQuery across arbitrary 1-byte chunk boundaries", () => {
    const tracker = new BackendMessageTracker();
    const errMsg = fe("E", cstr("SERROR"));
    const readyMsg = fe("Z", enc.encode("I"));
    const combined = cat(errMsg, readyMsg);
    const out: Uint8Array[] = [];
    for (let i = 0; i < combined.length; i++) {
      const piece = tracker.filter(combined.subarray(i, i + 1), true);
      if (piece.length > 0) out.push(piece);
    }
    expect(cat(...out)).toEqual(errMsg);
    expect(tracker.sawError).toBe(true);
    expect(tracker.lastCompleteType).toBe("E".charCodeAt(0));
  });
});
