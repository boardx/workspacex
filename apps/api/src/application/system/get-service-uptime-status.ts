/**
 * issue #2645 -- read side for the operations status screen's "red/green bar + availability
 * percentage", feeding `GET /system/uptime` (`interface/controllers/system-uptime.controller.ts`).
 *
 * 2026-09-14: window changed from "last 120 checks" to **last 24 hours** (human requested "a full
 * day view"); bars are divided into 96 equal 15-minute buckets (see `bucketUptimeChecks` in
 * `domain/system/service-uptime.ts`), while the percentage is still computed accurately across
 * every probe in the window.
 */
import { bucketUptimeChecks, computeUptimeAvailability, type UptimeCheckBucket } from "../../domain/system/service-uptime";
import type { ServiceUptimeRepository, ServiceUptimeTargetInfo } from "./uptime-ports";

export const UPTIME_WINDOW_HOURS = 24;
export const UPTIME_BUCKET_MINUTES = 15;
export const UPTIME_BUCKET_COUNT = (UPTIME_WINDOW_HOURS * 60) / UPTIME_BUCKET_MINUTES;

export interface GetServiceUptimeStatusOut extends ServiceUptimeTargetInfo {
  readonly windowHours: number;
  readonly bucketMinutes: number;
  readonly buckets: readonly UptimeCheckBucket[];
  readonly totalChecks: number;
  readonly upChecks: number;
  readonly availabilityPercent: number | null;
}

export async function getServiceUptimeStatus(
  repo: ServiceUptimeRepository,
  target: ServiceUptimeTargetInfo,
  now: Date = new Date(),
): Promise<GetServiceUptimeStatusOut> {
  const bucketMs = UPTIME_BUCKET_MINUTES * 60_000;
  const since = new Date(now.getTime() - bucketMs * UPTIME_BUCKET_COUNT);
  const records = target.configured ? await repo.listSince(target.service, since) : [];
  const checks = records
    .filter((r) => r.checkedAt.getTime() < now.getTime())
    .map((r) => ({ checkedAt: r.checkedAt.toISOString(), isUp: r.isUp }));
  const { totalChecks, upChecks, availabilityPercent } = computeUptimeAvailability(checks);
  const buckets = bucketUptimeChecks(checks, { windowEnd: now, bucketMs, bucketCount: UPTIME_BUCKET_COUNT });
  return { ...target, windowHours: UPTIME_WINDOW_HOURS, bucketMinutes: UPTIME_BUCKET_MINUTES, buckets, totalChecks, upChecks, availabilityPercent };
}
