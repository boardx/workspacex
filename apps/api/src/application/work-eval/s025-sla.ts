import { days, formatter, localDay } from "./s168-calendar";
import type { Calendar, Jurisdiction } from "./s025-triage-types";

const hourMs = 3_600_000;
const windows = [[9, 12], [13, 18]] as const;
export function defaultSlaCalendar(jurisdiction: Jurisdiction): Calendar {
  return { id: "weekday-calendar", timezone: jurisdiction === "CN" ? "Asia/Shanghai" : "America/New_York" };
}

export function workDeadline(start: number, hours: number, calendar: Calendar) {
  const dateFormatter = formatter(calendar.timezone);
  const clock = new Intl.DateTimeFormat("en-US", { timeZone: calendar.timezone, timeZoneName: "longOffset" });
  const offset = (instant: number) => clock.formatToParts(instant).find(part => part.type === "timeZoneName")?.value.slice(3) || "+00:00";
  let remaining = Math.ceil(hours * hourMs);
  let cursor = Date.parse(localDay(start, dateFormatter));
  const holidays = new Set(calendar.holidays);
  const workOverrides = new Set(calendar.workOverrides);
  // SLA settings are finite, and this upper bound also protects an exhausted calendar.
  for (let i = 0; i < 3660; i++, cursor += days) {
    const date = new Date(cursor);
    const day = date.toISOString().slice(0, 10);
    if (!workOverrides.has(day) && (holidays.has(day) || [0, 6].includes(date.getUTCDay()))) continue;
    const zone = offset(cursor + 15 * hourMs);
    for (const [from, to] of windows) {
      const wallStart = Date.parse(day + "T" + String(from).padStart(2, "0") + ":00:00" + zone);
      const wallEnd = Date.parse(day + "T" + String(to).padStart(2, "0") + ":00:00" + zone);
      const active = Math.max(start, wallStart);
      const usable = wallEnd - active;
      if (usable <= 0) continue;
      if (remaining <= usable) return new Date(active + remaining + (cursor + from * hourMs - wallStart)).toISOString().replace(/\.\d{3}Z$/u, zone);
      remaining -= usable;
    }
  }
  return undefined;
}
