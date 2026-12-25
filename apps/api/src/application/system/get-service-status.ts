import type { systemUptime as C } from "@repo/contracts";
import { classifyFailure } from "../../domain/system/service-incident";
import type { ServiceStatusTarget, ServiceUptimeCheckRecord, ServiceUptimeRepository } from "./uptime-ports";

const DAY_MS = 86_400_000;
const HISTORY_DAYS = 30;
const STALE_AFTER_MS = 180_000;
type Incident = C.ServiceStatus["incidents"][number];
type Component = C.ServiceStatus["services"][number];

function summarize(
  id: ServiceStatusTarget["id"], records: readonly ServiceUptimeCheckRecord[], from: number, now: number,
): { component: Component; incidents: Incident[] } {
  const days = Array.from({ length: HISTORY_DAYS }, (_, index) => ({
    date: new Date(from + index * DAY_MS).toISOString().slice(0, 10),
    checks: 0,
    downChecks: 0,
  }));
  const samples = records
    .filter(({ checkedAt }) => checkedAt.getTime() >= from && checkedAt.getTime() <= now)
    .sort((a, b) => a.checkedAt.getTime() - b.checkedAt.getTime());
  const incidents: Incident[] = [];
  let failed = 0;
  let failingSince: number | undefined;
  let ongoing: Incident | undefined;
  for (const sample of samples) {
    const at = sample.checkedAt.getTime();
    const day = days[Math.floor((at - from) / DAY_MS)]!;
    day.checks++;
    if (sample.isUp) {
      if (ongoing) ongoing.resolvedAt = sample.checkedAt.toISOString();
      ongoing = undefined;
      failingSince = undefined;
      continue;
    }
    day.downChecks++;
    failed++;
    if (ongoing) continue;
    // The timeline and alert delivery must agree on concurrent probes and missed intervals.
    const phase = classifyFailure(failingSince, at);
    if (phase === "start") failingSince = at;
    if (phase === "confirm" && failingSince !== undefined) {
      ongoing = { service: id, startedAt: new Date(failingSince).toISOString(), resolvedAt: null };
      incidents.push(ongoing);
    }
  }
  const last = samples.at(-1);
  const component: Component = {
    id,
    status: !last || now - last.checkedAt.getTime() > STALE_AFTER_MS ? "unknown"
      : last.isUp ? "up" : ongoing ? "down" : "degraded",
    checkedAt: last?.checkedAt.toISOString() ?? null,
    latencyMs: last?.latencyMs ?? null,
    availability: samples.length ? 100 * (samples.length - failed) / samples.length : null,
    days,
  };
  return { component, incidents };
}

/** The authenticated summary exposes only public component IDs, never raw probe records or targets. */
export async function getServiceStatus(
  repo: ServiceUptimeRepository, targets: readonly ServiceStatusTarget[], now = new Date(),
): Promise<C.ServiceStatus> {
  const from = (Math.floor(now.getTime() / DAY_MS) - HISTORY_DAYS + 1) * DAY_MS;
  const results = await Promise.all(targets.map(async ({ id, service }) => {
    const records = await repo.listSince(service, new Date(from));
    return summarize(id, records, from, now.getTime());
  }));
  return {
    generatedAt: now.toISOString(),
    services: results.map(({ component }) => component),
    incidents: results.flatMap(({ incidents }) => incidents)
      .sort((a, b) => Number(a.resolvedAt !== null) - Number(b.resolvedAt !== null)
        || b.startedAt.localeCompare(a.startedAt))
      .slice(0, 20),
  };
}

/** Never serve yesterday's window or keep a component green once its last check has expired. */
export function serviceStatusExpiresAt(snapshot: C.ServiceStatus): number {
  const now = Date.parse(snapshot.generatedAt);
  return Math.min(
    now + 30_000,
    (Math.floor(now / DAY_MS) + 1) * DAY_MS,
    ...snapshot.services.map(({ checkedAt, status }) =>
      checkedAt && status !== "unknown" ? Date.parse(checkedAt) + STALE_AFTER_MS + 1 : Infinity),
  );
}
