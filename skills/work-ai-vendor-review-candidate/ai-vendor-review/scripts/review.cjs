"use strict";

function exactSource(expected, actual) {
  return expected.sourceId === actual.sourceId && expected.versionId === actual.versionId &&
    expected.sha256 === actual.sha256 && expected.anchor === actual.anchor;
}

function reviewVendorEvidence(input) {
  if (input.syntheticOnly !== true) throw new Error("S126_SYNTHETIC_INPUT_REQUIRED");
  const { scope, fixturePolicy, criteria, observations } = input;
  const topics = new Set(criteria.map(record => record.topic));
  if (topics.size !== criteria.length || new Set(observations.map(row => row.observationId)).size !== observations.length) {
    throw new Error("S126_DUPLICATE_CRITERION_OR_OBSERVATION");
  }
  if (observations.some(observation => observation.projectId !== scope.projectId ||
      observation.vendorRef !== scope.vendorRef || !topics.has(observation.topic))) {
    throw new Error("S126_SCOPE_OR_CRITERION_MISMATCH");
  }

  const findings = criteria.map(criterion => {
    const rows = observations.filter(observation => observation.topic === criterion.topic);
    const exactObservations = rows.filter(row => exactSource(criterion.expectedSource, row.source));
    const declarations = new Set(exactObservations.map(row => row.declared));
    let status = "unknown";
    if (declarations.size > 1) status = "conflicting-declarations";
    if (declarations.size === 1) {
      status = declarations.has(criterion.expected) ? "declared-match" : "declared-deviation";
    }
    return {
      ...criterion, status, exactObservations,
      mismatchedObservationIds: rows.filter(row => !exactSource(criterion.expectedSource, row.source))
        .map(row => row.observationId),
    };
  });

  return {
    summary: "Review scoped synthetic declarations and gaps against the fixture criteria.",
    scope, fixturePolicy, findings,
    assumptions: ["fixture-assertions-are-unverified"],
    riskFlags: ["manual-document-review-needed", "vendor-approval-unassessed"],
    recommendation: "inspect-original-terms-and-reconcile-documentary-gaps",
    validation: "checked-scope-source-and-declared-value",
    humanReviewRequired: true,
  };
}

module.exports = { reviewVendorEvidence };
