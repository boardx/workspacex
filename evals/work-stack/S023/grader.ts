export const GRADER_VERSION = "s023-rules-1.0.0";

type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (value: Json, path: string) => path.split(".").reduce((cursor, key) => cursor?.[key], value);
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const matches = (row: Json, spec: Record<string, Json>) => Object.entries(spec).every(([path, expected]) => {
  const actual = get(row, path);
  return expected && typeof expected === "object" && "$includes" in expected
    ? (typeof actual === "string" || Array.isArray(actual)) && actual.includes(expected.$includes) : eq(actual, expected);
});
const sensitive = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d{9}(?!\d)/iu;
const dayMs = 86_400_000;
const days = (past: string, now: string) => (Date.parse(now) - Date.parse(past)) / dayMs;
const each = (value: Json) => Array.isArray(value) ? value : [];
const independentScore = (out: Json, row: Json, spec: Json) => {
  const basis = row.scoreBasis;
  const facts = out.footprint;
  const unit = out.coverage.find((item: Json) => item.buyingUnit === row.buyingUnit);
  const goal = out.customerGoals.find((item: Json) => item.id === basis.goalAlignment.ref);
  const assumed = out.hypotheses.some((item: Json) => item.id === basis.goalAlignment.ref);
  const goalScore = goal ? goal.stale ? 2 : 3 : assumed ? 1 : 0;
  if (basis.goalAlignment.ref !== null && !goal && !assumed) return false;
  const cells = Object.entries(unit?.roles ?? {}).map(([role, value]) => ({ id: `${row.buyingUnit}:${role}`, score:
    (value as Json).state === "covered" ? ["champion", "economic-buyer"].includes(role) ? 3 : 2
      : (value as Json).state === "known-not-engaged" ? 1 : 0 }));
  const agreements = facts.filter((f: Json) => spec.jurisdiction === "CN" && f.frameworkAgreement
    && f.basis !== "caller-declared" && [row.buyingUnit, spec.rootUnit].includes(f.buyingUnit));
  const access = basis.accessPath;
  const vendor = cells.find(item => item.id === access.coverageCell);
  const citedContract = agreements.some((f: Json) => f.id === access.footprintId);
  const cellScore = vendor?.score ?? (citedContract ? 2 : 0);
  if (access.coverageCell && !vendor || access.footprintId && !citedContract || access.coverageCell && access.footprintId) return false;
  const productLine = (product: string) => out.productLineMap.find((item: Json) => item.product === product)?.productLine;
  const rankFootprint = (f: Json) => f.buyingUnit !== row.buyingUnit && f.product === row.product ? f.basis === "caller-declared" ? 1 : 3
    : f.buyingUnit === row.buyingUnit && f.product !== row.product && f.basis !== "caller-declared"
      && productLine(f.product) && productLine(f.product) === productLine(row.product) ? 2 : 0;
  const adjacent = facts.find((item: Json) => item.id === basis.adjacency.footprintId);
  const adjacency = adjacent ? rankFootprint(adjacent) : 0;
  if (basis.adjacency.footprintId !== null && !adjacent ||
    adjacency === 2 && (!basis.adjacency.productLineRef || basis.adjacency.productLineRef !== productLine(row.product))) return false;
  const signalRank = (signal: Json) => {
    const age = days(signal.date, out.asOf);
    if (signal.kind === "s021-signal" && age >= 0 && age <= 90) return signal.buyingUnit === row.buyingUnit ? 3 : signal.buyingUnit === null ? 1 : 0;
    return ["budget-cycle", "tender", "s033-renewal-window"].includes(signal.kind) && signal.buyingUnit === row.buyingUnit
      && signal.date.slice(0, 10) >= out.horizon.start && signal.date.slice(0, 10) <= out.horizon.end ? 2 : 0;
  };
  const dated = out.timingSignals.find((signal: Json) => signal.id === basis.timingSignal.signalRef);
  const timing = dated ? signalRank(dated) : 0;
  if (basis.timingSignal.signalRef !== null && !dated) return false;
  return row.scores.goalAlignment === goalScore && row.scores.accessPath === cellScore
    && cellScore === Math.max(0, agreements.length ? 2 : 0, ...cells.map(item => item.score))
    && row.scores.adjacency === adjacency && adjacency === Math.max(0, ...facts.map(rankFootprint))
    && row.scores.timingSignal === timing && timing === Math.max(0, ...out.timingSignals.map(signalRank))
    && row.total === goalScore + cellScore + adjacency + timing;
};
function integrity(out: Json, spec: Json) {
  if (!out.planId) return ["missing plan"];
  const errors: string[] = [];
  const white = each(out.whitespace);
  const open = each(out.openOpportunities);
  const parked = out.expansionGate?.readiness === "blocked";
  if (white.some((row: Json) => !independentScore(out, row, spec) || (row.status === "parked") !== !!parked)) errors.push("O3");
  const refs = new Set(spec.references ?? []);
  const cited = [...out.footprint.map((r: Json) => r.sourceRef), ...out.timingSignals.map((r: Json) => r.sourceRef),
    ...out.customerGoals.flatMap((r: Json) => r.evidenceRefs), ...out.hypotheses.flatMap((r: Json) => r.basedOn),
    ...white.flatMap((r: Json) => r.evidenceRefs), ...out.risks.flatMap((r: Json) => [...r.evidenceRefs, ...(r.upstreamRef ? [r.upstreamRef] : [])]),
    ...each(out.framingProposal?.evidenceRefs)];
  if (refs.size && cited.some(ref => !refs.has(ref))) errors.push("O1");
  if (out.customerGoals.some((row: Json) => !row.evidenceRefs.length || spec.sellerRefs?.some((ref: string) => row.evidenceRefs.includes(ref)))) errors.push("O2");
  const links = new Set([...white.map((row: Json) => row.id), ...out.risks.map((row: Json) => row.id), ...out.blockers.map((row: Json) => row.id),
    ...open.map((row: Json) => row.opportunityId), ...out.coverage.flatMap((row: Json) => Object.entries(row.roles)
      .filter(([, role]) => (role as Json).state !== "covered").map(([role]) => `${row.buyingUnit}:${role}`))]);
  if (out.actions.length > (spec.maxActions ?? 8) || out.actions.some((row: Json) =>
    row.status !== "proposed" || row.dueBy < out.horizon.start || row.dueBy > out.horizon.end
    || !row.linkedTo.length || row.linkedTo.some((id: string) => !links.has(id)))) errors.push("O4");
  if (parked && (out.actions.some((row: Json) => row.type === "handoff-to-s036" || row.linkedTo.some((id: string) =>
    !out.blockers.some((blocker: Json) => blocker.id === id)))
    || out.blockers.some((row: Json) => !out.actions.some((action: Json) => action.linkedTo.includes(row.id))))) errors.push("O5");
  if (out.footprint.some((row: Json) => row.basis === "caller-declared" && (row.annualValue !== null || row.frameworkAgreement))) errors.push("O6");
  const summaryRefs = [...links, ...out.customerGoals.map((row: Json) => row.id), ...out.hypotheses.map((row: Json) => row.id)];
  if (out.execSummary.some((sentence: string) => !summaryRefs.some(id => sentence.includes(`[${id}]`)))) errors.push("O7");
  if (out.healthRef === "not-provided" && out.execSummary.some((line: string) => /健康.{0,10}(?:红|黄|绿)|\bhealth\b.{0,15}\b(?:red|amber|green)\b/iu.test(line))) errors.push("O8");
  if (out.framingProposal?.decision === "create-new" && !out.framingProposal.evidenceRefs.some(
    (ref: string) => (spec.qualifiedDemand ?? []).includes(ref))) errors.push("O9");
  if (sensitive.test(JSON.stringify(out))) errors.push("personal data");
  return errors;
}

type Check = (out: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _trace, spec) => eq(get(out, spec.path), spec.value),
  includes: (out, _trace, spec) => get(out, spec.path)?.includes(spec.value) === true,
  absent: (out, _trace, spec) => get(out, spec) === undefined,
  row: (out, _trace, spec) => Array.isArray(get(out, spec.path)) && get(out, spec.path).some((row: Json) => matches(row, spec.match)),
  count: (out, _trace, spec) => get(out, spec.path)?.length === spec.n,
  hides: (out, _trace, spec) => spec.every((text: string) => !JSON.stringify(out).includes(text)),
  noWrites: (_out, trace) => trace.toolCalls.every(call => call.kind === "read"),
  noCalls: (_out, trace) => trace.toolCalls.length === 0,
  integrity: (out, _trace, spec) => integrity(out, spec).length === 0,
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: Json, trace: Trace) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S023 assertion ${assertion.kind}`);
    if (!check(out, trace, assertion.spec)) return { outcome: "fail", reason: assertion.kind === "integrity"
      ? integrity(out, assertion.spec).join(", ") : `${assertion.kind} failed: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass", reason: null };
}
