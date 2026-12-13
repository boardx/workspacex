/**
 * Contract bundle `system-debug-trace` — #3 API contract (**single source of truth**).
 *
 * ## What this is (issue #3082, from the #2873 postmortem)
 *
 * Background **debug recorder**: the API process records every HTTP request outcome, stalled
 * requests exceeding the threshold, unhandled exceptions, and explicit diagnostic points as
 * structured events correlated by `traceId` in `debug_events`. This bundle provides the read-only
 * query surface for agents and platform operators.
 *
 * Relation to `system-error-logs`: `error_logs` records only the moment of failure, while this
 * captures what happened **before and around** it (requests, durations, upstream/downstream calls,
 * and stalls sharing the same `traceId`) — complementary, not overlapping.
 *
 * ## Why read access requires platform operators (`PlatformOperatorGuard`), not org admins
 *
 * Same as `error_logs`: this table has no `org_id` (many events occur outside tenant context), so
 * opening it to org roles would expose platform-wide request traffic to any org admin.
 */
import { z } from "zod";

/** Event severity — `error` for failures, `warn` for suspicious events (slow/stalled/degraded), `info` for normal traffic. */
export const DebugEventLevel = z.enum(["info", "warn", "error"]);
export type DebugEventLevel = z.infer<typeof DebugEventLevel>;

/**
 * A single diagnostic event. `kind` is an open dot-separated string (`http.request`,
 * `http.request.stalled`, `exception.unhandled`, `agent_run.*`, etc.) so business code can add new
 * points freely; convergence is enforced on `level` and server-side `data` redaction (`redactDebugData`).
 */
export const DebugEventItem = z
  .object({
    id: z.string(),
    /** Correlation key for a request chain — HTTP `x-trace-id`, or custom IDs like `runId` for background jobs. */
    traceId: z.string(),
    kind: z.string(),
    level: DebugEventLevel,
    /** One-line summary for humans and agents. */
    msg: z.string(),
    /** Structured payload, redacted and truncated; shape depends on `kind`. */
    data: z.unknown(),
    /** Event duration in milliseconds, when applicable. */
    durationMs: z.number().nullable(),
    userId: z.string().nullable(),
    orgId: z.string().nullable(),
    createdAt: z.string(),
  })
  .strict();
export type DebugEventItem = z.infer<typeof DebugEventItem>;

/** Recorder self-health — whether it is dropping events or failing DB flushes is itself a diagnostic signal. */
export const DebugRecorderStatus = z
  .object({
    enabled: z.boolean(),
    /** Events currently queued in the in-memory ring buffer awaiting DB flush. */
    buffered: z.number().int(),
    /** Cumulative count of events successfully flushed to DB. */
    flushed: z.number().int(),
    /** Cumulative count of events dropped due to buffer overflow. */
    dropped: z.number().int(),
    /** Cumulative count of failed DB flush batches. */
    flushFailures: z.number().int(),
    /** Redacted error text of the most recent flush failure; `null` if never failed. */
    lastFlushError: z.string().nullable(),
    /** Timestamp of the most recent successful DB flush; `null` if none yet. */
    lastFlushAt: z.string().nullable(),
    /** HTTP requests currently in flight (not yet finished). */
    inFlightRequests: z.array(
      z.object({
        traceId: z.string(),
        method: z.string(),
        path: z.string(),
        ageMs: z.number(),
      }),
    ),
  })
  .strict();
export type DebugRecorderStatus = z.infer<typeof DebugRecorderStatus>;

export const operations = {
  /**
   * Read a page of events in reverse chronological order. `beforeId` is a strict-less-than cursor
   * (same rationale as `listSystemErrorLogs`). `source=memory` reads the in-process ring buffer
   * (useful even when DB is down); defaults to `db`.
   */
  listDebugEvents: {
    method: "GET",
    path: "/system/debug/events",
    in: z
      .object({
        traceId: z.string().optional(),
        kind: z.string().optional(),
        level: DebugEventLevel.optional(),
        /** ISO timestamp (inclusive). */
        since: z.string().optional(),
        /** ISO timestamp (inclusive). */
        until: z.string().optional(),
        /** Case-insensitive substring match against `msg`. */
        q: z.string().optional(),
        userId: z.string().optional(),
        limit: z.number().int().min(1).max(500).optional(),
        beforeId: z.string().optional(),
        source: z.enum(["db", "memory"]).optional(),
      })
      .strict(),
    out: z.object({ items: z.array(DebugEventItem), hasMore: z.boolean() }).strict(),
    err: ["NOT_PLATFORM_SUPERUSER", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** All events for one trace in chronological order — single-call timeline for a `traceId`. */
  getDebugTrace: {
    method: "GET",
    path: "/system/debug/traces/:traceId",
    in: z.object({ traceId: z.string().min(1) }).strict(),
    out: z.object({ traceId: z.string(), items: z.array(DebugEventItem) }).strict(),
    err: ["NOT_PLATFORM_SUPERUSER", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** Recorder self-status plus currently in-flight requests. */
  getDebugRecorderStatus: {
    method: "GET",
    path: "/system/debug/status",
    in: z.object({}).strict(),
    out: DebugRecorderStatus,
    err: ["NOT_PLATFORM_SUPERUSER"] as const,
  },
} as const;
