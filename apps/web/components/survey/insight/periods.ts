import type { Day } from "./analysis";

const dayMs = 86_400_000;
const dateAt = (utc: number) => new Date(utc).toISOString().slice(0, 10);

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
