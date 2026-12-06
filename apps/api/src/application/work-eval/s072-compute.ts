import { noiseBand } from "./s072/noise-band.mjs";
import type { Decomposition, Grain, Metric, Movement, Params, Point, Range, S072Window } from "./s072-types";

const day = 86_400_000;
export const dateOnly = (value: string) => new Date(value).toISOString().slice(0, 10);
export function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/u.test(value) && Number.isFinite(Date.parse(value)) && dateOnly(value) === value;
}
export const elapsedDays = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / day;
export const shiftDays = (value: string, days: number) => dateOnly(new Date(Date.parse(value) + days * day).toISOString());
const monthIndex = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1;
const shiftMonths = (value: string, months: number) => {
  const original = new Date(value);
  const first = new Date(value);
  first.setUTCDate(1);
  first.setUTCMonth(first.getUTCMonth() + months);
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  first.setUTCDate(Math.min(original.getUTCDate(), last.getUTCDate()));
  return first.toISOString().slice(0, 10);
};
export function shiftPeriod(value: string, grain: Grain, periods: number) {
  return grain === "month" ? shiftMonths(value, periods) : shiftDays(value, periods * (grain === "week" ? 7 : 1));
}
export function periodCount(range: Range, grain: Grain) {
  return grain === "month" ? monthIndex(range.end) - monthIndex(range.start) : elapsedDays(range.start, range.end) / (grain === "week" ? 7 : 1);
}
const inRange = (value: string, range: Range) => range.start <= value && value < range.end;

export function resolveWindow(window: Omit<S072Window, "comparison"> & { comparison?: Range }, asOf: string): S072Window | undefined {
  const range = window.current;
  if (!validDate(range.start) || !validDate(range.end) || range.start >= range.end || range.end > asOf) return;
  const width = periodCount(range, window.grain);
  if (!Number.isSafeInteger(width) || width <= 0 || shiftPeriod(range.start, window.grain, width) !== range.end) return;
  const comparison = window.comparison ?? { start: shiftPeriod(range.start, window.grain, -width), end: range.start };
  if (!validDate(comparison.start) || !validDate(comparison.end) || comparison.start >= comparison.end || comparison.end > range.start
    || periodCount(comparison, window.grain) !== width || shiftPeriod(comparison.start, window.grain, width) !== comparison.end) return;
  return { ...window, comparison };
}
export const comparableWindow = (range: Range, grain: Grain): Range => grain === "month"
  ? { start: shiftMonths(range.start, -12), end: shiftMonths(range.end, -12) }
  : { start: shiftDays(range.start, -364), end: shiftDays(range.end, -364) };

export function expectedDates(range: Range, grain: Grain) {
  const count = periodCount(range, grain);
  if (!Number.isSafeInteger(count) || count < 1) return [];
  return Array.from({ length: count }, (_, i) => shiftPeriod(range.start, grain, i));
}

const total = (rows: readonly number[]) => rows.reduce((acc, value) => acc + value, 0);
const segmentKey = (point: Point) => JSON.stringify(Object.entries(point.segment ?? {}).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
export function validPoints(points: Point[]) {
  const seen = new Set<string>();
  return points.every(row => {
    const key = JSON.stringify([row.periodStart, segmentKey(row)]);
    if (seen.has(key) || !validDate(row.periodStart) || !Number.isFinite(row.value)
      || row.numerator !== undefined && (!Number.isFinite(row.numerator) || row.numerator < 0)
      || row.denominator !== undefined && (!Number.isFinite(row.denominator) || row.denominator < 0)
      || row.numerator !== undefined && row.denominator !== undefined && row.numerator > row.denominator) return false;
    seen.add(key);
    return true;
  });
}

function aggregateRows(rows: Point[], kind: Metric["aggregation"]): { value: number | null; denominator?: number } {
  if (!rows.length) return { value: null };
  if (kind === "ratio" && rows.every(row => row.numerator !== undefined && row.denominator !== undefined)) {
    const denominator = total(rows.map(row => row.denominator ?? 0));
    return { value: denominator ? total(rows.map(row => row.numerator ?? 0)) / denominator : null, denominator };
  }
  if (kind === "ratio" || kind === "mean") {
    const weightable = kind === "mean" && rows.every(row => row.denominator !== undefined && row.denominator > 0);
    const denominator = weightable ? total(rows.map(row => row.denominator ?? 0)) : rows.length;
    return { value: total(rows.map(row => row.value * (weightable ? row.denominator ?? 0 : 1))) / denominator };
  }
  return { value: total(rows.map(row => row.value)) };
}

function selectPartition(rows: Point[]) {
  const totals = rows.filter(row => Object.keys(row.segment ?? {}).length === 0);
  if (totals.length) return totals;
  const partitions = new Map<string, Point[]>();
  for (const row of rows) {
    const dims = JSON.stringify(Object.keys(row.segment ?? {}).sort());
    const selected = partitions.get(dims) ?? [];
    selected.push(row);
    partitions.set(dims, selected);
  }
  return [...partitions.values()].sort((a, b) => b.length - a.length)[0] ?? [];
}

export function summarize(points: Point[], range: Range, grain: Grain, kind: Metric["aggregation"]) {
  const dates = expectedDates(range, grain);
  const byDate = new Map<string, Point[]>();
  for (const row of points) if (inRange(row.periodStart, range)
    || kind === "cumulative" && row.periodStart === shiftPeriod(range.start, grain, -1)) {
    const prior = byDate.get(row.periodStart) ?? [];
    prior.push(row);
    byDate.set(row.periodStart, prior);
  }
  const missing = dates.filter(date => !byDate.has(date));
  const present = dates.filter(date => byDate.has(date));
  const newest = present.at(-1);
  if (kind === "cumulative") {
    const prev = byDate.get(shiftPeriod(range.start, grain, -1)) ?? [];
    const latest = newest ? byDate.get(newest) ?? [] : [];
    const before = aggregateRows(selectPartition(prev), "count").value;
    const after = aggregateRows(selectPartition(latest), "count").value;
    return { value: before !== null && after !== null && after >= before ? after - before : null,
      missing, newest, expected: dates.length, denominator: undefined };
  }
  const selected = present.flatMap(date => selectPartition(byDate.get(date) ?? []));
  const result = aggregateRows(selected, kind);
  return { ...result, missing, newest, expected: dates.length };
}

export function historicalValues(points: Point[], range: Range, grain: Grain, kind: Metric["aggregation"], params: Params,
  minDenominator: number, changes: string[] = []) {
  const count = periodCount(range, grain);
  if (!Number.isSafeInteger(count) || count < 1) return [];
  const stride = grain === "day" ? Math.ceil(count / 7) * 7 : count;
  const baseline: { periodStart: string; value: number }[] = [];
  for (let i = params.baselinePeriods; i >= 1; i--) {
    const start = shiftPeriod(range.start, grain, -stride * i);
    const end = shiftPeriod(start, grain, count);
    if (changes.some(change => inRange(change.slice(0, 10), { start, end: range.start }))) continue;
    const historic = summarize(points, { start, end }, grain, kind);
    if (historic.value !== null && historic.missing.length === 0
      && (kind !== "ratio" || historic.denominator !== undefined && historic.denominator >= minDenominator)) {
      baseline.push({ periodStart: start, value: historic.value });
    }
  }
  return baseline;
}

export function movementAgainstBand(value: number | null, values: number[], k: number, denominatorOK: boolean) {
  if (!denominatorOK) return { movement: "insufficient-sample" as Movement };
  const band = noiseBand(values, k);
  if (!band || value === null) return { movement: "no-baseline" as Movement };
  const movement: Movement = value < band.low ? "down" : value > band.high ? "up" : "flat";
  return { movement, noiseBand: band };
}

export function segmentDecomposition(points: Point[], dimension: string, window: S072Window, minDenominator: number,
  current: number, previous: number): Decomposition | undefined {
  const collect = (range: Range) => {
    const groups = new Map<string, Point[]>();
    const byDay = new Map<string, Point[]>();
    for (const point of points) if (inRange(point.periodStart, range) && point.segment && Object.hasOwn(point.segment, dimension)) {
      const daily = byDay.get(point.periodStart) ?? [];
      daily.push(point);
      byDay.set(point.periodStart, daily);
    }
    for (const day of byDay.values()) for (const point of selectPartition(day)) {
      const key = point.segment?.[dimension];
      if (!key) continue;
      const rows = groups.get(key) ?? [];
      rows.push(point);
      groups.set(key, rows);
    }
    return new Map([...groups].map(([key, rows]) => [key, aggregateRows(rows, "ratio")]));
  };
  const old = collect(window.comparison);
  const next = collect(window.current);
  const keys = [...new Set([...old.keys(), ...next.keys()])].sort();
  if (keys.length < 2) return;
  const pairs = keys.flatMap(key => {
    const a = old.get(key);
    const b = next.get(key);
    return a && b && a.denominator !== undefined && b.denominator !== undefined && a.denominator >= minDenominator
      && b.denominator >= minDenominator && a.value !== null && b.value !== null
      ? [{ key, oldRate: a.value, newRate: b.value, oldN: a.denominator, newN: b.denominator }] : [];
  });
  if (pairs.length !== keys.length) return;
  const oldTotal = total(pairs.map(row => row.oldN));
  const newTotal = total(pairs.map(row => row.newN));
  if (!(oldTotal > 0 && newTotal > 0)) return;
  const tolerance = 1e-6 * Math.abs(current - previous) + 1e-9;
  if (Math.abs(total(pairs.map(row => row.oldRate * row.oldN / oldTotal)) - previous) > tolerance
    || Math.abs(total(pairs.map(row => row.newRate * row.newN / newTotal)) - current) > tolerance) return;
  const segments = pairs.map(row => ({ key: row.key,
    rateContribution: row.newN / newTotal * (row.newRate - row.oldRate),
    mixContribution: (row.newN / newTotal - row.oldN / oldTotal) * row.oldRate }));
  const mix = Math.abs(total(segments.map(row => row.mixContribution)));
  const rate = Math.abs(total(segments.map(row => row.rateContribution)));
  const primaryDriver = mix + rate < tolerance ? "mixed" : mix >= rate ? "mix-shift" : "rate";
  const sign = Math.sign(current - previous);
  const simpsonFlag = sign !== 0 && total(pairs.filter(row => Math.sign(row.newRate - row.oldRate) === -sign).map(row => row.newN / newTotal)) >= .8;
  return { dimension, primaryDriver, segments, simpsonFlag };
}

export function sampleSummary(values: number[]): { baseline: number | null; sd?: number } {
  if (!values.length) return { baseline: null };
  const baseline = total(values) / values.length;
  const sd = values.length > 1 ? Math.sqrt(total(values.map(value => (value - baseline) ** 2)) / (values.length - 1)) : undefined;
  return { baseline, ...(sd !== undefined ? { sd } : {}) };
}
