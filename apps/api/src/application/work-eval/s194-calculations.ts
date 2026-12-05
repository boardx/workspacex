import { bucket, days, formatter, localDay } from "./s168-calendar";
import type { Interval, OpsArtifact, Ticket, TimedTicket } from "./s194-types";
import { instant, isoDay } from "./source-values";

type Policy = Extract<OpsArtifact, { kind: "ops-sla" }>;
type Calendar = Extract<OpsArtifact, { kind: "ops-calendar" }>;
type Definitions = Extract<OpsArtifact, { kind: "ops-definitions" }>;

export function isoWeek(day: string) {
  const monday = isoDay(bucket(day, "W").at);
  const thursday = new Date(monday + 3 * days);
  const year = thursday.getUTCFullYear();
  return year + "-W" + String(Math.ceil((thursday.getTime() - Date.UTC(year, 0, 1) + days) / (7 * days))).padStart(2, "0");
}

export function businessClock(policy: Policy, calendar: Calendar | undefined, first: number, end: number) {
  const zone = policy.timeZone;
  const local = formatter(zone);
  const firstDay = localDay(first, local);
  const endDay = localDay(end, local);
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
  if (!clock.test(policy.hours.start) || !clock.test(policy.hours.end) || policy.hours.start >= policy.hours.end
    || isoDay(endDay) - isoDay(firstDay) > days * 3660
    || calendar && (calendar.startDate > firstDay || calendar.endDate < endDay)) return undefined;
  const offsetFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" });
  const offsetAt = (at: number) => offsetFormat.formatToParts(at).find(part => part.type === "timeZoneName")?.value.slice(3) || "+00:00";
  function toInstant(date: string, time: string) {
    const wall = date + "T" + time + ":00";
    const guess = Date.parse(wall + offsetAt(Date.parse(wall + "Z")));
    const adjusted = Date.parse(wall + offsetAt(guess));
    return offsetAt(adjusted) === offsetAt(guess) ? adjusted : NaN;
  }
  const windows: (Interval & { previous: number })[] = [];
  const makeUps = new Set(calendar?.makeUpDates);
  const holidays = new Set(calendar?.nonWorkingDates);
  const weeksOff = new Set(calendar?.holidayWeeks);
  let cumulative = 0;
  for (let cursor = isoDay(firstDay); cursor <= isoDay(endDay); cursor += days) {
    const date = new Date(cursor).toISOString().slice(0, 10);
    if (!makeUps.has(date) && (!policy.workWeek.includes(new Date(cursor).getUTCDay()) || holidays.has(date) || weeksOff.has(isoWeek(date)))) continue;
    const from = toInstant(date, policy.hours.start);
    const to = toInstant(date, policy.hours.end);
    if (!(to > from)) return undefined;
    windows.push({ start: from, end: to, previous: cumulative });
    cumulative += to - from;
  }
  function progress(at: number) {
    let lo = 0;
    let hi = windows.length;
    while (lo < hi) {
      const middle = (lo + hi) >>> 1;
      if (windows[middle]!.start <= at) lo = middle + 1;
      else hi = middle;
    }
    const window = windows[lo - 1];
    return window ? window.previous + Math.max(0, Math.min(at, window.end) - window.start) : 0;
  }
  return (from: number, to: number) => Math.max(0, progress(to) - progress(from));
}

const simple = (a: number, b: number) => Math.max(0, b - a);
export function duration(opened: number, until: number, paused: Interval[], clock: (a: number, b: number) => number = simple) {
  return Math.max(0, clock(opened, until) - paused.reduce((sum, interval) => {
    const end = Math.min(interval.end, until);
    const start = Math.max(interval.start, opened);
    return sum + (end > start ? clock(start, end) : 0);
  }, 0));
}

export function measureTickets(tickets: Ticket[], definitions: Definitions, policy: Policy, end: number) {
  const measures: TimedTicket[] = [];
  const dataQuality = { missingFirstResponse: 0, overlappingStatus: 0, timezoneAmbiguous: 0 };
  function dated(input: string | undefined) {
    const value = input ? instant(input) : NaN;
    if (input && !Number.isFinite(value)) dataQuality.timezoneAmbiguous++;
    return value;
  }
  for (const ticket of tickets) {
    const opened = dated(ticket.openedAt);
    if (!Number.isFinite(opened) || opened > end) continue;
    const currentStatus = new Map<number, string>();
    let previous = opened;
    let chronologyInvalid = false;
    for (const entry of ticket.statusHistory) {
      const at = dated(entry.at);
      if (!Number.isFinite(at) || at > end) continue;
      if (at < previous || currentStatus.has(at) && currentStatus.get(at) !== entry.status) chronologyInvalid = true;
      previous = at;
      if (at >= opened) currentStatus.set(at, entry.status);
    }
    if (chronologyInvalid) dataQuality.overlappingStatus++;
    const closed = dated(ticket.closedAt);
    const recordedReopens = [...new Set((ticket.reopenedAt ?? []).map(dated).filter(at => at >= opened && at <= end))].sort((a,b)=>a-b);
    if (closed >= opened && closed <= end) currentStatus.set(closed, "closed");
    for (const at of recordedReopens) if (!currentStatus.has(at) || currentStatus.get(at) === "closed") currentStatus.set(at, "open");
    const history = [...currentStatus].sort(([a],[b])=>a-b);
    const closes: number[] = [];
    const reopens: number[] = [];
    let openAtEnd = true;
    for (const [at, state] of history) {
      const open = state !== "closed" && state !== "resolved";
      if (open === openAtEnd) continue;
      if (open) reopens.push(at);
      else closes.push(at);
      openAtEnd = open;
    }
    const lastClose = closes.at(-1);
    const latest = history.at(-1)?.[1] ?? (instant(ticket.openedAt) <= end ? ticket.status : "");
    const owner = latest === "waiting-on-customer" ? "waitingOnCustomer" : latest === "waiting-on-third-party" ? "waitingOnThirdParty" : "waitingOnUs";
    if (chronologyInvalid) continue;
    const pauses = (states: string[]) => history.flatMap(([at, status], index) =>
      states.includes(status) && at < end ? [{ start: at, end: history[index + 1]?.[0] ?? end }] : []);
    const response = dated(definitions.response === "first-human-reply" ? ticket.firstHumanResponseAt : ticket.firstResponseAt ?? ticket.firstHumanResponseAt);
    if (!(response >= opened && response <= end)) dataQuality.missingFirstResponse++;
    measures.push({ ticket, opened, closed: !openAtEnd ? lastClose : undefined, closingEvents: closes, reopens, owner,
      response: response >= opened && response <= end ? response : undefined, openAtEnd,
      slaPauses: pauses(policy.pauseStatuses), resolutionPauses: pauses([...definitions.resolutionExcludesStatuses, "closed", "resolved"]) });
  }
  return { measures, dataQuality };
}

export function percentile(values: number[], ratio: number) {
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * ratio) - 1];
}
export function percentiles(values: number[]) {
  return values.length ? { p50: percentile(values, 0.5), p90: percentile(values, 0.9), p95: percentile(values, 0.95) } : {};
}
