import type { WorkCalendarFixture } from "./fixture-tools";
import { formatter, localDay } from "./s168-calendar";
import type { Level, SupportArtifact } from "./s187-types";

type Policy = Extract<SupportArtifact, { kind: "sla" }>;
const missing = (marker: string) => ({ firstResponseDueAt: marker, nextUpdateDueAt: marker });

export function calculateSla(receivedAt: number, tier: string, level: Level, zone: string,
  policy: Policy | undefined, calendar: WorkCalendarFixture | null) {
  const targets = policy?.tiers[tier]?.[level];
  if (!policy || !targets || ![targets.firstResponseBusinessHours, targets.updateBusinessHours]
    .every(value => Number.isFinite(value) && value > 0)) return missing("policy-missing");
  const dateFormat = formatter(zone);
  const receivedDay = localDay(receivedAt, dateFormat);
  const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
  if (!calendar || zone !== policy.timeZone || receivedDay < calendar.startDate || receivedDay > calendar.endDate
    || !clockPattern.test(policy.hours.start) || !clockPattern.test(policy.hours.end) || policy.hours.start >= policy.hours.end) {
    return missing("calendar-missing");
  }
  const clock = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" });
  const instantForWallTime = (day: string, hour: string) => {
    const wall = day + "T" + hour + ":00";
    const offsetAt = (at: number) => clock.formatToParts(at).find(part => part.type === "timeZoneName")?.value.slice(3) || "+00:00";
    const candidate = Date.parse(wall + offsetAt(Date.parse(wall + "Z")));
    const offset = offsetAt(candidate);
    const instant = Date.parse(wall + offset);
    return offsetAt(instant) === offset ? instant : NaN;
  };
  const windows = [...new Set(calendar.workingDates)].sort().filter(day => day >= receivedDay && day <= calendar.endDate)
    .map(day => ({ start: Math.max(receivedAt, instantForWallTime(day, policy.hours.start)), end: instantForWallTime(day, policy.hours.end) }))
    .filter(window => window.end > window.start);
  const deadline = (hours: number) => {
    let remaining = Math.ceil(hours * 3_600_000);
    for (const window of windows) {
      const available = window.end - window.start;
      if (remaining <= available) return new Date(window.start + remaining).toISOString().replace(/\.000Z$/u, "Z");
      remaining -= available;
    }
    return "calendar-missing";
  };
  const resolution = targets.resolutionBusinessHours;
  return { firstResponseDueAt: deadline(targets.firstResponseBusinessHours), nextUpdateDueAt: deadline(targets.updateBusinessHours),
    ...(resolution && Number.isFinite(resolution) && resolution > 0 ? { resolutionTargetAt: deadline(resolution) } : {}) };
}
