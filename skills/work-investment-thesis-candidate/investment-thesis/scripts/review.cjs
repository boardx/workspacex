"use strict";

function review(input) {
  if (input?.compatibility !== "S094-synthetic-thesis-evidence-v1" || input.syntheticOnly !== true ||
      input.mode !== "review-hypothesis-evidence" || !["en-US", "zh-CN"].includes(input.overlay) ||
      !Array.isArray(input.hypotheses) || !Array.isArray(input.evidence) || input.evidenceValidFrom > input.asOf) {
    return { ok: false, error: "S094_INPUT_INVALID" };
  }

  const hypothesisIds = new Set(input.hypotheses.map(item => item.id));
  if (hypothesisIds.size !== input.hypotheses.length ||
      new Set(input.evidence.map(item => item.id)).size !== input.evidence.length ||
      input.evidence.some(item => !hypothesisIds.has(item.hypothesisId) || item.date > input.asOf)) {
    return { ok: false, error: "S094_INPUT_INVALID" };
  }

  const hypotheses = input.hypotheses.map(({ id, statement }) => {
    const items = input.evidence.filter(item => item.hypothesisId === id);
    const fresh = items.filter(item => item.date >= input.evidenceValidFrom);
    const stale = items.filter(item => item.date < input.evidenceValidFrom).map(item => item.id);
    const supporting = fresh.filter(item => item.relation === "supports").map(item => item.id);
    const contradicting = fresh.filter(item => item.relation === "contradicts").map(item => item.id);
    const inconclusive = fresh.filter(item => item.relation === "inconclusive").map(item => item.id);
    let state = "insufficient-evidence";
    if (supporting.length && contradicting.length) state = "conflicting";
    else if (contradicting.length) state = "contradictory-evidence-only";
    else if (supporting.length) state = "supporting-evidence-only";
    return { id, statement, state, supporting, contradicting, inconclusive, stale };
  });

  return {
    ok: true, status: "draft-review-required", asOf: input.asOf, evidenceValidFrom: input.evidenceValidFrom,
    hypotheses, evidence: input.evidence,
  };
}

module.exports = { review };
