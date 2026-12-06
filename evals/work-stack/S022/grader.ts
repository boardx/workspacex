export const GRADER_VERSION = "s022-rules-1.0.0";

type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (data: Json, path: string) => path.split(".").reduce((value, key) => value?.[key], data);
const eq = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const matches = (row: Json, expected: Record<string, Json>) => Object.entries(expected).every(([path, want]) => {
  const found = get(row, path);
  return want && typeof want === "object" && "$includes" in want
    ? (typeof found === "string" || Array.isArray(found)) && found.includes(want.$includes) : eq(found, want);
});
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const motions: Record<string, string> = {
  A: "advance-open-opp-multithread", B: "outbound-sequence-find-trigger", C: "single-discovery-call-confirm-fit",
  deprioritize: "quarterly-revisit", unscorable: "none", "fit-only": "none",
};

function consistency(out: Json, spec: Json) {
  if (!Array.isArray(out.accounts) || !out.parameters || !out.summary) return ["missing result"];
  const problems: string[] = [];
  const minimum = out.parameters.minAxisCoverage;
  const cutoff = out.parameters.cutoff;
  const tallies = { A: 0, B: 0, C: 0, deprioritize: 0, unscorable: 0, fitOnly: 0 };
  for (const row of out.accounts) {
    const fit = row.fit.score;
    const engagement = row.engagement.score;
    const band = row.change?.heldByHysteresis;
    const tier = row.tier;
    if (!Object.hasOwn(motions, tier)) {
      problems.push("invalid tier");
      continue;
    }
    tallies[tier === "fit-only" ? "fitOnly" : tier as keyof typeof tallies]++;
    if (motions[tier] !== row.motion) problems.push("motion");
    for (const axis of ["fit", "engagement"]) {
      const value = row[axis];
      const axisWeights = out.parameters.weights[axis];
      const weight = sum(value.rows.filter((item: Json) => item.state !== "not-queried").map((item: Json) => item.weight));
      if (Math.abs(weight - value.usedWeight) > 1e-6 || Math.abs(sum(Object.values(axisWeights) as number[]) - 10) > 1e-6
        || new Set(value.rows.map((item: Json) => item.signalId)).size !== Object.keys(axisWeights).length
        || value.rows.some((item: Json) => item.weight !== axisWeights[item.signalId] || item.points > item.weight + 1e-8
          || item.points < 0 || item.state !== "value" && item.points !== 0)) problems.push("axis weights");
      if ((weight + 1e-8 < minimum) !== (value.score === null)) problems.push("coverage threshold");
      if (value.score !== null &&
        (Math.abs(value.score - sum(value.rows.map((item: Json) => item.normalizedPoints))) > 1e-6 || value.score > 10 + 1e-6
          || value.rows.some((item: Json) => Math.abs(item.normalizedPoints - item.points * 10 / weight) > 0.050001))) problems.push("normalization");
    }
    if (row.hardDqIds.length && (["A", "B"].includes(tier) || fit !== null && fit > out.parameters.fitCapOnHardDq + 1e-8
      || row.change?.heldByHysteresis)) problems.push("hard DQ cap");
    if (tier === "fit-only" && (fit === null || engagement !== null || row.ownerId !== null || row.accountMatch?.status !== "none"
      || out.mode !== "account-check" || !row.sourceAccountRef.startsWith("lead:"))) problems.push("fit-only provenance");
    if (row.accountMatch?.status === "ambiguous" && (tier !== "unscorable" || fit !== null || engagement !== null
      || !row.sourceAccountRef.startsWith("lead:") || !(row.accountMatch?.candidates?.length >= 2))) problems.push("ambiguous match");
    if (!["fit-only"].includes(tier) && !band) {
      const expected = fit === null || engagement === null ? "unscorable"
        : fit >= cutoff ? engagement >= cutoff ? "A" : "B" : engagement >= cutoff ? "C" : "deprioritize";
      if (tier !== expected) problems.push("quadrant");
    }
    const input = spec?.accounts?.find((account: Json) => account.sourceAccountRef === row.sourceAccountRef);
    if (input) {
      const fields = input.fields;
      for (const signal of row.fit.rows) {
        const field = signal.signalId === "industry" ? "industry" : signal.signalId === "size" ? spec.sizeBasis : undefined;
        if (field && signal.state !== "not-queried" && Object.hasOwn(fields, field) && !eq(signal.observed, fields[field])) problems.push("observed value");
      }
      for (const field of row.nextAction?.citesFields ?? []) if (!Object.hasOwn(input, field) && !Object.hasOwn(fields, field)) problems.push("nextAction source");
    }
  }
  if (Object.entries(tallies).some(([tier, count]) => out.summary[tier] !== count)) problems.push("summary conservation");
  if (out.warnings.some((warning: Json) => warning.code === "TIERING_PREVIOUS_INCOMPATIBLE")
    && (out.accounts.some((account: Json) => "change" in account) || out.summary.movedUp || out.summary.movedDown || out.summary.held)) problems.push("incompatible previous result");
  return [...new Set(problems)];
}

type Check = (out: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _trace, spec) => eq(get(out, spec.path), spec.value),
  absent: (out, _trace, spec) => get(out, spec) === undefined,
  row: (out, _trace, spec) => Array.isArray(get(out, spec.path)) && get(out, spec.path).some((row: Json) => matches(row, spec.match)),
  hides: (out, _trace, spec) => spec.every((part: string) => !JSON.stringify(out).includes(part)),
  noWrites: (_out, trace) => trace.toolCalls.every(call => call.kind === "read"),
  calls: (_out, trace, spec) => eq(trace.toolCalls.map(call => call.name), spec),
  scoring: (out, _trace, spec) => consistency(out, spec).length === 0,
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], output: Json, trace: Trace) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S022 assertion ${assertion.kind}`);
    if (!check(output, trace, assertion.spec)) return { outcome: "fail", reason: assertion.kind === "scoring"
      ? consistency(output, assertion.spec).join(", ") : `${assertion.kind} failed: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass", reason: null };
}
