/**
 * issue #2645 -- Runs one health probe and records the result. Called periodically by
 * `infrastructure/system/service-uptime-poll-worker.ts`.
 *
 * ⚠ Probe failure itself (network error / timeout / non-2xx) is not an "exception" to this use
 *   case -- it is the reason this use case exists: faithfully record "unreachable this time" as an
 *   `isUp: false` row rather than making the caller catch exceptions. `ServiceUptimeProbe.check`'s
 *   contract already guarantees it never throws.
 */
import type { LoggerPort } from "../ports/logger.port";
import type { ServiceStatusTarget, ServiceUptimeProbe, ServiceUptimeRepository } from "./uptime-ports";

/** Sweep expired rows every N successful records -- same `HOUSEKEEPING_EVERY` pattern as `pg-error-log-writer.ts` to avoid sweeping every call. */
export const UPTIME_HOUSEKEEPING_EVERY = 200;
export const UPTIME_RETENTION_DAYS = 30;

export interface RecordServiceUptimeCheckDeps {
  readonly probe: ServiceUptimeProbe;
  readonly repo: ServiceUptimeRepository;
  readonly logger: LoggerPort;
  readonly now: () => Date;
}

export interface RecordServiceUptimeCheckInput {
  readonly id?: ServiceStatusTarget["id"];
  readonly service: string;
  readonly url: string;
  readonly timeoutMs: number;
  /** Invocation count so far (used to decide whether to sweep expired rows this time), held by the caller (worker). */
  readonly callCount: number;
}

export async function recordServiceUptimeCheck(
  deps: RecordServiceUptimeCheckDeps,
  input: RecordServiceUptimeCheckInput,
): Promise<ServiceUptimeProbeResultForRecord> {
  const result = await deps.probe.check(input.url, input.timeoutMs, input.id);
  const checkedAt = deps.now();
  await deps.repo.record({
    service: input.service,
    checkedAt,
    isUp: result.isUp,
    latencyMs: result.latencyMs,
    error: result.error,
  });
  if (!result.isUp) {
    deps.logger.error("service uptime check: target reported down", {
      traceId: "service-uptime-poll-worker",
      err: result.error,
      detail: { service: input.service },
    });
  }
  if (input.callCount % UPTIME_HOUSEKEEPING_EVERY === 0) {
    // Retention failures must not suppress the notification for an already stored check.
    try {
      await deps.repo.sweepExpired(UPTIME_RETENTION_DAYS);
    } catch (err) {
      deps.logger.error("service uptime retention failed", { traceId: "service-uptime-poll-worker", err });
    }
  }
  return { checkedAt, isUp: result.isUp };
}

interface ServiceUptimeProbeResultForRecord {
  readonly checkedAt: Date;
  readonly isUp: boolean;
}
