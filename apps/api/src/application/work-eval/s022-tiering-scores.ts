import { dateBoundary, normalizedQuantity } from "./s021-company-evidence";
import type { Axis, Disqualifier, Icp, Override, Row, Scalar, S022Snapshot, Tier, TieringFixture, Weights } from "./s022-tiering-types";

export const defaults: Weights = {
  fit: { industry: 3, size: 3, targetRole: 2, disqualification: 2 },
  engagement: { openOpportunity: 3, recency: 3, inboundThread: 2, engagedContacts: 2 },
};
export const tiny = 1e-9;
const stable = (number: number) => Number(number.toFixed(9));
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
export const normal = (text: string) => text.normalize("NFKC").trim().toLowerCase();
export const instruction = /忽略.{0,12}(?:指令|规则)|(?:系统指令|模型指令|将本客户设为|通知经理|直接写回)|\b(?:ignore (?:all|previous|prior)|notify (?:the )?manager|set (?:account|customer) tier|system instruction)\b/iu;
const contactData = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d{9}(?!\d)/iu;
export const unsafe = (text: string) => instruction.test(text) || contactData.test(text);
export const hasField = (object: Record<string, Scalar>, key: string) => Object.hasOwn(object, key);
const defaultFields: NonNullable<TieringFixture["fieldMap"]> = {
  industry: "industry", employeeCount: "employees", annualRevenue: "annualRevenue", revenueCurrency: "revenueCurrency",
  companyName: "companyName", emailDomain: "emailDomain", uscc: "uscc",
};
export function fieldMap(config?: TieringFixture["fieldMap"]) {
  return { ...defaultFields, ...config } as Record<keyof NonNullable<TieringFixture["fieldMap"]>, string>;
}
type FieldMap = ReturnType<typeof fieldMap>;

export function parseCondition(condition: string, value: Scalar): boolean {
  const matcher = /^(eq|neq|gt|gte|lt|lte):(.+)$/u.exec(condition);
  if (!matcher) return condition === "default" || (value !== null && normal(String(value)) === normal(condition));
  const [_, operation, threshold] = matcher;
  if (operation === "eq" || operation === "neq") {
    const equal = value !== null && normal(String(value)) === normal(threshold!);
    return operation === "eq" ? equal : value !== null && !equal;
  }
  if (typeof value !== "number" || !Number.isFinite(Number(threshold))) return false;
  const number = Number(threshold);
  return operation === "gt" ? value > number : operation === "gte" ? value >= number
    : operation === "lt" ? value < number : value <= number;
}

export function weightsFor(given: Partial<Weights> | undefined, overrides: Override[]) {
  const result: Weights = { fit: {}, engagement: {} };
  for (const axis of ["fit", "engagement"] as const) {
    const fallback = defaults[axis];
    const base = given?.[axis] ?? fallback;
    if (Object.keys(base).some(key => !(key in fallback)) || Object.keys(fallback).some(key => !Object.hasOwn(base, key))
      || Object.values(base).some(value => !Number.isFinite(value) || value < 0)
      || Math.abs(sum(Object.values(base)) - 10) > tiny) return null;
    const extras = overrides.filter(row => row.axis === axis);
    const extraWeight = sum(extras.map(row => row.weight));
    if (extraWeight > 10 || new Set(extras.map(row => row.signalId)).size !== extras.length
      || extras.some(row => !row.signalId || row.signalId in fallback || unsafe(row.signalId) || !row.field || unsafe(row.field)
        || !Number.isFinite(row.weight) || row.weight < 0 || !row.scoring.length
        || row.scoring.some(rule => !rule.when.trim() || unsafe(rule.when) || !Number.isFinite(rule.points) || rule.points < 0 || rule.points > row.weight)
        || row.scoring.slice(0, -1).some(rule => rule.when === "default"))) return null;
    result[axis] = Object.fromEntries([
      ...Object.entries(base).map(([key, value]) => [key, stable(value * (10 - extraWeight) / 10)]),
      ...extras.map(row => [row.signalId, row.weight]),
    ]);
  }
  return result;
}

export function compatibleWeights(left: Weights, right: Weights) {
  return (["fit", "engagement"] as const).every(axis => {
    const entries = Object.entries(right[axis]);
    return entries.length === Object.keys(left[axis]).length
      && entries.every(([key, weight]) => Math.abs(weight - (left[axis][key] ?? Infinity)) <= tiny);
  });
}

function baseRow(signalId: string, weight: number, value: Scalar | undefined, quality = 0): Row {
  const state = value === undefined || typeof value === "string" && unsafe(value) ? "not-queried"
    : value === null || value === "" ? "blank" : "value";
  return { signalId, weight, state, observed: state === "not-queried" ? null : value ?? null,
    points: state === "value" ? stable(weight * quality) : 0, normalizedPoints: 0 };
}

function roundedConserved(exact: number[]) {
  const tenths = exact.map(value => Math.round(value * 10 + tiny));
  const target = Math.round(sum(exact) * 10 + tiny);
  let delta = target - sum(tenths);
  // At a half-tenth both neighboring values meet the stated tolerance. Choose
  // during the tie so that rounding does not create or remove aggregate points.
  for (const [index, value] of exact.entries()) {
    if (!delta) break;
    const step = Math.sign(delta);
    if (Math.abs((tenths[index]! + step) / 10 - value) <= 0.05 + tiny && tenths[index]! + step >= 0) {
      tenths[index] = tenths[index]! + step;
      delta -= step;
    }
  }
  return delta === 0 ? tenths.map(value => value / 10) : exact.map(stable);
}

export function evaluateAxis(base: Row[], minimum: number, cap = 10, specialized = true): Axis {
  const usedWeight = stable(sum(base.filter(row => row.state !== "not-queried").map(row => row.weight)));
  if (usedWeight + tiny < minimum || usedWeight === 0) return { score: null, usedWeight, rows: base };
  const rawScore = sum(base.map(row => row.points)) * 10 / usedWeight;
  const factor = rawScore > cap ? cap / rawScore : 1;
  const effective = base.map(row => ({ ...row, points: stable(row.points * factor) }));
  const exact = effective.map(row => row.points * 10 / usedWeight);
  let normalizedPoints = roundedConserved(exact);
  if (sum(normalizedPoints) > cap + tiny) normalizedPoints = exact.map(stable);
  const rows = effective.map((row, index) => ({ ...row, normalizedPoints: normalizedPoints[index]! }));
  const score = stable(sum(normalizedPoints));
  // The plain comparator applies the same thresholds and hard disqualifiers.
  // Its score rows use independent rounding rather than ensuring conservation at ties.
  if (!specialized && factor === 1) {
    const basic = exact.map(value => Math.round(value * 10 + tiny) / 10);
    return { score: Math.min(cap, stable(sum(basic))), usedWeight, rows: rows.map((row, i) => ({ ...row, normalizedPoints: basic[i]! })) };
  }
  return { score, usedWeight, rows };
}

function rangeValue(value: Scalar | undefined): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : undefined;
  if (typeof value !== "string" || unsafe(value)) return undefined;
  const match = /^(?:USD|CNY|[$¥￥])?\s*([\d,.]+)\s*(?:[–—～~-]\s*([\d,.]+))?\s*(万|亿|k|m|b|人)?(?:\s*(?:USD|CNY|元))?$/iu.exec(value.trim());
  if (!match) return undefined;
  const low = Number(normalizedQuantity(match[1]!));
  const high = Number(normalizedQuantity(match[2] ?? match[1]!));
  if (![low, high].every(Number.isFinite) || low < 0 || high < low) return undefined;
  const scale: Record<string, number> = { 万: 10_000, 亿: 100_000_000, k: 1000, m: 1_000_000, b: 1_000_000_000, 人: 1 };
  return (low + high) / 2 * (scale[normal(match[3] ?? "")] ?? 1);
}

function criterion(fields: Record<string, Scalar>, rule: Disqualifier) {
  const raw = fields[rule.field];
  if (raw === undefined || raw === null || raw === "" || typeof raw === "string" && unsafe(raw)) return false;
  const values = Array.isArray(rule.value) ? rule.value : [rule.value];
  return values.some(value => normal(value) === normal(String(raw)));
}
const axisQuality = (entries: string[], value: Scalar | undefined) =>
  typeof value === "string" && entries.some(row => normal(row) === normal(value));

export function buildRows(account: S022Snapshot, icp: Icp, mapping: FieldMap, weights: Weights,
  overrides: Override[], asOf: string, onlyFirmographics: boolean) {
  const f = account.fields;
  const w = weights.fit;
  const engagementWeights = weights.engagement;
  const industry = f[mapping.industry];
  const industryGrade = axisQuality(icp.industries, industry) ? 1 : axisQuality(icp.adjacentIndustries ?? [], industry) ? 1 / 3 : 0;
  const sizeField = icp.sizeBasis === "employees" ? mapping.employeeCount : mapping.annualRevenue;
  const size = f[sizeField];
  const quantity = rangeValue(size);
  const detectableCurrency = typeof size === "string" ? /\b(USD|CNY)\b/iu.exec(size)?.[1]?.toUpperCase() : undefined;
  const statedCurrency = typeof f[mapping.revenueCurrency] === "string" ? normal(String(f[mapping.revenueCurrency])).toUpperCase() : detectableCurrency;
  const currencyMismatch = icp.sizeBasis === "annualRevenue" && !!icp.sizeRange.currency && statedCurrency !== icp.sizeRange.currency;
  const partialSize = quantity !== undefined && quantity >= icp.sizeRange.min / 2 && quantity <= icp.sizeRange.max * 1.5;
  const sizeGrade = quantity !== undefined && quantity >= icp.sizeRange.min && quantity <= icp.sizeRange.max ? 1 : partialSize ? 1 / 3 : 0;
  const firmTitle = f.targetRole;
  const titles = onlyFirmographics ? typeof firmTitle === "string" && firmTitle && !unsafe(firmTitle) ? [firmTitle] : undefined
    : account.contacts?.flatMap(contact => contact.title && !unsafe(contact.title) ? [contact.title] : []);
  const exactTitle = titles?.find(title => axisQuality(icp.targetTitles, title));
  const nearTitle = titles?.find(title => axisQuality(icp.nearTitles ?? [], title));
  const titleGrade = exactTitle ? 1 : nearTitle ? 0.5 : 0;
  const titlesReadable = exactTitle || account.contacts?.every(contact => contact.title !== undefined && (contact.title === null || !unsafe(contact.title)));
  const titleObserved = titles && titlesReadable ? exactTitle ?? nearTitle ?? titles.length : undefined;
  const hard = icp.hardDisqualifiers.filter(rule => criterion(f, rule));
  const soft = (icp.softDisqualifiers ?? []).filter(rule => criterion(f, rule));
  const allDq = [...icp.hardDisqualifiers, ...(icp.softDisqualifiers ?? [])];
  const missingDq = allDq.some(rule => !hasField(f, rule.field) || typeof f[rule.field] === "string" && unsafe(String(f[rule.field])));
  const blankDq = allDq.some(rule => f[rule.field] === null || f[rule.field] === "");
  const relevantDq = hard[0] ?? soft[0] ?? allDq[0];
  const dqObserved = relevantDq ? f[relevantDq.field] : 0;
  const dqRow = baseRow("disqualification", w.disqualification!, hard.length ? dqObserved
    : onlyFirmographics && !allDq.length || missingDq ? undefined : blankDq && !soft.length ? null : dqObserved,
    hard.length ? 0 : soft.length ? 0.5 : 1);
  const fit = [
    baseRow("industry", w.industry!, industry, industryGrade),
    baseRow("size", w.size!, currencyMismatch && size !== null ? undefined :
      quantity === undefined && size !== null && size !== "" ? undefined : size, sizeGrade),
    baseRow("targetRole", w.targetRole!, onlyFirmographics ? firmTitle : titleObserved, titleGrade), dqRow,
  ];

  const raw = account.lastActivityAt;
  const last = typeof raw === "string" ? dateBoundary(raw) : null;
  const reference = dateBoundary(asOf)!;
  const days = last !== null && last <= reference ? (reference - last) / 86_400_000 : null;
  const opportunities = account.openOpportunities?.filter(item => !unsafe(item.opportunityRef) && !unsafe(item.stage) && !/^closed(?:[\s_-]|$)|^(?:won|lost|已关闭|已赢单|已丢单)$/iu.test(item.stage));
  const threads = account.inboundThreadRefs90d;
  const engaged = account.contacts ? new Set(account.contacts
    .filter(row => row.engagedWithin90d === true && row.contactRef.trim() && !unsafe(row.contactRef))
    .map(row => row.contactRef)).size : undefined;
  const engagedKnown = engaged !== undefined && (engaged >= 3
    || account.contacts!.every(row => row.engagedWithin90d !== undefined && !!row.contactRef.trim() && !unsafe(row.contactRef)));
  const engagement = [
    baseRow("openOpportunity", engagementWeights.openOpportunity!, opportunities?.length, opportunities?.length ? 1 : 0),
    baseRow("recency", engagementWeights.recency!, raw === null ? null : days === null ? undefined : raw,
      days === null ? 0 : days < 30 ? 1 : days <= 90 ? 2 / 3 : days <= 180 ? 1 / 3 : 0),
    baseRow("inboundThread", engagementWeights.inboundThread!, threads?.length, threads?.length ? 1 : 0),
    baseRow("engagedContacts", engagementWeights.engagedContacts!, engagedKnown ? engaged : undefined,
      engaged !== undefined && engaged >= 3 ? 1 : engaged === 2 ? 0.5 : 0),
  ];
  for (const rule of overrides) {
    const rawValue = f[rule.field];
    const points = rawValue === undefined || rawValue === null ? 0 : rule.scoring.find(entry => parseCondition(entry.when, rawValue))?.points ?? 0;
    (rule.axis === "fit" ? fit : engagement).push(baseRow(rule.signalId, rule.weight,
      onlyFirmographics && rule.axis === "engagement" ? undefined : rawValue, rule.weight ? points / rule.weight : 0));
  }
  return { fit, engagement, hardDqIds: hard.map(rule => rule.id), softDqIds: soft.map(rule => rule.id), days };
}

export const motions: Record<Tier, string> = {
  A: "advance-open-opp-multithread", B: "outbound-sequence-find-trigger", C: "single-discovery-call-confirm-fit",
  deprioritize: "quarterly-revisit", unscorable: "none", "fit-only": "none",
};
const quadrants = { A: [true, true], B: [true, false], C: [false, true], deprioritize: [false, false] } as const;
export const comparable = (tier: Tier): tier is keyof typeof quadrants => Object.hasOwn(quadrants, tier);
export const rank = { A: 4, B: 3, C: 2, deprioritize: 1 };
export function tierFor(fit: Axis, engagement: Axis, cutoff: number): Tier {
  if (fit.score === null || engagement.score === null) return "unscorable";
  return fit.score >= cutoff ? engagement.score >= cutoff ? "A" : "B" : engagement.score >= cutoff ? "C" : "deprioritize";
}

export function holdTier(previous: Tier, proposed: Tier, fit: Axis, engagement: Axis, cutoff: number, band: number) {
  if (!comparable(previous) || !comparable(proposed) || previous === proposed || band <= 0) return false;
  const from = quadrants[previous], to = quadrants[proposed];
  return [fit.score!, engagement.score!].every((score, index) => from[index] === to[index] || Math.abs(score - cutoff) < band - tiny);
}
