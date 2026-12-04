export type Weighted = { value: number; count: number };
export type Direction = "two-sided" | "less" | "greater";
export type Computed = { estimate: number; ciLow: number; ciHigh: number; statistic: number; pRaw: number };
export type Pair = { x: number; y: number; count: number };

export function normalTail(z: number): number {
  if (z === 0) return 0.5;
  const x = Math.abs(z);
  const t = 1 / (1 + 0.2316419 * x);
  const tail = Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI) * t
    * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z < 0 ? 1 - tail : tail;
}

export function criticalNormal(alpha: number) {
  let low = 0;
  let high = 40;
  for (let iteration = 0; iteration < 65; iteration++) {
    const mid = (low + high) / 2;
    if (normalTail(mid) > alpha) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

function pValue(z: number, direction: Direction) {
  return direction === "greater" ? normalTail(z) : direction === "less" ? normalTail(-z) : 2 * normalTail(Math.abs(z));
}

export function chiSquareTail(statistic: number, degrees: number) {
  const x = statistic / 2;
  if (x === 0) return 1;
  const half = degrees % 2 !== 0;
  let shape = half ? 0.5 : 1;
  let sum = half ? 2 * normalTail(Math.sqrt(statistic)) : Math.exp(-x);
  let next = Math.exp(shape * Math.log(x) - x) / (half ? Math.sqrt(Math.PI) / 2 : 1);
  while (shape < degrees / 2) {
    sum += next;
    shape++;
    next *= x / shape;
  }
  return Math.min(1, sum);
}

export function moments(values: Weighted[]) {
  const n = values.reduce((sum, pair) => sum + pair.count, 0);
  const sum = values.reduce((sum, pair) => sum + pair.count * pair.value, 0);
  const average = sum / n;
  const squared = values.reduce((total, pair) => total + pair.count * (pair.value - average) ** 2, 0);
  const cubed = values.reduce((total, pair) => total + pair.count * (pair.value - average) ** 3, 0);
  return { n, sum, average, variance: squared / (n - 1), skew: squared > 0 ? (cubed / n) / ((squared / n) ** 1.5) : 0 };
}

function wilson(success: number, n: number, z: number) {
  const p = success / n;
  const z2 = z * z / n;
  const center = (p + z2 / 2) / (1 + z2);
  const width = z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n)) / (1 + z2);
  return [center - width, center + width] as const;
}

/** Independent proportions: pooled score test, Newcombe hybrid Wilson interval. */
export function compareProportions(a: ReturnType<typeof moments>, b: ReturnType<typeof moments>, alpha: number, direction: Direction) {
  const pooled = (a.sum + b.sum) / (a.n + b.n);
  const estimate = b.average - a.average;
  const z = criticalNormal(alpha / 2);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / a.n + 1 / b.n));
  const [loA, hiA] = wilson(a.sum, a.n, z);
  const [loB, hiB] = wilson(b.sum, b.n, z);
  const statistic = se > 0 ? estimate / se : 0;
  return { estimate, statistic, pRaw: pValue(statistic, direction), se,
    ciLow: estimate - Math.hypot(b.average - loB, hiA - a.average),
    ciHigh: estimate + Math.hypot(hiB - b.average, a.average - loA) };
}

function ratioMoments(rows: Pair[]) {
  const n = rows.reduce((sum, row) => sum + row.count, 0);
  const denominator = rows.reduce((sum, row) => sum + row.count * row.y, 0);
  const numerator = rows.reduce((sum, row) => sum + row.count * row.x, 0);
  if (n < 2 || !(denominator > 0)) return null;
  const ratio = numerator / denominator;
  const residual = rows.reduce((sum, row) => sum + row.count * (row.x - ratio * row.y) ** 2, 0);
  return { ratio, varianceOfRatio: residual / (n * (n - 1) * (denominator / n) ** 2) };
}

export function compareRatios(a: Pair[], b: Pair[], alpha: number, direction: Direction): Computed | null {
  const left = ratioMoments(a);
  const right = ratioMoments(b);
  if (!left || !right) return null;
  const estimate = right.ratio - left.ratio;
  const se = Math.sqrt(left.varianceOfRatio + right.varianceOfRatio);
  if (!(se > 0)) return null;
  const statistic = estimate / se;
  const width = criticalNormal(alpha / 2) * se;
  return { estimate, statistic, pRaw: pValue(statistic, direction), ciLow: estimate - width, ciHigh: estimate + width };
}

export function bootstrapDifference(left: Weighted[], right: Weighted[], alpha: number, direction: Direction, seed: number): Computed | null {
  const expand = (group: Weighted[]) => group.flatMap(row => Array<number>(row.count).fill(row.value));
  const a = expand(left);
  const b = expand(right);
  const average = (items: number[]) => items.reduce((sum, value) => sum + value, 0) / items.length;
  const estimate = average(b) - average(a);
  let state = seed >>> 0;
  const next = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const resample = (data: number[]) => {
    let sum = 0;
    for (let index = 0; index < data.length; index++) sum += data[Math.floor(next() * data.length)]!;
    return sum / data.length;
  };
  const trials = 10_000;
  const differences = Array.from({ length: trials }, () => resample(b) - resample(a)).sort((x, y) => x - y);
  const less = differences.filter(value => value - estimate <= estimate).length;
  const greater = differences.filter(value => value - estimate >= estimate).length;
  const pRaw = Math.min(1, direction === "greater" ? (greater + 1) / (trials + 1)
    : direction === "less" ? (less + 1) / (trials + 1) : 2 * (Math.min(less, greater) + 1) / (trials + 1));
  const stderr = Math.sqrt(moments(differences.map(value => ({ value, count: 1 }))).variance);
  if (!(stderr > 0)) return null;
  const low = differences[Math.floor((trials - 1) * alpha / 2)]!;
  const high = differences[Math.ceil((trials - 1) * (1 - alpha / 2))]!;
  return { estimate, statistic: estimate / stderr, pRaw, ciLow: Math.min(estimate, 2 * estimate - high), ciHigh: Math.max(estimate, 2 * estimate - low) };
}

export function lagOne(values: number[]) {
  if (values.length < 3) return null;
  const center = values.reduce((sum, value) => sum + value, 0) / values.length;
  const total = values.reduce((sum, value) => sum + (value - center) ** 2, 0);
  if (!total) return null;
  return values.slice(1).reduce((sum, value, index) => sum + (value - center) * (values[index]! - center), 0) / total;
}

export function statisticalMathSource(): string[] {
  return [normalTail, pValue, wilson, ratioMoments, moments, criticalNormal, chiSquareTail, compareProportions,
    compareRatios, bootstrapDifference, lagOne].map(method => method.toString());
}
