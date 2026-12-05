function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export const noiseBandScriptVersion = "1.0.0";

export function noiseBand(values, k) {
  if (values.length < 6 || !values.every(Number.isFinite)) return undefined;
  const center = median(values);
  const mad = median(values.map(value => Math.abs(value - center)));
  const radius = k * mad * 1.4826;
  return { low: center - radius, high: center + radius, periods: values.length, k };
}
