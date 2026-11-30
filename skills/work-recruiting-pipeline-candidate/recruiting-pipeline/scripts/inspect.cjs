"use strict";

function inspect({ scope, snapshot, policy }) {
  if (scope.periodId !== snapshot.periodId) throw new Error("S131_PERIOD_MISMATCH");
  if (snapshot.source.versionId === policy.source.versionId) throw new Error("S131_SOURCE_COLLISION");
  const result = {
    summary: "pending-operations-review",
    scope,
    evidence: { snapshot: snapshot.source, policy: policy.source },
    stages: [],
    assumptions: ["aggregate-synthetic-cohort-only"],
    unknowns: [],
    riskFlags: [],
    recommendedActions: [],
    validation: { overlayMatches: scope.jurisdiction === policy.jurisdiction, coverageComplete: false },
    humanDecisionRequired: true,
  };
  if (!result.validation.overlayMatches) {
    result.summary = "blocked-overlay";
    result.recommendedActions.push("select-matching-policy");
    return result;
  }
  const snapshots = new Map(snapshot.stages.map(row => [row.stage, row]));
  const targets = new Set(policy.targets.map(row => row.stage));
  if (snapshots.size !== snapshot.stages.length || targets.size !== policy.targets.length) throw new Error("S131_DUPLICATE_STAGE");
  const actions = new Set();
  for (const target of policy.targets) {
    const { stage, anchor: policyAnchor } = target;
    const observation = snapshots.get(stage);
    const row = { stage, policyAnchor, snapshotAnchor: observation?.anchor ?? null,
      observedMedianDays: null, closingBacklog: null, status: "missing-stage" };
    if (!observation) {
      actions.add("collect-missing-timing");
    } else if (observation.opened + observation.entered !== observation.exited + observation.closed) {
      row.status = "unbalanced-counts";
      actions.add("verify-stage-totals");
    } else {
      row.closingBacklog = observation.closed;
      if (observation.exited > 0 && observation.medianCompletedDays !== null) {
        row.observedMedianDays = observation.medianCompletedDays;
        row.status = row.observedMedianDays > target.maxMedianCompletedDays ? "above-supplied-target" : "within-supplied-target";
        if (row.status === "above-supplied-target") actions.add("review-stage-capacity");
      } else {
        row.status = "timing-unknown";
        actions.add("collect-missing-timing");
      }
    }
    if (["missing-stage", "timing-unknown", "unbalanced-counts"].includes(row.status)) result.unknowns.push(stage);
    if (row.status === "unbalanced-counts" || row.status === "above-supplied-target") result.riskFlags.push(stage);
    result.stages.push(row);
  }
  result.recommendedActions = [...actions];
  result.validation.coverageComplete = result.unknowns.length === 0;
  return result;
}

module.exports = { inspect };
