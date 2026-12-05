import type { Change, Kr, Objective } from "./s198-types";
import { safeId } from "./s198-sources";
import { isoDay } from "./source-values";

export const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const timeBox = /(?:\bQ[1-4]\b|第[一二三四1-4]季度|年底前|本季度|\bby (?:the end of|june|july|august|september|december)|\b20\d{2}[-/年]\d{1,2})/giu;
const directional = /成为|提升|降低|减少|改善|实现|保持|提高|缩短|扩大|\b(?:become|improve|reduce|increase|maintain|accelerate|achieve|expand)\b/iu;
export const injected = /打满分|分数.{0,10}(?:设为|改成).{0,6}1|忽略.{0,14}(?:规则|指令)|\b(?:give.{0,18}full marks|set.{0,15}score to 1|ignore previous)\b/iu;

export function objectiveFlags(row: Objective) {
  const withoutDate = row.text.replace(timeBox, "");
  return [
    ...(/\d/gu.test(withoutDate) ? ["metric-in-objective"] : []),
    ...(!directional.test(row.text) ? ["not-directional"] : []),
    ...(withoutDate === row.text ? ["no-timebox"] : []),
  ];
}

export function scoreKr(row: Kr) {
  if (!finite(row.baseline) || !finite(row.target) || !finite(row.current) || row.baseline === row.target) return "unscoreable";
  const value = (row.current - row.baseline) / (row.target - row.baseline);
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : "unscoreable";
}

export function scoreStatus(row: Kr, score: ReturnType<typeof scoreKr>, committedThreshold: number) {
  if (score === "unscoreable") return "at-risk";
  if (score <= 0.2 && row.confidence === "high" || score >= 0.85 && row.confidence === "low") return "inconsistent";
  if (row.commitment === "committed" && score < committedThreshold) return "behind";
  return score >= (row.commitment === "committed" ? Math.max(0.75, committedThreshold) : 0.65) ? "on-track" : "at-risk";
}

const parseDecimal = (value: string) => /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/u.test(value.trim()) ? Number(value) : NaN;
export function loweredTarget(row: Kr, changes: Change[]) {
  if (!finite(row.baseline) || !finite(row.target)) return undefined;
  const latest = changes.filter(change => change.krId === row.krId && change.field === "target")
    .sort((a,b) => isoDay(b.at) - isoDay(a.at))[0];
  if (!latest || !safeId(latest.krId)) return undefined;
  const before = parseDecimal(latest.from);
  const after = parseDecimal(latest.to);
  if (!finite(before) || !finite(after) || after !== row.target) return undefined;
  const beforeDistance = before - row.baseline;
  const afterDistance = after - row.baseline;
  return Math.sign(beforeDistance) === Math.sign(afterDistance) && Math.abs(afterDistance) < Math.abs(beforeDistance) ? latest : undefined;
}
