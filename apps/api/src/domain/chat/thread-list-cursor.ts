/**
 * Issue #3356 -- keyset (seek) pagination cursor for the personal thread list.
 *
 * ## Why keyset cursor instead of OFFSET
 *
 * Because `last_activity_at` shifts whenever a message arrives and the sidebar refreshes every
 * 10s / on window focus (`useIntervalFocusRefresh`), `OFFSET` pagination causes duplicates and
 * skipped rows across page boundaries. A keyset cursor pins continuation to a concrete row's
 * sort key so adjacent pages never duplicate.
 *
 * ## Sort key matches SQL `ORDER BY` verbatim
 *
 * `ORDER BY t.pinned DESC, t.last_activity_at DESC, t.id DESC`: all three columns share DESC
 * direction so SQL can use a single tuple comparison `(pinned, last_activity_at, id) < (...)`
 * instead of nested OR predicates. `id DESC` is purely a deterministic tie-breaker, and
 * `pinned DESC` keeps all pinned threads on the first page so the Pinned group is never partial.
 */

/** Sort-key tuple encoded in the cursor, matching SQL `ORDER BY`. */
export interface ThreadListCursor {
  readonly pinned: boolean;
  /** ISO-8601 timestamp matching `ThreadCard.lastActivityAt`. */
  readonly lastActivityAt: string;
  readonly threadId: string;
}

const SEP = " ";

/**
 * Encodes the cursor as an opaque base64url string (not for secrecy, but to discourage callers
 * from parsing or synthesizing sort keys).
 */
export function encodeThreadListCursor(cursor: ThreadListCursor): string {
  const raw = [cursor.pinned ? "1" : "0", cursor.lastActivityAt, cursor.threadId].join(SEP);
  return Buffer.from(raw, "utf8").toString("base64url");
}

/**
 * Decodes a cursor string; returns `null` on any malformed input (never throws) so tampered
 * query strings fall back cleanly to page 1 instead of 500.
 */
export function decodeThreadListCursor(encoded: string | undefined | null): ThreadListCursor | null {
  if (!encoded) return null;
  let raw: string;
  try {
    raw = Buffer.from(encoded, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const parts = raw.split(SEP);
  if (parts.length !== 3) return null;
  const [pinned, lastActivityAt, threadId] = parts;
  if (pinned !== "0" && pinned !== "1") return null;
  if (lastActivityAt === undefined || lastActivityAt === "" || threadId === undefined || threadId === "") return null;
  if (Number.isNaN(Date.parse(lastActivityAt))) return null;
  return { pinned: pinned === "1", lastActivityAt, threadId };
}
