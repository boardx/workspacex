"use strict";

function calculate({ scope, snapshot, policy }) {
  if (scope.periodId !== snapshot.periodId) throw new Error("S136_PERIOD_MISMATCH");
  if (snapshot.source.versionId === policy.source.versionId) throw new Error("S136_SOURCE_COLLISION");
  const result = {
    summary: "pending-aggregate-review",
    scope,
    evidence: { snapshot: snapshot.source, policy: policy.source },
    rates: [],
    assumptions: ["synthetic-aggregate-counts-only"],
    unknowns: [],
    riskFlags: [],
    recommendedActions: [],
    validation: { overlayMatches: scope.jurisdiction === policy.jurisdiction, allRatesAvailable: false },
    humanDecisionRequired: true,
  };
  if (!result.validation.overlayMatches) {
    result.summary = "blocked-overlay";
    result.recommendedActions.push("select-matching-policy");
    return result;
  }

  const measures = new Map(snapshot.measures.map(row => [row.metric, row]));
  if (measures.size !== snapshot.measures.length || new Set(policy.definitions.map(row => row.metric)).size !== policy.definitions.length) {
    throw new Error("S136_DUPLICATE_METRIC");
  }
  const actions = new Set();
  for (const definition of policy.definitions) {
    const { metric, anchor: policyAnchor, targetBasisPoints } = definition;
    const measure = measures.get(metric);
    const row = { metric, policyAnchor, rateBasisPoints: null, sourceAnchor: null, status: "missing-measure" };
    if (measure) {
      const { eligible, observed, anchor } = measure;
      if (eligible !== null && eligible < policy.minimumCohort) {
        row.status = "suppressed-cohort";
      } else {
        row.sourceAnchor = anchor;
        if (eligible === null || observed === null) row.status = "incomplete-counts";
        else if (observed > eligible) row.status = "inconsistent-counts";
        else {
          row.rateBasisPoints = Math.round(10_000 * observed / eligible);
          row.status = 10_000 * observed < targetBasisPoints * eligible ? "below-target" : "at-or-above-target";
        }
      }
    }
    if (row.rateBasisPoints === null) result.unknowns.push(metric);
    if (["missing-measure", "incomplete-counts", "inconsistent-counts"].includes(row.status)) actions.add("check-missing-or-inconsistent-counts");
    if (row.status === "inconsistent-counts" || row.status === "below-target") result.riskFlags.push(metric);
    if (row.status === "below-target") actions.add("review-low-aggregate-coverage");
    result.rates.push(row);
  }
  result.validation.allRatesAvailable = result.unknowns.length === 0;
  result.recommendedActions = [...actions];
  return result;
}

module.exports = { calculate };
