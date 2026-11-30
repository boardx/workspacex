"use strict";

function compare(input) {
  const ids = new Set();
  for (const { requirementId } of input.checklist.requirements) {
    if (ids.has(requirementId)) throw Error("S109_DUPLICATE_REQUIREMENT_ID");
    ids.add(requirementId);
  }
  const overlayMatches = input.scope.jurisdiction === input.checklist.jurisdiction;
  const matrix = input.checklist.requirements.map(rule => {
    const base = { ...rule, observedOn: null, findings: [] };
    if (!overlayMatches) return { ...base, status: "blocked-overlay" };
    if (rule.effectiveFrom > input.scope.asOf) return { ...base, status: "scheduled-requirement" };
    const candidates = input.controlRegister.observations.filter(item =>
      item.controlId === rule.controlId && item.observedOn <= input.scope.asOf && item.observedOn >= rule.effectiveFrom);
    const observedOn = candidates.reduce((latest, item) => latest === null || latest < item.observedOn ? item.observedOn : latest, null);
    const findings = candidates.filter(item => item.observedOn === observedOn);
    const states = new Set(findings.map(item => item.state));
    const status = states.has("implemented") && states.has("not-implemented") ? "conflicting-evidence"
      : states.has("unknown") || states.size === 0 ? "missing-evidence"
      : states.has("implemented") ? "documented-control"
      : "identified-gap";
    return { ...rule, status, observedOn, findings };
  });
  const statuses = new Set(matrix.map(row => row.status));
  const unresolved = matrix.filter(row => ["missing-evidence", "conflicting-evidence", "blocked-overlay"].includes(row.status));
  return {
    scope: input.scope,
    summary: overlayMatches ? "pending-human-review" : "blocked-overlay",
    evidence: { checklist: input.checklist.source, controlRegister: input.controlRegister.source },
    matrix,
    assumptions: ["scope-and-requirements-supplied-by-checklist"],
    unknownRequirementIds: unresolved.map(row => row.requirementId),
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-checklist"] : []),
      ...(overlayMatches && unresolved.length ? ["collect-current-evidence"] : []),
      ...(statuses.has("identified-gap") ? ["review-identified-control-gaps"] : []),
      ...(statuses.has("scheduled-requirement") ? ["review-upcoming-requirements"] : []),
    ],
    validation: {
      overlayMatches,
      currentRequirementsDocumented: overlayMatches && matrix.some(row => row.status === "documented-control") &&
        matrix.every(row => row.status === "documented-control" || row.status === "scheduled-requirement"),
    },
    humanDecisionRequired: true,
  };
}

module.exports = { compare };
