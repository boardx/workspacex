"use strict";

function organize(input) {
  const { scope, plan, evidenceIndex } = input;
  if (scope.investigationId !== plan.investigationId) throw Error("S118_INVESTIGATION_MISMATCH");
  const ids = new Set(plan.issues.map(item => item.issueId));
  if (ids.size !== plan.issues.length) throw Error("S118_DUPLICATE_ISSUE_ID");
  const anchors = new Set();
  for (const item of evidenceIndex.entries) {
    if (!ids.has(item.issueId)) throw Error("S118_UNINDEXED_EVIDENCE");
    const key = JSON.stringify([item.issueId, item.source.versionId, item.anchor]);
    if (anchors.has(key)) throw Error("S118_DUPLICATE_SOURCE_ANCHOR");
    anchors.add(key);
  }
  const overlayMatches = scope.jurisdiction === plan.jurisdiction;
  const matrix = overlayMatches ? plan.issues.map(issue => {
    const entries = evidenceIndex.entries.filter(item => item.issueId === issue.issueId);
    const eligible = entries.filter(item => item.custody === "documented");
    const excludedUnverified = entries.filter(item => item.custody !== "documented").map(({ relation, ...rest }) => rest);
    const origins = relation => new Set(eligible.filter(item => item.relation === relation).map(item => item.originRef)).size;
    const supporting = origins("supports");
    const contradicting = origins("contradicts");
    const status = supporting && contradicting ? "mixed"
      : supporting ? "supporting-only" : contradicting ? "contradicting-only"
      : eligible.length ? "context-only" : "no-eligible-evidence";
    return { ...issue, status, eligible, excludedUnverified, originCounts: { supporting, contradicting } };
  }) : [];
  return {
    scope,
    summary: overlayMatches ? "pending-human-review" : "blocked-overlay",
    sourceRefs: { plan: plan.source, evidenceIndex: evidenceIndex.source },
    matrix,
    assumptions: ["synthetic-evidence-coverage-only", "repeat-origins-are-not-independent"],
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-plan"] : []),
      ...(matrix.some(row => row.status === "no-eligible-evidence" || row.status === "context-only") ? ["review-missing-evidence"] : []),
      ...(matrix.some(row => row.excludedUnverified.length > 0) ? ["verify-custody"] : []),
      ...(matrix.some(row => row.status === "mixed") ? ["review-competing-evidence"] : []),
    ],
    validation: { overlayMatches, allIssuesHaveEligibleEvidence: overlayMatches && matrix.every(row => row.eligible.length > 0) },
    humanDecisionRequired: true,
  };
}

module.exports = { organize };
