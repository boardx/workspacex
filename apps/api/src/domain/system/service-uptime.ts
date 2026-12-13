/**
 * `service-uptime` -- issue #2645: pure calculation logic for outage duration and
 * availability visualization on the ops status screen.
 *
 * The background ping worker (see `application/system/record-service-uptime-check.ts` and
 * `infrastructure/system/service-uptime-poll-worker.ts`) records `{checkedAt, isUp}`
 * entries; this module folds a batch of records into a red/green bar segment sequence and
 * exact availability percentage, with no I/O so it can be unit-tested without a database.
 *
 * ## Why the percentage may be `null`
 *
 * On a fresh deployment that has not run a single ping yet (`totalChecks === 0`), both
 * "100% available" and "0% available" are fabricated numbers rather than an honest
 * representation of "no data yet". Same discipline as elsewhere in this repo (see
 * `SystemErrorLogItem.aiSummary`): absence is `null`, never a fake placeholder.
 */

export interface UptimeCheckSummary {
  /** ISO 8601 timestamp. */
  readonly checkedAt: string;
  readonly isUp: boolean;
}

export interface UptimeAvailability {
  /** Chronologically ascending (oldest -> newest) — the left-to-right order of the status bar. */
  readonly segments: readonly UptimeCheckSummary[];
  readonly totalChecks: number;
  readonly upChecks: number;
  /**
   * Availability percentage rounded to 2 decimal places (e.g. 99.95), or `null` when
   * `totalChecks === 0`. Not rounded to an integer — requirements explicitly call for an
   * exact availability percentage.
   */
  readonly availabilityPercent: number | null;
}

export type UptimeCheckBucketStatus = "up" | "down" | "no_data";

export interface UptimeCheckBucket {
  /** ISO 8601, half-open interval `[from, to)`. */
  readonly from: string;
  readonly to: string;
  readonly checks: number;
  readonly downChecks: number;
  readonly status: UptimeCheckBucketStatus;
}

/**
 * Buckets a batch of health checks into fixed-duration intervals across
 * `[windowEnd - bucketCount * bucketMs, windowEnd)` (2026-09-14: the status bar needs to
 * display a full day; 1440 bars cannot fit cleanly or show when outages occurred).
 * Checks outside the window are ignored; empty buckets are `no_data`, never fake `up`.
 */
export function bucketUptimeChecks(
  checks: readonly UptimeCheckSummary[],
  options: { readonly windowEnd: Date; readonly bucketMs: number; readonly bucketCount: number },
): readonly UptimeCheckBucket[] {
  const end = options.windowEnd.getTime();
  const start = end - options.bucketMs * options.bucketCount;
  const total = new Array<number>(options.bucketCount).fill(0);
  const down = new Array<number>(options.bucketCount).fill(0);
  for (const c of checks) {
    const t = Date.parse(c.checkedAt);
    if (Number.isNaN(t) || t < start || t >= end) continue;
    const i = Math.floor((t - start) / options.bucketMs);
    total[i]! += 1;
    if (!c.isUp) down[i]! += 1;
  }
  return total.map((n, i) => ({
    from: new Date(start + i * options.bucketMs).toISOString(),
    to: new Date(start + (i + 1) * options.bucketMs).toISOString(),
    checks: n,
    downChecks: down[i]!,
    status: n === 0 ? "no_data" : down[i]! > 0 ? "down" : "up",
  }));
}

/** Order-insensitive on `checks` — sorts ascending by `checkedAt` internally so callers need not pre-sort. */
export function computeUptimeAvailability(checks: readonly UptimeCheckSummary[]): UptimeAvailability {
  const segments = [...checks].sort((a, b) => a.checkedAt.localeCompare(b.checkedAt));
  const totalChecks = segments.length;
  const upChecks = segments.filter((s) => s.isUp).length;
  const availabilityPercent = totalChecks === 0 ? null : Math.round((upChecks / totalChecks) * 10000) / 100;
  return { segments, totalChecks, upChecks, availabilityPercent };
}
