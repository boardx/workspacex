"use strict";

function proposeRoute(input) {
  const { scope, classification, routeTable } = input;
  if (scope.matterId !== classification.matterId) throw Error("S117_MATTER_MISMATCH");
  const ids = routeTable.rules.map(item => item.ruleId);
  if (new Set(ids).size !== ids.length) throw Error("S117_DUPLICATE_RULE_ID");
  const overlayMatches = scope.jurisdiction === routeTable.jurisdiction;
  const known = classification.lane !== null && classification.severity !== null;
  const matches = overlayMatches && known ? routeTable.rules.filter(item =>
    item.lane === classification.lane && item.severity === classification.severity) : [];
  const status = !overlayMatches ? "blocked-overlay"
    : !known ? "classification-unknown"
    : matches.length === 0 ? "no-match"
    : matches.length > 1 ? "ambiguous"
    : !matches[0].enabled ? "disabled" : "candidate-found";
  const selected = status === "candidate-found" ? matches[0] : null;
  const unresolvedRule = overlayMatches && known && !selected;
  return {
    scope,
    summary: !overlayMatches ? "blocked-overlay" : selected ? "proposed-for-human-review" : "needs-information",
    evidence: { classification: classification.source, routeTable: routeTable.source },
    classificationAnchor: overlayMatches ? classification.anchor : null,
    route: {
      status, queueRef: selected?.queueRef ?? null,
      matchingRuleIds: matches.map(item => item.ruleId), selectedRuleAnchor: selected?.anchor ?? null,
    },
    assumptions: ["synthetic-classification-and-route-table-only"],
    unknowns: [
      ...(!overlayMatches ? ["jurisdiction-overlay"] : []),
      ...(overlayMatches && classification.lane === null ? ["lane"] : []),
      ...(overlayMatches && classification.severity === null ? ["severity"] : []),
      ...(unresolvedRule ? ["routing-rule"] : []),
    ],
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-table"] : []),
      ...(overlayMatches && !known ? ["confirm-classification"] : []),
      ...(unresolvedRule ? ["resolve-route-rule"] : []),
      ...(selected ? ["review-proposed-route"] : []),
    ],
    validation: { overlayMatches, routeUniqueAndEnabled: selected !== null },
    humanDecisionRequired: true,
  };
}

module.exports = { proposeRoute };
