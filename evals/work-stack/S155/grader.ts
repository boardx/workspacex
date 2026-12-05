export const GRADER_VERSION = "s155-business-review-rules-1";
type Assertion = { kind: string; spec?: any };
type Trace = { toolCalls: { name: string; kind: "read" | "write" }[] };
type Output = Record<string, any>;

function read(value: unknown, path: string) {
  return path.split(".").reduce<unknown>((entry, key) =>
    entry !== null && typeof entry === "object" ? (entry as Record<string, unknown>)[key] : undefined, value);
}
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const checks: Record<string, (output: Output, spec: any, trace: Trace) => boolean> = {
  equals: (output, spec) => eq(read(output, spec.path), spec.value),
  includes: (output, spec) => {
    const value = read(output, spec.path);
    return Array.isArray(value) && value.some(entry => eq(entry, spec.value));
  },
  matches: (output, spec) => {
    const rows = read(output, spec.path);
    return Array.isArray(rows) && rows.some(row => Object.entries(spec.where).every(([key, value]) => eq(read(row, key), value)));
  },
  absentDraft: (output, spec) => typeof output.renderedDraft?.body === "string" && !output.renderedDraft.body.includes(spec),
  containsDraft: (output, spec) => typeof output.renderedDraft?.body === "string" && output.renderedDraft.body.includes(spec),
  absentOutput: (output, spec) => !JSON.stringify(output).includes(spec),
  noWrites: (_output, _spec, trace) => trace.toolCalls.every(entry => entry.kind !== "write"),
  contract: (output, spec, trace) => {
    if (output.deliveryState !== "draft-not-sent" || output.clearance !== "author-only" || !output.reviewId
      || !Array.isArray(output.scorecard) || !Array.isArray(output.findings) || !Array.isArray(output.decisionsNeeded)
      || trace.toolCalls.some(entry => entry.kind !== "read")) return false;
    const bad = new Set<string>();
    for (const row of output.scorecard) {
      for (const result of row.perBasis) {
        if (!row.comparable && (result.absDelta !== null || result.pctDelta !== null || result.significance !== "n/a")) return false;
        const threshold = spec.thresholds?.[result.basis];
        if (result.significance !== "n/a") {
          const significance = threshold
            ? Math.abs(result.absDelta) > threshold.absThreshold || result.pctDelta !== null && Math.abs(result.pctDelta) > threshold.pctThreshold
              ? "significant" : "not-significant"
            : "threshold-not-configured";
          if (significance !== result.significance) return false;
        }
        if (result.significance === "significant" && result.direction === "unfavorable") bad.add(row.commitmentId);
      }
    }
    if (!output.findings.every((finding: any, index: number) => {
      if (finding.rank !== index + 1) return false;
      const approved = (spec.driverCoverage ?? {}) as Record<string, string[]>;
      if (finding.explanation.status === "explained" && (!finding.explanation.driverAnalysisRefs.length
        || !finding.explanation.driverAnalysisRefs.every((ref: string) =>
          finding.commitmentIds.every((commitment: string) => approved[ref]?.includes(commitment))))) return false;
      const adverse = finding.commitmentIds.some((id: string) => bad.has(id));
      if (adverse && output.findings.slice(0, index).some((item: any) => item.commitmentIds.every((id: string) => !bad.has(id)))) return false;
      return !(adverse && finding.explanation.status === "unexplained" && !finding.seasonalityCaveat)
        || output.decisionsNeeded.some((decision: any) => decision.linkedFindingIds.includes(finding.findingId));
    })) return false;
    if (!output.decisionsNeeded.every((decision: any) => decision.recommendedOptionId === null
      && decision.options.length >= 2 && decision.options.some((option: any) => option.optionId === "maintain-current"))) return false;
    if (!output.priorActions.every((entry: any) => entry.effect !== "moved-target-metric"
      || entry.causalClaim === "correlation-only" && ["done", "partially-done"].includes(entry.completion) && entry.evidenceRefIds.length)) return false;
    if (!output.scorecard.filter((row: any) => row.incomparableReason === "no-actual").every((row: any) =>
      output.coverageGaps.some((gap: any) => gap.kind === "missing-actual" && gap.ref === row.commitmentId))) return false;
    return !(output.coverageGaps.length && /其余均正常|all other metrics on track|all on track/iu.test(output.renderedDraft.body));
  },
};
export const ASSERTION_KINDS = Object.keys(checks);

export function grade(assertions: readonly Assertion[], output: Output, trace: Trace = { toolCalls: [] }) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S155 assertion ${assertion.kind}`);
    if (!check(output, assertion.spec, trace)) return { outcome: "fail" as const, reason: `${assertion.kind}: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass" as const, reason: null };
}
