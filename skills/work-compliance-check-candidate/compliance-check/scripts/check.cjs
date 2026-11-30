"use strict";

function evaluate(rule, findings) {
  if (!findings.length) return "missing";
  const values = new Set(findings.map(({ value }) =>
    value.kind === "number" ? JSON.stringify([value.kind, value.value, value.unit]) : JSON.stringify([value.kind, value.value])));
  if (values.size > 1) return "conflicting";
  const { value } = findings[0];
  if (value.kind === "unknown") return "unknown";
  if (rule.kind === "flag") {
    if (value.kind !== "flag") return "incomparable";
    return value.value === rule.expected ? "matches-checklist" : "deviation";
  }
  if (value.kind !== "number" || value.unit !== rule.unit) return "incomparable";
  const matches = rule.operator === "at-most" ? value.value <= rule.threshold : value.value >= rule.threshold;
  return matches ? "matches-checklist" : "deviation";
}

function check(input) {
  const { scope, checklist, evidence } = input;
  const ruleIds = checklist.rules.map(rule => rule.ruleId);
  if (new Set(ruleIds).size !== ruleIds.length) throw Error("S112_DUPLICATE_RULE");
  const overlayMatches = scope.jurisdiction === checklist.jurisdiction;
  const matrix = checklist.rules.map(rule => {
    const findings = overlayMatches ? evidence.observations.filter(item => item.metricId === rule.metricId) : [];
    return { ruleId: rule.ruleId, metricId: rule.metricId, status: overlayMatches ? evaluate(rule, findings) : "blocked-overlay", findings };
  });
  const unknownRuleIds = matrix
    .filter(row => row.status !== "matches-checklist" && row.status !== "deviation")
    .map(row => row.ruleId);
  const deviation = matrix.some(row => row.status === "deviation");
  return {
    scope, summary: overlayMatches ? "pending-human-review" : "blocked-overlay",
    sourceRefs: { checklist: checklist.source, evidence: evidence.source },
    matrix,
    assumptions: ["synthetic-supplied-checklist-only"],
    unknownRuleIds,
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-checklist"] : []),
      ...(overlayMatches && unknownRuleIds.length ? ["collect-comparable-evidence"] : []),
      ...(deviation ? ["review-checklist-deviations"] : []),
    ],
    validation: { overlayMatches, allRulesObserved: overlayMatches && unknownRuleIds.length === 0 },
    riskFlags: [
      ...(!overlayMatches ? ["overlay-mismatch"] : []),
      ...(overlayMatches && unknownRuleIds.length ? ["unresolved-rules"] : []),
      ...(deviation ? ["observed-deviation"] : []),
    ],
    humanDecisionRequired: true,
  };
}

module.exports = { check };
