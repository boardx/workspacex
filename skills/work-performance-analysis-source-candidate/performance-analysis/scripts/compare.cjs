"use strict";

function summarize({ evidenceRef, workloadRef, samples }) {
  if (new Set(samples.map(sample => sample.sampleId)).size !== samples.length) throw Error("S181_DUPLICATE_SAMPLE");
  const values = samples.flatMap(sample => sample.latencyMs === null ? [] : [sample.latencyMs]).sort((a, b) => a - b);
  const missing = samples.length - values.length;
  const complete = missing === 0 && values.length >= 20;
  const percentile = percent => complete ? values[Math.ceil(values.length * percent / 100) - 1] : null;
  return { evidenceRef, workloadRef, known: values.length, missing, p50Ms: percentile(50), p95Ms: percentile(95) };
}

function compare(input) {
  if (input.syntheticOnly !== true) throw Error("S181_SYNTHETIC_DRAFT_REQUIRED");
  if (input.baseline.evidenceRef === input.candidate.evidenceRef) throw Error("S181_DISTINCT_EVIDENCE_REQUIRED");
  const baseline = summarize(input.baseline);
  const candidate = summarize(input.candidate);
  const comparable = baseline.workloadRef === candidate.workloadRef;
  const blockers = [];
  if (!comparable) blockers.push("workload-mismatch");
  if (baseline.missing || candidate.missing) blockers.push("incomplete-samples");
  if (baseline.known < 20 || candidate.known < 20) blockers.push("fewer-than-20-samples");
  if (input.budgetP95Ms === null) blockers.push("missing-budget");
  const p95DeltaMs = comparable && baseline.p95Ms !== null && candidate.p95Ms !== null ? candidate.p95Ms - baseline.p95Ms : null;
  const budgetStatus = candidate.p95Ms === null || input.budgetP95Ms === null ? "unverifiable"
    : candidate.p95Ms > input.budgetP95Ms ? "over-budget" : "within-budget";
  return {
    scope: "synthetic-latency-comparison-draft", operation: input.operation, method: "nearest-rank",
    baseline, candidate, sources: input.sources, p95DeltaMs, budgetP95Ms: input.budgetP95Ms, budgetStatus, blockers, requiresHumanReview: true,
  };
}

module.exports = { compare };
