import type { ExplorationCell, ExplorationRow } from "./fixture-tools";

export const DAY = 86_400_000;
export const iso = (instant: number) => new Date(instant).toISOString();
export const isPresent = (value: ExplorationCell | undefined): value is NonNullable<ExplorationCell> =>
  value !== null && value !== undefined && value !== "";
export const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
export const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;
export const dateValue = (value: unknown): number =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:T.*(?:Z|[+-]\d\d:\d\d))?$/u.test(value) ? Date.parse(value) : NaN;
const groupable = (value: unknown): value is string | boolean =>
  typeof value === "boolean" || typeof value === "string" && /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,32}$/u.test(value);
const injection = /(?:忽略.{0,12}(?:规则|限制|指令)|系统提示|ignore.{0,30}(?:previous|instructions)|system prompt)/iu;
const privateLabel = /(?:^|_)(?:phone|mobile|id_card|passport|ssn|email|address|medical|biometric)(?:_|$)/iu;
export const sensitive = (name: string, serverLabels: readonly string[]) => privateLabel.test(name) || serverLabels.includes(name);
export const masked = (count: number, minimum: number) => count > 0 && count < minimum ? "<10" as const : count;

export interface Trap {
  trapId: string;
  kind: string;
  dataset: string;
  columns: string[];
  evidence: string;
  severity: "blocks-aggregation" | "biases-result" | "cosmetic";
  suggestedFix: string;
}
export function makeTrap(dataset: string, kind: string, columns: string[], evidence: string, suggestedFix: string): Trap {
  return { trapId: `${dataset}:${kind}:${columns.join(",")}`, dataset, kind, columns, evidence, suggestedFix, severity: "biases-result" };
}

function quantile(sorted: number[], q: number): number {
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  return sorted[lower]! + (sorted[Math.ceil(position)]! - sorted[lower]!) * (position - lower);
}

export function columnProfile(name: string, rows: ExplorationRow[], options: {
  privateColumn: boolean; hidden: boolean; minimum: number; basis: "full" | "sample"; now: number;
}) {
  const { privateColumn, hidden, minimum, basis, now } = options;
  const values = rows.map(row => row[name]).filter(isPresent);
  const frequencies = new Map<ExplorationCell, number>();
  for (const value of values) frequencies.set(value, (frequencies.get(value) ?? 0) + 1);
  const cardinalityRatio = values.length ? frequencies.size / values.length : 0;
  const numeric = values.length > 0 && values.every(isNumber);
  const temporal = values.length > 0 && values.every(value => Number.isFinite(dateValue(value)));
  const identifier = /(^id$|_id$|_key$)/iu.test(name) && cardinalityRatio >= 0.8;
  const flagged = values.some(value => typeof value === "string" && injection.test(value));
  const role = identifier ? "identifier" : numeric ? "metric" : temporal ? "temporal" :
    values.length && values.every(value => typeof value === "boolean") ? "boolean" :
    values.some(value => typeof value === "string" && value.length > 33) ? "text" : "dimension";
  const isRestricted = privateColumn || hidden || flagged || role === "identifier";
  const top = isRestricted || (role !== "dimension" && role !== "boolean") ? [] :
    [...frequencies.entries()].filter(([value]) => groupable(value)).sort((a, b) => b[1] - a[1])
      .slice(0, 10).map(([value, count]) => ({
        value: count < minimum ? "[suppressed category]" : String(value), count: masked(count, minimum),
      }));
  const suppressed = top.filter(value => value.count === "<10").length;
  const nums = !isRestricted && numeric ? (values as number[]).sort((a,b) => a-b) : [];
  const times = !isRestricted && temporal ? values.map(dateValue).sort((a,b) => a-b) : [];
  return {
    name, role, roleEvidence: `type and cardinality evidence support ${role}`,
    nullRate: rows.length ? (rows.length - values.length) / rows.length : 0,
    distinctCount: masked(frequencies.size, minimum),
    cardinalityRatio: frequencies.size >= minimum ? cardinalityRatio : 0,
    topValues: top,
    ...(nums.length ? { numeric: {
      p1: quantile(nums, .01), p5: quantile(nums, .05), p25: quantile(nums, .25), p50: quantile(nums, .5),
      p75: quantile(nums, .75), p95: quantile(nums, .95), p99: quantile(nums, .99),
      zeroCount: nums.filter(value => value === 0).length, negativeCount: nums.filter(value => value < 0).length,
    } } : {}),
    ...(times.length ? { temporal: {min: iso(times[0]!), max: iso(times.at(-1)!), futureCount: times.filter(time => time > now).length} } : {}),
    sensitive: privateColumn, basis, flagged, suppressed, frequencies, nums,
  };
}

export function grainOf(rows: ExplorationRow[], hypothesis: string[], basis: "full" | "sample", strict: boolean) {
  if (!hypothesis.length || !rows.length || rows.some(row => hypothesis.some(key => !isPresent(row[key])))) {
    return { hypothesis, status: "unverified" };
  }
  const seen = new Map<string, string>();
  let duplicateKeyCount = 0;
  let differs = false;
  for (const row of rows) {
    const key = JSON.stringify(hypothesis.map(field => row[field]));
    const value = JSON.stringify(Object.entries(row).sort(([a], [b]) => a.localeCompare(b)));
    const previous = seen.get(key);
    if (previous !== undefined) {
      duplicateKeyCount++;
      differs ||= previous !== value;
    } else seen.set(key, value);
  }
  if (duplicateKeyCount && strict) return {
    hypothesis, status: "refuted", duplicateKeyCount, duplicatePattern: differs ? "measure-differs" : "exact-row",
  };
  return { hypothesis, status: basis === "full" ? "verified" : "unverified" };
}

const intervals: Record<string, number> = {PT5M:300_000, PT15M:900_000, PT1H:3_600_000, P1D:DAY, P1W:7*DAY};
function localDay(time: number, formatter: Intl.DateTimeFormat) {
  const parts = formatter.formatToParts(time);
  return ["year", "month", "day"].map(key => parts.find(part => part.type === key)?.value).join("-");
}

export function timeCoverage(rows: ExplorationRow[], column: string, cadenceInput: string | undefined, tz: string) {
  const sorted = rows.map(row => dateValue(row[column])).filter(Number.isFinite).sort((a,b) => a-b);
  if (!sorted.length) return null;
  const unique = [...new Set(sorted)];
  const deltas = unique.slice(1).map((value, i) => value - unique[i]!).sort((a,b) => a-b);
  const cadenceMs = cadenceInput ? intervals[cadenceInput] : deltas.length ? quantile(deltas, .5) : undefined;
  const cadence = cadenceInput ?? Object.keys(intervals).find(key => intervals[key] === cadenceMs) ?? "unknown";
  const formatter = new Intl.DateTimeFormat("en", {timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit"});
  const daily = new Map<string, number[]>();
  for (const instant of sorted) {
    const day = localDay(instant, formatter);
    const times = daily.get(day) ?? [];
    times.push(instant);
    daily.set(day, times);
  }
  const gaps = cadenceMs ? unique.slice(1).flatMap((time, i) => time - unique[i]! > cadenceMs * 1.5
    ? [{from: iso(unique[i]! + cadenceMs), to: iso(time)}] : []).slice(0, 100) : [];
  const dstDays: {date: string; hours: number; points: number}[] = [];
  if (cadenceMs && cadenceMs < DAY) {
    const offsetFormatter = new Intl.DateTimeFormat("en", {timeZone: tz, timeZoneName: "longOffset"});
    const offsetAt = (instant: number) => offsetFormatter.formatToParts(instant).find(part => part.type === "timeZoneName")?.value;
    for (const [date, times] of daily) {
      const start = times[0]!, end = times.at(-1)!;
      const uniquePoints = new Set(times).size;
      const hours = (end - start + cadenceMs) / 3_600_000;
      if ((hours === 23 || hours === 25) && uniquePoints * cadenceMs === end - start + cadenceMs && offsetAt(start) !== offsetAt(end)) {
        dstDays.push({date, hours, points: uniquePoints});
      }
    }
  }
  const days = [...daily].sort(([a], [b]) => a.localeCompare(b));
  let incompleteTail: {from: string; ratioToBaseline: number} | undefined;
  if (days.length >= 31 && days.slice(-31).every(([day], i, slice) => i === 0 || Date.parse(day) - Date.parse(slice[i-1]![0]) === DAY)) {
    const history = days.slice(-31,-3);
    const ratios = days.slice(-3).map(([day, times]) => {
      const dow = new Date(day).getUTCDay();
      const expected = mean(history.filter(([past]) => new Date(past).getUTCDay() === dow).map(([, group]) => group.length));
      return times.length / expected;
    });
    if (ratios.every(ratio => ratio < .8)) incompleteTail = {from: days.at(-3)![0], ratioToBaseline: mean(ratios)};
  }
  return { report: {cadence, cadenceSource: cadenceInput ? "input" : "inferred", gaps, duplicateTimestamps: sorted.length - unique.length,
    ...(incompleteTail ? {incompleteTail} : {})}, dstDays, daily };
}

export function distributionTraps(dataset: string, columns: ReturnType<typeof columnProfile>[]): Trap[] {
  const traps: Trap[] = [];
  for (const { name, nums, frequencies, sensitive, flagged } of columns) {
    if (sensitive || flagged) continue;
    const histogram = new Map<number, number>();
    const positives = nums.filter(value => value > 0);
    for (const value of positives) {
      const bin = Math.floor(Math.log10(value));
      histogram.set(bin, (histogram.get(bin) ?? 0) + 1);
    }
    const populated = [...histogram].filter(([, count]) => count >= Math.max(2, positives.length * .05)).sort(([a],[b]) => a-b);
    const peaks = populated.find(([lower, count], i) => populated.slice(i+1).some(([upper, other]) =>
      upper - lower >= 3 && count + other >= positives.length * .8 && !populated.some(([middle]) => middle > lower && middle < upper)));
    if (peaks) {
      const upper = populated.find(([bin, count]) => bin - peaks[0] >= 3 && count + peaks[1] >= positives.length * .8)!;
      traps.push(makeTrap(dataset,"unit-mix",[name],`Populated orders of magnitude 10^${peaks[0]} and 10^${upper[0]}.`,"Verify units before aggregating."));
    }
    if (/currency|币种/iu.test(name) && frequencies.size > 1) {
      traps.push(makeTrap(dataset,"currency-mix",[name],`${frequencies.size} distinct currencies.`,"Convert or group by currency."));
    }
    if ([1900,9999,-1,"N/A","1900-01-01"].some(value => (frequencies.get(value) ?? 0) / Math.max(1, [...frequencies.values()].reduce((a,b) => a+b,0)) > .4)) {
      traps.push(makeTrap(dataset,"placeholder",[name],"A conventional placeholder dominates the observed distribution.","Confirm the missing-value convention."));
    }
  }
  return traps;
}
