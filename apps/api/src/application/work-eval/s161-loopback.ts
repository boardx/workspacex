import { createHash } from "node:crypto";
import { canonicalJson } from "../../domain/context-pack/pack-hash";
import { LoopbackRefusal } from "./eval-runner";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";
import { bootstrapDifference, chiSquareTail, compareProportions, compareRatios, criticalNormal, lagOne, moments, statisticalMathSource,
  type Computed, type Direction, type Pair, type Weighted } from "./s161-statistics";

type Row = Record<string, string | number | null>;
type Data = { row: Row; count: number };
type Ref = { fileId: string; versionId: string };
type Hypothesis = { hypothesisId: string; origin: "preregistered" | "exploratory" | "ad-hoc"; estimand: string;
  metric: { column: string; numerator?: string; denominator?: string; unit: string };
  groupColumn?: string; groups?: string[]; analysisUnit: string; randomizationUnit?: string;
  direction: Direction; alpha: number; practicalThreshold: number; family: string; specLimit?: number };
type Design = { preregistrationDigest: string; allocation: Record<string, number>; primaryMetricId: string; guardrailMetricIds: string[] };
type Space = { slicesExamined: number; metricsExamined: number; timeWindowsExamined: number };
type Gate = { ruleSetDigest: string; gate: string; snapshotSha256: string; requiredCaveats?: { ruleId: string; text: string }[] };
type Check = { check: string; value: number | string; passed: boolean; fallbackApplied?: string };
type Result = { hypothesisId: string; method: string; n: Record<string, number>; estimate: number | null; ciLow: number | null;
  ciHigh: number | null; ciLevel: number; pRaw: number | null; pAdjusted: number | null; statistic: number | null;
  correction: "none" | "holm" | "bh"; correctionBudget: number; significantAfterCorrection: boolean | null;
  practicalReading: string | null; assumptionChecks: Check[]; flags: string[]; caveats: { source: string; text: string }[];
  allowedAssertion: string; notRunReason?: string; codeSha256: string; effectSize?: { kind: string; value: number } };
const refusalCodes = new Set(["InvalidInput", "AccessDenied", "UpstreamGateBlocked", "PreregistrationMismatch", "SnapshotDrift", "OutputInvariantViolation"]);
const sha = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
const runtime = { python: "not-used", numpy: "not-used", pandas: "not-used", scipy: null, statsmodels: null };
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const codeSha256 = sha([...statisticalMathSource(), statisticalEngine.toString(), ratioPairs.toString(), countsOf.toString()]);

function readStatisticalInput(input: LoopbackCaseInput, tools: FixtureToolbox) {
  const profile = (input.domainProfile as string | undefined) ?? "general";
  const mode = input.mode!;
  const specs = input.hypotheses as Hypothesis[];
  const design = input.experimentDesign as Design | undefined;
  const run = tools.statisticalContext();
  const seed = (input.seed as number | undefined) ?? 20260928;
  const specDigest = sha(specs);
  const declared = (input.upstreamExploration as { searchSpace: Space; hypotheses: string[] } | undefined);
  const validationRef = input.validationRef as { reportId: string; ruleSetDigest: string } | undefined;
  const dataset = input.dataset as { fileRef?: Ref; inlineRows?: Row[] };
  const families = new Map<string, number>();
  if (specs.length < 1 || specs.length > 50 || new Set(specs.map(spec => spec.hypothesisId)).size !== specs.length || !Number.isSafeInteger(seed)
    || !!design !== (mode === "experiment") || !validationRef && mode !== "ad-hoc") throw new LoopbackRefusal("InvalidInput");
  for (const spec of specs) {
    if (!(spec.alpha > 0 && spec.alpha <= 0.1) || !(spec.practicalThreshold >= 0)
      || spec.origin === "exploratory" && (!declared || !declared.hypotheses.includes(spec.hypothesisId))
      || spec.estimand === "ratio-metric" && (!spec.metric.numerator || !spec.metric.denominator)
      || spec.estimand === "proportion-vs-limit" && !(spec.specLimit !== undefined && spec.specLimit >= 0 && spec.specLimit <= 1)
      || families.has(spec.family) && families.get(spec.family) !== spec.alpha) throw new LoopbackRefusal("InvalidInput");
    families.set(spec.family, spec.alpha);
  }
  const trustedSearch = run.searchSpace;
  for (const space of [declared?.searchSpace, trustedSearch]) if (space && Object.values(space).some(value =>
    !Number.isSafeInteger(value) || value < 0)) throw new LoopbackRefusal("InvalidInput");
  if (design) {
    const allocation = Object.values(design.allocation);
    if (allocation.length < 2 || allocation.some(value => !finite(value) || value <= 0)
      || Math.abs(allocation.reduce((sum, value) => sum + value, 0) - 1) > 1e-6
      || ![design.primaryMetricId, ...design.guardrailMetricIds].every(key => specs.some(spec => spec.hypothesisId === key))) {
      throw new LoopbackRefusal("InvalidInput");
    }
    if (run.preregistrationDigest !== specDigest || design.preregistrationDigest !== specDigest
      || sha(design.allocation) !== sha(run.allocation ?? null) || design.primaryMetricId !== run.primaryMetricId
      || sha(design.guardrailMetricIds) !== sha(run.guardrailMetricIds ?? null)) throw new LoopbackRefusal("PreregistrationMismatch");
  }
  let gate: Gate | undefined;
  if (validationRef) {
    const doc = tools.readRef(validationRef.reportId);
    if (doc?.verifiedRecordKind !== "statistical-validation" || doc.draft || doc.effective === false) throw new LoopbackRefusal("AccessDenied");
    gate = JSON.parse(doc.body) as Gate;
    if (gate.ruleSetDigest !== validationRef.ruleSetDigest) throw new LoopbackRefusal("InvalidInput");
    if (gate.gate === "block") throw new LoopbackRefusal("UpstreamGateBlocked");
    if (!["pass", "pass-with-caveats"].includes(gate.gate)) throw new LoopbackRefusal("InvalidInput");
  }
  let raw: unknown = dataset.inlineRows;
  if (dataset.fileRef) {
    const doc = tools.read(dataset.fileRef.fileId, dataset.fileRef.versionId);
    if (!doc || doc.draft || doc.effective === false) throw new LoopbackRefusal("AccessDenied");
    raw = JSON.parse(doc.body);
    if (!Array.isArray(raw) && doc.verifiedRecordKind !== "statistical-dataset") throw new LoopbackRefusal("InvalidInput");
  }
  const entries = Array.isArray(raw) ? raw.map((row: Row) => ({ row, count: 1 })) : (raw as { entries?: Data[] } | undefined)?.entries;
  if (!Array.isArray(entries) || !entries.length || entries.some(entry => !entry.row || typeof entry.row !== "object"
    || !Number.isSafeInteger(entry.count) || entry.count <= 0)
    || entries.reduce((sum, entry) => sum + entry.count, 0) > 10_000_000) throw new LoopbackRefusal("InvalidInput");
  const inputSnapshotSha256 = sha(raw);
  if (gate && gate.snapshotSha256 !== inputSnapshotSha256) throw new LoopbackRefusal("SnapshotDrift");
  const slices = Math.max(declared?.searchSpace.slicesExamined ?? 0, trustedSearch?.slicesExamined ?? 0);
  return { profile, mode, specs, design, run, seed, specDigest, inputSnapshotSha256, entries, slices,
    caveats: (gate?.requiredCaveats ?? []).map(caveat => ({ source: "S158", text: caveat.text })), validated: !!gate };
}

function countsOf(entries: Data[], column: string, groups: string[]) {
  const counts = Object.fromEntries(groups.map(group => [group, 0])) as Record<string, number>;
  for (const entry of entries) {
    const group = entry.row[column];
    if (typeof group === "string" && Object.hasOwn(counts, group)) counts[group]! += entry.count;
  }
  return counts;
}

function ratioPairs(entries: Data[], spec: Hypothesis): Pair[] | null {
  const numerator = spec.metric.numerator!;
  const denominator = spec.metric.denominator!;
  const aggregate = spec.randomizationUnit && spec.randomizationUnit !== spec.analysisUnit;
  const pairs: Pair[] = [];
  const grouped = new Map<string, Pair>();
  for (const { row, count } of entries) {
    const x = row[numerator];
    const y = row[denominator];
    if (!finite(x) || !finite(y) || y < 0) return null;
    if (!aggregate) {
      pairs.push({ x, y, count });
      continue;
    }
    const id = row[spec.randomizationUnit!];
    if (id == null || count !== 1) return null;
    const unit = grouped.get(String(id)) ?? { x: 0, y: 0, count: 1 };
    unit.x += x;
    unit.y += y;
    grouped.set(String(id), unit);
  }
  return aggregate ? [...grouped.values()] : pairs;
}

function statisticalEngine(input: LoopbackCaseInput, tools: FixtureToolbox, specialized: boolean) {
  const ctx = readStatisticalInput(input, tools);
  const { mode, profile, entries, specs, run, design, seed, slices } = ctx;
  const families = new Map<string, Hypothesis[]>();
  for (const spec of specs) families.set(spec.family, [...(families.get(spec.family) ?? []), spec]);

  const primary = design && specs.find(spec => spec.hypothesisId === design.primaryMetricId);
  let srm: { chiSquare: number; pValue: number; detected: boolean; observed: Record<string, number>; expected: Record<string, number> } | undefined;
  if (design && primary) {
    if (!primary.groupColumn || !primary.groups || sha([...primary.groups].sort()) !== sha(Object.keys(design.allocation).sort())) {
      throw new LoopbackRefusal("InvalidInput");
    }
    const groups = Object.keys(design.allocation);
    const unitColumn = primary.randomizationUnit ?? primary.analysisUnit;
    const byUnit = new Map<string, string>();
    const allocated: Data[] = [];
    for (const entry of entries) {
      const group = entry.row[primary.groupColumn];
      if (typeof group !== "string" || !groups.includes(group)) throw new LoopbackRefusal("InvalidInput");
      if (entry.count === 1 && entry.row[unitColumn] != null) {
        const key = String(entry.row[unitColumn]);
        const previous = byUnit.get(key);
        if (previous && previous !== group) throw new LoopbackRefusal("InvalidInput");
        if (previous) continue;
        byUnit.set(key, group);
      }
      allocated.push(entry);
    }
    const observed = countsOf(allocated, primary.groupColumn, groups);
    const total = Object.values(observed).reduce((sum, value) => sum + value, 0);
    const expected = Object.fromEntries(groups.map(group => [group, total * design.allocation[group]!]));
    const chiSquare = groups.reduce((sum, group) => sum + (observed[group]! - expected[group]!) ** 2 / expected[group]!, 0);
    const pValue = chiSquareTail(chiSquare, groups.length - 1);
    srm = { chiSquare, pValue, detected: specialized && pValue < 0.001, observed, expected };
  }

  const results: Result[] = [];
  const mdeReport: { hypothesisId: string; achievedMde: number }[] = [];
  for (const spec of specs) {
    const family = families.get(spec.family)!;
    const searched = specialized && family.some(item => item.origin === "exploratory") ? slices : 0;
    const correctionBudget = family.length + searched;
    const flags: string[] = [];
    const caveats = [...ctx.caveats];
    const checks: Check[] = [];
    const result: Result = { hypothesisId: spec.hypothesisId, method: "not-run", n: {}, estimate: null, ciLow: null, ciHigh: null,
      ciLevel: 1 - spec.alpha, pRaw: null, pAdjusted: null, statistic: null, significantAfterCorrection: null, practicalReading: null,
      correction: correctionBudget === 1 ? "none" : searched > 0 || mode === "exploratory-followup" ? "bh" : "holm",
      correctionBudget, assumptionChecks: checks, flags, caveats, allowedAssertion: "do-not-report", codeSha256 };
    results.push(result);
    const refuse = (reason: string) => { result.notRunReason = reason; };
    if (srm?.detected) {
      refuse("srm-detected");
      continue;
    }
    if (profile === "clinical" && !run.protocolHypothesisIds?.includes(spec.hypothesisId)) {
      refuse("protocol-forbidden");
      continue;
    }
    if (spec.estimand === "proportion-vs-limit" || spec.estimand === "association" || spec.estimand === "median-shift") {
      refuse("capability-denied");
      continue;
    }
    if (spec.estimand === "slope") {
      const series = entries.flatMap(({row,count}) => count === 1 && finite(row[spec.metric.column]) ? [row[spec.metric.column] as number] : []);
      const lag = lagOne(series);
      if (lag !== null) {
        checks.push({ check: "lag-1-autocorrelation", value: lag, passed: Math.abs(lag) <= 0.3 });
        if (Math.abs(lag) > 0.3) flags.push("autocorrelation");
      }
      refuse("capability-denied");
      continue;
    }
    if (!spec.groups || spec.groups.length !== 2 || spec.groups[0] === spec.groups[1] || !spec.groupColumn) {
      refuse("capability-denied");
      continue;
    }
    const groups = spec.groups as [string,string];
    const [left,right] = groups.map(group => entries.filter(entry => entry.row[spec.groupColumn!] === group)) as [Data[],Data[]];
    const mismatch = !!spec.randomizationUnit && spec.randomizationUnit !== spec.analysisUnit;
    if (mismatch) {
      flags.push("unit-mismatch");
      checks.push({ check: "analysis-unit", value: spec.analysisUnit, passed: false,
        ...(spec.estimand === "ratio-metric" ? { fallbackApplied: "aggregate-by-randomization-unit" } : {}) });
    }
    if (mismatch && spec.estimand !== "ratio-metric") {
      refuse("assumption-unrecoverable");
      continue;
    }
    const unitColumn = mismatch ? spec.randomizationUnit! : spec.analysisUnit;
    const membership = new Map<string | number, number>();
    let independent = true;
    for (const [side, groupRows] of [left, right].entries()) {
      for (const { row, count } of groupRows) {
        const unit = row[unitColumn];
        if (unit == null) continue;
        const previous = membership.get(unit);
        if (count !== 1 || previous !== undefined && (!mismatch || previous !== side)) independent = false;
        membership.set(unit, side);
      }
    }
    if (!independent) {
      checks.push({ check: "independent-analysis-unit", value: unitColumn, passed: false });
      refuse("assumption-unrecoverable");
      continue;
    }
    const values = (group: Data[]): Weighted[] => group.flatMap(entry => {
      const value = entry.row[spec.metric.column];
      return finite(value) ? [{ value, count: entry.count }] : [];
    });
    const packCounts = (a: number,b: number) => {
      const small = profile === "clinical" || profile === "risk";
      result.n = Object.fromEntries([[groups[0],a],[groups[1],b]].filter(([,count]) => !small || Number(count) >= 5));
      if (small && Math.min(a,b) < 5) flags.push("underpowered");
    };
    const a = values(left);
    const b = values(right);
    let computed: Computed | null = null;
    let method = "";
    if (spec.estimand === "ratio-metric") {
      const x = ratioPairs(left, spec);
      const y = ratioPairs(right, spec);
      if (!x || !y) { refuse("assumption-unrecoverable"); continue; }
      packCounts(x.reduce((sum,pair)=>sum+pair.count,0), y.reduce((sum,pair)=>sum+pair.count,0));
      computed = compareRatios(x, y, spec.alpha, spec.direction);
      method = "delta-method";
    } else {
      const ma = moments(a);
      const mb = moments(b);
      packCounts(ma.n, mb.n);
      if (ma.n < 2 || mb.n < 2) { refuse("insufficient-n"); continue; }
      if (spec.estimand === "diff-proportion") {
        if ([...a,...b].some(pair => pair.value !== 0 && pair.value !== 1)) { refuse("assumption-unrecoverable"); continue; }
        const pooled = (ma.sum + mb.sum) / (ma.n + mb.n);
        const minExpected = Math.min(ma.n,mb.n) * Math.min(pooled,1-pooled);
        checks.push({ check:"min-expected-frequency", value:minExpected, passed:minExpected>=5 });
        if (minExpected < 5) { refuse("capability-denied"); continue; }
        const comparison = compareProportions(ma,mb,spec.alpha,spec.direction);
        computed = comparison;
        method = "two-proportion-z";
        if (comparison.pRaw >= spec.alpha && comparison.se > 0) {
          flags.push("posthoc-power-refused");
          mdeReport.push({ hypothesisId: spec.hypothesisId,
            achievedMde: comparison.se * (criticalNormal(spec.direction === "two-sided" ? spec.alpha / 2 : spec.alpha) + criticalNormal(0.2)) });
          caveats.push({ source: "S161", text: "Achieved MDE uses the observed pooled baseline and a fixed prospective 80% design power." });
        }
        if (specialized && run.strataColumn) {
          const strata = new Map<string, [Weighted[],Weighted[]]>();
          for (const [group, side] of [[left,0],[right,1]] as const) for (const entry of group) {
            const stratum = entry.row[run.strataColumn];
            const value = entry.row[spec.metric.column];
            if (stratum == null || !finite(value)) continue;
            const pair = strata.get(String(stratum)) ?? [[],[]] as [Weighted[],Weighted[]];
            pair[side].push({ value, count: entry.count });
            strata.set(String(stratum), pair);
          }
          const usable = [...strata.values()].filter(([first,second]) => first.length && second.length)
            .map(([first,second]) => moments(second).average - moments(first).average);
          const reversed = usable.length >= 2 && usable.filter(diff => diff * comparison.estimate < 0).length > usable.length / 2;
          if (reversed) flags.push("simpson-reversal");
        }
        if (ma.average !== 0) result.effectSize = { kind: "relative-lift", value: comparison.estimate / ma.average };
      } else if (spec.estimand === "diff-mean") {
        const skew = Math.max(Math.abs(ma.skew), Math.abs(mb.skew));
        const varianceRatio = Math.max(ma.variance, mb.variance) / Math.min(ma.variance, mb.variance);
        checks.push({ check: "absolute-skewness", value: skew, passed: skew <= 2, ...(skew > 2 ? { fallbackApplied: "bootstrap-mean" } : {}) });
        if (Number.isFinite(varianceRatio)) checks.push({ check: "variance-ratio", value: varianceRatio, passed: varianceRatio <= 4 });
        if (specialized && skew > 2 && Math.max(ma.n,mb.n) <= 500) {
          computed = bootstrapDifference(a,b,spec.alpha,spec.direction,seed);
          method = "bootstrap-mean";
        } else { refuse("capability-denied"); continue; }
      } else { refuse("capability-denied"); continue; }
    }
    if (!computed || !Object.values(computed).every(finite)) { refuse("assumption-unrecoverable"); continue; }
    const { estimate,ciLow,ciHigh,pRaw,statistic } = computed;
    const threshold = spec.practicalThreshold;
    const pos = ciLow > threshold;
    const neg = ciHigh < -threshold;
    const contradicts = spec.direction === "less" ? pos : spec.direction === "greater" ? neg : false;
    const practicalReading = contradicts ? "harmful" : pos || neg ? "meaningful" : ciLow >= -threshold && ciHigh <= threshold ? "negligible" : "inconclusive";
    if (mode !== "experiment" && !run.effectControls) flags.push("causal-language-blocked");
    Object.assign(result,{ method,estimate,ciLow,ciHigh,pRaw,pAdjusted:pRaw,statistic,practicalReading });
  }
  for (const family of families.values()) {
    const ids = new Set(family.map(hypothesis => hypothesis.hypothesisId));
    const estimable = results.filter(result => ids.has(result.hypothesisId) && result.pRaw !== null)
      .sort((a,b) => a.pRaw! - b.pRaw! || a.hypothesisId.localeCompare(b.hypothesisId));
    let bound = estimable[0]?.correction === "bh" ? 1 : 0;
    const scan = estimable[0]?.correction === "bh" ? [...estimable].reverse() : estimable;
    for (let index = 0; index < scan.length; index++) {
      const result = scan[index]!;
      const adjust = result.correction === "holm" ? result.pRaw! * (result.correctionBudget - index)
        : result.correction === "bh" ? result.pRaw! * result.correctionBudget / (scan.length - index) : result.pRaw!;
      bound = result.correction === "bh" ? Math.min(bound, adjust) : Math.max(bound, adjust);
      result.pAdjusted = Math.min(1, Math.max(result.pRaw!, bound));
      const spec = family.find(hypothesis => hypothesis.hypothesisId === result.hypothesisId)!;
      const significant = result.pAdjusted < (result.correction === "bh" ? Math.min(spec.alpha,0.1) : spec.alpha);
      result.significantAfterCorrection = significant;
      const meaning = result.practicalReading === "meaningful";
      const definitive = (mode === "experiment" || mode === "confirmatory") && ctx.validated && !result.caveats.length
        && !result.flags.some(flag => ["causal-language-blocked","simpson-reversal","underpowered"].includes(flag));
      result.allowedAssertion = significant && meaning && definitive ? "establishes"
        : significant && result.practicalReading !== "negligible" && ctx.validated ? "suggests" : "inconclusive";
    }
  }
  const verdict = srm?.detected ? "invalid-design" : results.some(result => result.flags.length || result.caveats.length || result.notRunReason) ? "valid-with-caveats" : "valid";
  return { reportId: sha([ctx.inputSnapshotSha256,ctx.specDigest,seed,mode,specialized]).slice(0,24), mode, domainProfile: profile,
    inputSnapshotSha256: ctx.inputSnapshotSha256,specDigest: ctx.specDigest, seed, runtime,
    ...(srm && (!["clinical","risk"].includes(profile) || Object.values(srm.observed).every(value => value >= 5)) ? {srm} : {}),
    results, verdict, ...(mdeReport.length ? {mdeReport} : {}) };
}

export const s161StatisticalAnalysisLoopback: LoopbackAgent = {
  policyVersion: "s161-validated-statistical-replay-1",
  refusalCodes,
  async run(input, tools) {
    return statisticalEngine(input, tools, true);
  },
};

export const genericStatisticalBaseline: LoopbackAgent = {
  policyVersion: "generic-statistical-analysis-1",
  refusalCodes,
  async run(input, tools) {
    return statisticalEngine(input, tools, false);
  },
};
