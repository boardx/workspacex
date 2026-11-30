"use strict";

function compare(input) {
  const ids = input.playbook.criteria.map(({ criterionId }) => criterionId);
  if (new Set(ids).size !== ids.length) throw Error("S103_DUPLICATE_CRITERION");
  const blockIds = input.contract.clauses.map(({ blockId }) => blockId);
  if (new Set(blockIds).size !== blockIds.length) throw Error("S103_DUPLICATE_SOURCE_ANCHOR");

  const overlayMatches = input.scope.jurisdiction === input.playbook.jurisdiction;
  const issueMatrix = input.playbook.criteria.map(({ criterionId, topic, priority, expectedExactText }) => {
    const base = { criterionId, topic, priority };
    if (!overlayMatches) return { ...base, status: "overlay-mismatch", anchors: [] };
    const anchors = input.contract.clauses.filter(clause => clause.topic === topic).map(({ blockId, text }) => ({ blockId, text }));
    const formulations = new Set(anchors.map(({ text }) => text));
    let status = "missing";
    if (formulations.size > 1) status = "conflicting";
    else if (formulations.size === 1) status = formulations.has(expectedExactText) ? "exact-match" : "deviation";
    return { ...base, status, anchors };
  });

  const statuses = new Set(issueMatrix.map(finding => finding.status));
  const allRequiredExact = overlayMatches && issueMatrix.every(finding => finding.priority !== "required" || finding.status === "exact-match");
  return {
    scope: input.scope,
    summary: overlayMatches ? "pending-review" : "blocked-overlay",
    issueMatrix,
    evidence: { contract: input.contract.source, playbook: input.playbook.source },
    unknowns: issueMatrix.filter(finding => ["missing", "conflicting", "overlay-mismatch"].includes(finding.status)).map(({ criterionId }) => criterionId),
    assumptions: ["synthetic-exact-playbook-comparison"],
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-playbook"] : []),
      ...(statuses.has("missing") ? ["provide-missing-clauses"] : []),
      ...(statuses.has("deviation") ? ["review-deviations"] : []),
      ...(statuses.has("conflicting") ? ["resolve-conflicting-clauses"] : []),
    ],
    validation: { overlayMatches, allRequiredExact },
    riskFlags: [
      ...(!overlayMatches ? ["overlay-mismatch"] : []),
      ...(statuses.has("missing") ? ["missing-clause"] : []),
      ...(statuses.has("deviation") ? ["exact-text-deviation"] : []),
      ...(statuses.has("conflicting") ? ["conflicting-clause"] : []),
    ],
    humanDecisionRequired: true,
  };
}

module.exports = { compare };
