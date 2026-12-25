/**
 * issue #2645 -- application-layer ports for service uptime pings (dependency inversion:
 * interfaces defined here, implemented in `infrastructure/system/*`).
 */

/** Result of a single health probe. `error` is a coarse reason for logs/diagnostics, not a raw stack trace. */
export interface ServiceUptimeProbeResult {
  readonly isUp: boolean;
  readonly latencyMs: number | null;
  readonly error: string | null;
}

/** Execute one HTTP health probe. Implementations handle timeouts/network errors without throwing -- a failed probe is an "outage" business outcome, not a port-level exception. */
export interface ServiceUptimeProbe {
  check(url: string, timeoutMs: number, id?: ServiceStatusTarget["id"]): Promise<ServiceUptimeProbeResult>;
}
export const SERVICE_UPTIME_PROBE = Symbol("ServiceUptimeProbe");

/** The public component ID is separate from the deployment's historical sample key. */
export interface ServiceStatusTarget {
  readonly id: "web" | "api" | "agent";
  readonly service: string;
  readonly url: string;
}
export const SERVICE_STATUS_TARGETS = Symbol("ServiceStatusTargets");

/** Only recorded outcomes reach the observer. Probe addresses and raw errors stay internal. */
export interface ServiceStatusObserver {
  observe(input: { service: ServiceStatusTarget["id"]; checkedAt: Date; isUp: boolean }): Promise<void>;
}
export const SERVICE_STATUS_OBSERVER = Symbol("ServiceStatusObserver");

export interface ServiceUptimeCheckRecord {
  readonly service: string;
  readonly checkedAt: Date;
  readonly isUp: boolean;
  readonly latencyMs: number | null;
  readonly error: string | null;
}

export interface ServiceUptimeRepository {
  record(entry: ServiceUptimeCheckRecord): Promise<void>;
  /** All records with `checkedAt >= since` (24-hour window ≈ 1440 rows); ordering is not guaranteed. */
  listSince(service: string, since: Date): Promise<readonly ServiceUptimeCheckRecord[]>;
  /** Purge records older than `olderThanDays` days -- same pattern as `sweepExpiredErrorLogs` for `error_logs`. */
  sweepExpired(olderThanDays: number): Promise<void>;
}
export const SERVICE_UPTIME_REPOSITORY = Symbol("ServiceUptimeRepository");

/**
 * Which service is probed and whether this deployment configures it -- `SystemUptimeController`
 * needs to distinguish "configured but no data yet" from "not configured at all" (see
 * `configured` field in contract `getServiceUptimeStatus` header), but the interface layer cannot
 * directly import the concrete config type from `infrastructure/system/service-uptime-config.ts`
 * (`lint-arch-deps` gate: under onion architecture, interface may only depend on application ports).
 * This port is that boundary -- `infrastructure` provides a read-only implementation wrapping `serviceUptimeConfig()`.
 */
export interface ServiceUptimeTargetInfo {
  readonly service: string;
  readonly configured: boolean;
  /** Actual probed URL, or `null` when unconfigured. For ops to see "what is being pinged", not for the frontend to call. */
  readonly target: string | null;
}
export interface ServiceUptimeTarget {
  info(): ServiceUptimeTargetInfo;
}
export const SERVICE_UPTIME_TARGET = Symbol("ServiceUptimeTarget");
