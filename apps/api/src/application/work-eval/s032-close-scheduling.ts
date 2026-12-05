import { days } from "./s168-calendar";
import type { Calendar, Row } from "./s032-close-plan-types";

type Schedules = { rows: Row[]; criticalPath: string[]; blockingRows: string[]; indeterminateRows: string[];
  earliestCredibleSignDate: string | null; feasibility: "indeterminate" | "infeasible" | "feasible" };
const key = (date: number) => new Date(date).toISOString().slice(0, 10);
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

export function orderRows(rows: Row[]) {
  const byId = new Map(rows.map(row => [row.rowId, row]));
  const states = new Map<string, boolean>();
  const cycle = new Set<string>();
  const chain: string[] = [];
  const ordered: Row[] = [];
  function visit(row: Row) {
    const state = states.get(row.rowId);
    if (state === true) return;
    if (state === false) {
      for (const id of chain.slice(chain.indexOf(row.rowId))) cycle.add(id);
      return;
    }
    states.set(row.rowId, false);
    chain.push(row.rowId);
    for (const dep of row.dependsOn) {
      const candidate = byId.get(dep);
      if (candidate) visit(candidate);
    }
    chain.pop();
    states.set(row.rowId, true);
    ordered.push(row);
  }
  for (const row of rows) visit(row);
  return { ordered, cycle: [...cycle].sort(compare) };
}

function workingCalendar(calendar?: Calendar) {
  const closed = new Set(calendar?.nonWorkingDates);
  const open = new Set(calendar?.workingDates);
  const working = (date: number) => {
    const iso = key(date);
    const weekday = new Date(date).getUTCDay();
    return open.has(iso) || weekday !== 0 && weekday !== 6 && !closed.has(iso);
  };
  function shift(day: number, offset: number, direction = 1) {
    let cursor = day;
    let remaining = Math.abs(offset);
    const step = (offset < 0 ? -1 : offset > 0 ? 1 : direction) * days;
    if (!remaining) {
      while (!working(cursor)) cursor += step;
      return cursor;
    }
    while (remaining) {
      cursor += step;
      if (working(cursor)) remaining--;
    }
    return cursor;
  }
  function float(earliest: number, latest: number) {
    const from = Math.min(earliest, latest);
    const to = Math.max(earliest, latest);
    let span = 0;
    for (let date = from + days; date <= to; date += days) if (working(date)) span++;
    return earliest > latest ? -span : span;
  }
  return { shift, float };
}

export function schedule(ordered: Row[], asOf: string, target: string, calendar?: Calendar, priorRows: Row[] = []): Schedules {
  const { shift, float } = workingCalendar(calendar);
  const start = shift(Date.parse(asOf), 0);
  const deadline = shift(Date.parse(target), 0, -1);
  const ends = new Map<string, number | null>();
  const path = new Map<string, string[]>();
  const children = new Map<string, Row[]>();
  const old = new Map(priorRows.map(row => [row.rowId, row]));
  const remaining = (row: Row) => row.status === "done" ? 0 : row.durationDays;
  for (const row of ordered) for (const dep of row.dependsOn) {
    children.set(dep, [...(children.get(dep) ?? []), row]);
  }
  for (const row of ordered) {
    const dependencies = row.dependsOn.map(id => ({ id, end: ends.get(id) ?? null }));
    const slowest = dependencies.slice().sort((a, b) => (b.end ?? Infinity) - (a.end ?? Infinity) || compare(a.id, b.id))[0];
    const duration = remaining(row);
    const earliestStart = dependencies.some(item => item.end === null) ? null : Math.max(start, ...dependencies.map(item => item.end ?? start));
    ends.set(row.rowId, row.status === "done" ? start : earliestStart === null || duration === null ? null : shift(earliestStart, duration));
    path.set(row.rowId, [...(slowest ? path.get(slowest.id) ?? [] : []), row.rowId]);
  }
  const latest = new Map<string, number | null>();
  for (const row of ordered.slice().reverse()) {
    const successors = children.get(row.rowId) ?? [];
    const finishes = successors.map(child => {
      const end = latest.get(child.rowId);
      const duration = remaining(child);
      return end == null || duration === null ? null : shift(end, -duration);
    });
    latest.set(row.rowId, finishes.some(value => value === null) ? null : Math.min(deadline, ...finishes.map(value => value!)));
  }
  const terminals = ordered.filter(row => !children.has(row.rowId));
  const worst = terminals.slice().sort((a, b) => (ends.get(b.rowId) ?? Infinity) - (ends.get(a.rowId) ?? Infinity)
    || compare(a.rowId, b.rowId))[0];
  const indeterminateRows = ordered.filter(row => remaining(row) === null).map(row => row.rowId);
  const computed = ordered.some(row => row.status !== "done") && worst ? ends.get(worst.rowId) ?? null : Date.parse(asOf);
  const earliest = indeterminateRows.length ? null : computed;
  const feasibility = earliest === null ? "indeterminate" : earliest > Date.parse(target) ? "infeasible" : "feasible";
  const criticalPath = worst ? path.get(worst.rowId) ?? [] : [];
  const rows = ordered.map(row => {
    const latestFinish = latest.get(row.rowId) ?? null;
    const earliestFinish = ends.get(row.rowId) ?? null;
    const totalFloatDays = latestFinish === null || earliestFinish === null ? null : float(earliestFinish, latestFinish);
    const previous = old.get(row.rowId);
    const retained = previous && row.status !== "done" && row.status !== "done-unverified";
    const wasOverdue = retained && previous.latestFinish !== null && previous.latestFinish < asOf;
    const status = wasOverdue ? "overdue" : retained && latestFinish !== null && latestFinish < start ? "overdue"
      : retained && (row.status === "at-risk" || totalFloatDays === null || totalFloatDays < 0) ? "at-risk" : retained ? "on-track" : row.status;
    return { ...row, latestFinish: latestFinish === null ? null : key(latestFinish), earliestFinish: earliestFinish === null ? null : key(earliestFinish),
      totalFloatDays, status, ...(priorRows.length && { change: previous ? previous.status === status ? "unchanged" as const : "status-changed" as const : "new" as const }) };
  });
  return { rows, criticalPath, indeterminateRows, feasibility, earliestCredibleSignDate: earliest === null ? null : key(earliest),
    blockingRows: feasibility === "infeasible" ? rows.filter(row => criticalPath.includes(row.rowId) && (row.totalFloatDays ?? 0) < 0).map(row => row.rowId) : [] };
}
