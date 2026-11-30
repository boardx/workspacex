"use strict";

const { review: reviewExactText } = require("./exact-text.cjs");

function review(input) {
  const draft = reviewExactText(input);
  const criteriaById = new Map(input.reviewStandard.criteria.map(criterion => [criterion.criterionId, criterion]));
  if (input.reviewStandard.criteria.some(criterion => !["blocker", "major", "minor"].includes(criterion.defaultSeverity))) {
    throw new Error("S014_CRITERION_SEVERITY_REQUIRED");
  }
  const findings = draft.criteria
    .filter(criterion => criterion.status === "not-met")
    .map(({ criterionId, anchor }) => ({
      criterionId,
      severity: criteriaById.get(criterionId).defaultSeverity,
      status: "open",
      anchor,
      requiredOutcome: criteriaById.get(criterionId).requiredText,
    }));
  let recommendedDisposition = "approve-recommended";
  if (findings.some(finding => finding.severity === "blocker")) {
    recommendedDisposition = "revise";
  } else if (findings.some(finding => finding.severity === "major")) {
    recommendedDisposition = "approve-with-changes";
  }
  return { ...draft, dispositionScope: "explicit-criteria-only", findings, recommendedDisposition };
}

module.exports = { review };
