export type DataPoint = { value: number; unit: string; denominator?: string; approximate?: boolean };
export type Comparison = { before: number; after: number; unit: string; denominator?: string };
type PresentationOptions = { locale?: unknown; format?: unknown };

export const numberAllowed = (point: DataPoint) => Number.isFinite(point.value)
  && (!["%","率","ratio","percentage-points"].includes(point.unit) || !!point.denominator?.trim());

export function formatNumber(point: DataPoint, input: PresentationOptions) {
  const zh = input.locale === "zh-CN";
  const spoken = input.format === "spoken-script";
  let normalized = point.value;
  let unit = point.unit;
  if (point.unit === "ratio") {
    normalized *= 100;
    unit = "%";
  }
  if (unit === "percentage-points") unit = zh ? " 个百分点" : " pp";
  const estimatePrecision = point.unit === "estimate" && normalized !== 0
    ? Math.min(6, Math.max(2, Math.ceil(-Math.log10(Math.abs(normalized))) + 1)) : 2;
  const roundedTo = spoken || point.approximate ? 0 : estimatePrecision;
  const magnitude = zh && !["%"," 个百分点"].includes(unit) && Math.abs(normalized) >= 100_000_000 ? 100_000_000
    : zh && !["%"," 个百分点"].includes(unit) && Math.abs(normalized) >= 10_000 ? 10_000 : 1;
  const displayed = Number((normalized / magnitude).toFixed(roundedTo));
  const shown = displayed * magnitude;
  const error = Math.abs(shown - normalized);
  if (!Number.isFinite(displayed) || error > (0.5 * magnitude / 10 ** roundedTo) + Number.EPSILON * Math.max(1, Math.abs(normalized)) * 4) {
    return undefined;
  }
  const scaling = magnitude === 100_000_000 ? "亿" : magnitude === 10_000 ? "万" : "";
  const prefix = spoken ? zh ? "约 " : "about " : point.approximate ? zh ? "约 " : "about " : "";
  const symbol = ["%"," pp"," 个百分点","率"].includes(unit) ? unit : unit && unit !== "value" && unit !== "estimate" ? ` ${unit}` : "";
  const displayedValue = String(displayed);
  const displayedPrecision = /\.(\d+)/u.exec(displayedValue)?.[1]?.length ?? 0;
  return { display: `${prefix}${displayedValue}${scaling}${symbol}`, sourceValue: point.value, unit: point.unit,
    ...(point.denominator ? { denominator: point.denominator } : {}), roundedTo: displayedPrecision };
}

export function comparisonPoints(comparison: Comparison, input: PresentationOptions): DataPoint[] {
  const { before, after, unit, denominator } = comparison;
  const rows: DataPoint[] = [{ value: before, unit, denominator }, { value: after, unit, denominator }];
  if (unit === "ratio" && denominator && input.format !== "spoken-script") {
    rows.push({ value: Number((Math.abs(after - before) * 100).toPrecision(14)), unit: "percentage-points", denominator });
    if (before !== 0) rows.push({ value: Math.abs((after - before) / Math.abs(before) * 100), unit: "%", denominator, approximate: true });
  }
  return rows;
}
