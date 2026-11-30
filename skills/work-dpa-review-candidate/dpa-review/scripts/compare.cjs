"use strict";

function compare(input) {
  const ids = input.checklist.flows.map(({ flowId }) => flowId);
  if (new Set(ids).size !== ids.length) throw Error("S106_DUPLICATE_FLOW_REQUIREMENT");
  const overlayMatches = input.scope.jurisdiction === input.checklist.jurisdiction;
  const blocked = { receivingRegion: "blocked", retention: "blocked", deletionRecord: "blocked" };
  const unknown = { receivingRegion: "unknown", retention: "unknown", deletionRecord: "unknown" };
  const check = (value, matches) => value === null ? "unknown" : matches(value) ? "matches" : "deviation";

  const processingMatrix = input.checklist.flows.map(rule => {
    const { flowId } = rule;
    if (!overlayMatches) return { flowId, coverage: "overlay-mismatch", controls: blocked, anchors: [] };
    const observations = input.agreement.flows.filter(item => item.flowId === flowId);
    const variants = new Set(observations.map(({ receivingRegion, retentionDays, deletionRecord }) =>
      JSON.stringify([receivingRegion, retentionDays, deletionRecord])));
    const anchors = observations.map(item => item.anchor);
    if (!variants.size) return { flowId, coverage: "missing", controls: unknown, anchors };
    if (variants.size > 1) return { flowId, coverage: "conflicting", controls: unknown, anchors };
    const observation = observations[0];
    return {
      flowId, coverage: "declared", anchors,
      controls: {
        receivingRegion: check(observation.receivingRegion, region => rule.allowedReceivingRegions.includes(region)),
        retention: check(observation.retentionDays, days => days <= rule.maxRetentionDays),
        deletionRecord: rule.requireDeletionRecord ? check(observation.deletionRecord, present => present) : "not-required",
      },
    };
  });
  const unknownFlowIds = processingMatrix
    .filter(item => item.coverage !== "declared" || Object.values(item.controls).includes("unknown"))
    .map(item => item.flowId);
  const outsideChecklistFlowIds = overlayMatches
    ? [...new Set(input.agreement.flows.map(item => item.flowId).filter(id => !ids.includes(id)))]
    : [];
  const needsDetails = overlayMatches && (unknownFlowIds.length > 0 || outsideChecklistFlowIds.length > 0);
  const deviation = processingMatrix.some(item => Object.values(item.controls).includes("deviation"));
  return {
    scope: input.scope,
    summary: overlayMatches ? "pending-review" : "blocked-overlay",
    evidence: { agreement: input.agreement.source, checklist: input.checklist.source },
    processingMatrix,
    assumptions: ["synthetic-declarations-compared-to-checklist"],
    unknownFlowIds,
    outsideChecklistFlowIds,
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-checklist"] : []),
      ...(needsDetails ? ["confirm-processing-details"] : []),
      ...(deviation ? ["review-checklist-deviations"] : []),
    ],
    validation: { overlayMatches, everyFlowDeclared: processingMatrix.every(item => item.coverage === "declared") },
    riskFlags: [
      ...(!overlayMatches ? ["overlay-mismatch"] : []),
      ...(needsDetails ? ["processing-unknown"] : []),
      ...(deviation ? ["checklist-deviation"] : []),
    ],
    humanDecisionRequired: true,
  };
}

module.exports = { compare };
