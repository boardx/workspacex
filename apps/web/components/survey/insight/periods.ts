import type { Day } from "./analysis";

const dayMs = 86_400_000;
const dateAt = (utc: number) => new Date(utc).toISOString().slice(0, 10);

export type DateRange = { from: string; until: string };

/** Shift calendar labels, not local instants. Both endpoints count, including leap days. */
export function adjacentRange({ from, until }: DateRange, direction: -1 | 1): DateRange | undefined {
  const start = Date.parse(from);
  const end = Date.parse(until);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return;
  const delta = direction * (end - start + dayMs);
  if (start + delta < Date.parse("0001-01-01") || end + delta > Date.parse("9999-12-31")) return;
  return { from: dateAt(start + delta), until: dateAt(end + delta) };
}

// Local calendar labels are already assigned. Use UTC ordinals for differences,
// keeping a DST transition from turning one calendar day into two bins.
export function periods(days: Day[], from = "", until = "", max = 7) {
  if (!days.length) return [];
  const start = Date.parse(from || days[0]!.date);
  const end = Date.parse(until || days.at(-1)!.date);
  const count = 1 + (end - start) / dayMs;
  if (!Number.isFinite(count) || count < 1 || max < 1) return [];
  const width = Math.ceil(count / max);
  const bins = Array.from({ length: Math.ceil(count / width) }, (_, i) => ({
    date: dateAt(start + i * width * dayMs),
    end: dateAt(Math.min(end, start + ((i + 1) * width - 1) * dayMs)),
    valid: 0,
    total: 0,
  }));
  for (const day of days) {
    const bin = bins[Math.floor((Date.parse(day.date) - start) / (width * dayMs))];
    if (bin) {
      bin.valid += day.valid;
      bin.total += day.total;
    }
  }
  return bins;
}
