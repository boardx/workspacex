import type { BandHistory, FactorKey, Factors, Input, Ranked } from "./s068-types";

type Model = "ICE" | "RICE";
const factorValue = (factors: Factors, key: FactorKey, fallback: number) => factors[key]?.value ?? fallback;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const snapRiceImpact = (value: number) => [0.25, 0.5, 1, 2, 3].reduce((best, option) =>
  Math.abs(value - option) < Math.abs(value - best) ? option : best);
export const sourcedReach = (row: Ranked) => row.factors.reach?.source.kind === "metric-query" || row.factors.reach?.source.kind === "contract";

function numericFactors(factors: Factors, model: Model, full: boolean) {
  const confidence = factorValue(factors, "confidence", model === "ICE" ? 3 : 50);
  const assumed = Object.values(factors).some(factor => factor.source.kind === "assumed");
  const percent = confidence > 10 || !!factors.confidence?.cappedBy || factors.confidence?.unit === "percent";
  const normalized = model === "ICE" ? clamp(percent ? confidence / 10 : confidence, 1, 10) : clamp(percent ? confidence : confidence * 10, 0, 100);
  const confidenceScore = full && assumed ? Math.min(normalized, model === "ICE" ? 3 : 50) : normalized;
  return { confidence: confidenceScore, impact: model === "RICE" ? snapRiceImpact(factorValue(factors, "impact", .25))
    : clamp(factorValue(factors, "impact", 1), 1, 10), ease: clamp(factorValue(factors, "ease", 1), 1, 10), reach: factorValue(factors, "reach", 0) };
}

export function scored(items: Ranked[], model: Model, full: boolean) {
  return items.map(row => {
    const factors = { ...row.factors };
    if (model === "ICE") delete factors.reach;
    const numeric = numericFactors(factors, model, full);
    const score = model === "RICE" ? numeric.reach * numeric.impact * (numeric.confidence / 100) / row.effort
      : (numeric.impact + numeric.confidence + numeric.ease) / 3;
    if (factors.confidence && !factors.confidence.cappedBy) factors.confidence = { ...factors.confidence,
      value: numeric.confidence, ...(model === "ICE" ? { unit: "score" } : { unit: "percent" }) };
    return { ...row, factors, score };
  }).sort((a, b) => b.score - a.score || (a.candidate.candidateId < b.candidate.candidateId ? -1 : 1));
}

export function makeBands(rows: Ranked[], full: boolean): BandHistory {
  const bands: BandHistory = Object.create(null);
  let band = 1;
  let previous: number | undefined;
  for (const row of rows) {
    if (previous !== undefined && (!full || previous > 0 && (previous - row.score) / previous >= .15)) band++;
    bands[row.candidate.candidateId] = band;
    previous = row.score;
  }
  return bands;
}

export function liftDependencies(rows: Ranked[], bands: BandHistory) {
  const lift = new Map<string, string>();
  const mapping = new Map(rows.map(row => [row.candidate.candidateId, row]));
  function visit(item: Ranked, targetBand: number) {
    for (const dep of item.candidate.dependsOn ?? []) {
      const prerequisite = mapping.get(dep);
      const existing = bands[dep];
      if (!prerequisite || existing === undefined || existing <= targetBand) continue;
      bands[dep] = targetBand;
      lift.set(dep, item.candidate.candidateId);
      visit(prerequisite, targetBand);
    }
  }
  for (const row of rows) visit(row, bands[row.candidate.candidateId]!);
  return lift;
}

export function topologicalOrder(rows: Ranked[], bands: BandHistory) {
  const byId = new Map(rows.map(row => [row.candidate.candidateId, row]));
  const ordered = [...rows].sort((a, b) => bands[a.candidate.candidateId]! - bands[b.candidate.candidateId]!);
  const result: Ranked[] = [];
  const placed = new Set<string>();
  function append(row: Ranked) {
    if (placed.has(row.candidate.candidateId)) return;
    for (const id of row.candidate.dependsOn ?? []) {
      const prior = byId.get(id);
      if (prior) append(prior);
    }
    placed.add(row.candidate.candidateId);
    result.push(row);
  }
  for (const row of ordered) append(row);
  return result;
}

function perturb(row: Ranked, model: Model, key: FactorKey, direction: "up" | "down") {
  const factor = row.factors[key];
  if (!factor || factor.source.kind === "metric-query") return undefined;
  const sign = direction === "up" ? 1 : -1;
  if (key === "effort") return { ...row, effort: row.effort * (1 + sign * .3) };
  if (key === "reach") return model === "ICE" ? undefined
    : { ...row, factors: { ...row.factors, reach: { ...factor, value: factor.value * (1 + sign * .3) } } };
  let value = factor.value + sign * (key === "confidence" && (factor.unit === "percent" || factor.value > 10) ? 10 : 1);
  if (key === "impact" && model === "RICE") {
    const ladder = [.25, .5, 1, 2, 3];
    value = ladder[clamp(ladder.indexOf(snapRiceImpact(factor.value)) + sign, 0, ladder.length - 1)]!;
  }
  if (key === "confidence" && model === "RICE") {
    const ladder = [50, 80, 100];
    const band = factor.value <= 50 ? 0 : factor.value <= 80 ? 1 : 2;
    value = ladder[clamp(band + sign, 0, ladder.length - 1)]!;
  }
  if (key === "confidence" && factor.cappedBy) value = Math.min(value, factor.value);
  return { ...row, factors: { ...row.factors, [key]: { ...factor, value } } };
}

export function sensitivity(rows: Ranked[], raw: Ranked[], model: Model, input: Input, full: boolean) {
  const drivers = new Map<string, { factor: FactorKey; direction: "up" | "down"; newBand: number }>();
  if (!full) return drivers;
  const topK = input.topK ?? 5;
  const top = new Set(rows.slice(0, topK).map(row => row.candidate.candidateId));
  const winner = rows[0]?.candidate.candidateId;
  const rawById = new Map(raw.map(row => [row.candidate.candidateId, row]));
  for (const original of rows.slice(0, topK)) {
    const id = original.candidate.candidateId;
    const seed = rawById.get(id);
    if (!seed) continue;
    for (const key of ["impact", "confidence", "effort", "ease", "reach"] as const) {
      for (const direction of ["down", "up"] as const) {
        const perturbed = perturb(seed, model, key, direction);
        if (!perturbed) continue;
        const changed = scored(raw.map(row => row.candidate.candidateId === id ? perturbed : row), model, true);
        const adjusted = makeBands(changed, true);
        liftDependencies(changed, adjusted);
        const adjustedOrder = topologicalOrder(changed, adjusted);
        const flipped = adjustedOrder.slice(0, topK).some(row => !top.has(row.candidate.candidateId));
        const winnerChanged = input.mode === "solution-select" && winner !== adjustedOrder[0]?.candidate.candidateId;
        if (!flipped && !winnerChanged) continue;
        drivers.set(id, { factor: key, direction, newBand: adjusted[id]! });
        break;
      }
      if (drivers.has(id)) break;
    }
  }
  return drivers;
}
