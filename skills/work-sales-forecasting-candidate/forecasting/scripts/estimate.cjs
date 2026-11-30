"use strict";

function estimate({ scope, snapshot, policy }) {
  if (scope.periodId !== snapshot.periodId) throw new Error("S031_PERIOD_MISMATCH");
  if (snapshot.source.versionId === policy.source.versionId) throw new Error("S031_SOURCE_COLLISION");
  const overlayMatches = scope.jurisdiction === policy.jurisdiction;
  const result = {
    summary: overlayMatches ? "pending-forecast-review" : "blocked-overlay",
    scope,
    evidence: { snapshot: snapshot.source, policy: policy.source },
    artifact: { rows: [], knownWeightedSubtotalMinor: null, pipelineEstimateMinor: null },
    assumptions: ["synthetic-stage-weights-with-line-rounding"],
    unknowns: [],
    riskFlags: [],
    recommendedActions: [],
    validation: { overlayMatches, coverageComplete: false },
    humanDecisionRequired: true,
  };
  if (!overlayMatches) {
    result.recommendedActions.push("select-matching-policy");
    return result;
  }

  const probabilities = new Map(policy.probabilities.map(row => [row.stage, row]));
  if (probabilities.size !== policy.probabilities.length ||
      new Set(snapshot.opportunities.map(row => row.opportunityId)).size !== snapshot.opportunities.length) {
    throw new Error("S031_DUPLICATE_ROW");
  }
  const { artifact } = result;
  for (const opportunity of snapshot.opportunities) {
    const { opportunityId, anchor: sourceAnchor, currency, amountMinor } = opportunity;
    const entry = probabilities.get(opportunity.stage);
    const row = { opportunityId, sourceAnchor, policyAnchor: entry?.anchor ?? null, weightedMinor: null, status: "weighted" };
    if (currency === null) row.status = "currency-unknown";
    else if (currency !== scope.currency) row.status = "currency-mismatch";
    else if (amountMinor === null) row.status = "amount-unknown";
    else if (!entry) row.status = "probability-unknown";
    else {
      row.weightedMinor = Math.round(amountMinor * entry.probabilityBasisPoints / 10_000);
      artifact.knownWeightedSubtotalMinor = (artifact.knownWeightedSubtotalMinor ?? 0) + row.weightedMinor;
    }
    if (row.status !== "weighted") result.unknowns.push(row.opportunityId);
    artifact.rows.push(row);
  }
  result.validation.coverageComplete = artifact.rows.length > 0 && result.unknowns.length === 0;
  if (result.validation.coverageComplete) {
    artifact.pipelineEstimateMinor = artifact.knownWeightedSubtotalMinor;
    result.recommendedActions.push("review-weighted-estimate");
  } else {
    result.riskFlags.push("incomplete-pipeline");
    if (artifact.rows.some(row => row.status === "currency-mismatch")) result.riskFlags.push("mixed-currency");
    result.recommendedActions.push("reconcile-unweighted-opportunities");
  }
  return result;
}

module.exports = { estimate };
