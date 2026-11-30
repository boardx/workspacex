"use strict";

function assess({ scope, inventory, checklist }) {
  if (scope.systemId !== inventory.systemId) throw new Error("S125_SYSTEM_MISMATCH");
  if (inventory.source.versionId === checklist.source.versionId) throw new Error("S125_SOURCE_COLLISION");
  const result = {
    summary: "pending-human-review",
    scope,
    evidence: { inventory: inventory.source, checklist: checklist.source },
    matrix: [],
    assumptions: ["synthetic-checklist-only"],
    unknowns: [],
    riskFlags: [],
    recommendedActions: [],
    validation: { overlayMatches: scope.jurisdiction === checklist.jurisdiction, allApplicableChecksEvaluable: false },
    humanDecisionRequired: true,
  };
  if (!result.validation.overlayMatches) {
    result.summary = "blocked-overlay";
    result.recommendedActions.push("select-matching-checklist");
    return result;
  }

  const observations = new Map();
  for (const observation of inventory.observations) {
    if (observations.has(observation.anchor)) throw new Error("S125_DUPLICATE_OBSERVATION_ANCHOR");
    observations.set(observation.anchor, observation);
  }

  const checks = new Set();
  for (const rule of checklist.rules) {
    if (checks.has(rule.check)) throw new Error("S125_DUPLICATE_CHECK");
    checks.add(rule.check);
    if (new Set(rule.when).size !== rule.when.length) throw new Error("S125_DUPLICATE_TRAIT");
    const traits = rule.when.map((trait) => inventory.traits[trait]);
    const row = { check: rule.check, ruleAnchor: rule.anchor, evidenceAnchors: [], status: "out-of-supplied-scope" };
    if (traits.includes(false)) {
      result.matrix.push(row);
      continue;
    }
    if (traits.includes(null)) {
      row.status = "applicability-unknown";
    } else {
      const evidence = [...observations.values()].filter((item) => item.check === rule.check);
      row.evidenceAnchors = evidence.map((item) => item.anchor);
      const findings = new Set(evidence.map((item) => item.finding));
      if (findings.size > 1) row.status = "conflicting-evidence";
      else if (findings.has("documented")) row.status = "documented-control";
      else if (findings.has("gap")) row.status = "documented-gap";
      else row.status = "evidence-missing";
    }

    if (["applicability-unknown", "conflicting-evidence", "evidence-missing"].includes(row.status)) result.unknowns.push(rule.check);
    if (row.status === "documented-gap" || row.status === "conflicting-evidence") result.riskFlags.push(rule.check);
    result.matrix.push(row);
  }
  if (result.unknowns.length) result.recommendedActions.push("resolve-missing-or-conflicting-evidence");
  if (result.matrix.some((row) => row.status === "documented-gap")) result.recommendedActions.push("review-documented-gaps");
  result.validation.allApplicableChecksEvaluable = result.unknowns.length === 0;
  return result;
}

module.exports = { assess };
