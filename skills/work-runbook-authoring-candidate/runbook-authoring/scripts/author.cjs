"use strict";

const verification = {
  "locate-prepared-file": "file-version-matches",
  "verify-required-fields": "required-fields-present",
  "confirm-reviewer": "named-reviewer-confirmed",
  "final-review": "human-review-recorded",
};

function authorRunbook(input) {
  if (input.syntheticOnly !== true) throw new Error("S149_SYNTHETIC_INPUT_REQUIRED");
  const { scope, title, entryCondition, prerequisites, checks } = input;
  const steps = new Map(checks.map(check => [check.stepId, check]));
  if (steps.size !== checks.length ||
      new Set(prerequisites.map(item => item.prerequisiteId)).size !== prerequisites.length) {
    throw new Error("S149_DUPLICATE_ID");
  }
  const final = checks.filter(check => check.kind === "final-review");
  if (final.length !== 1) throw new Error("S149_FINAL_REVIEW_REQUIRED");

  const orderedChecks = [];
  const included = new Set();
  const visiting = new Set();
  function include(stepId) {
    if (included.has(stepId)) return;
    if (visiting.has(stepId)) throw new Error("S149_CYCLIC_DEPENDENCY");
    const step = steps.get(stepId);
    if (!step || new Set(step.dependsOn).size !== step.dependsOn.length) throw new Error("S149_INVALID_DEPENDENCY");
    visiting.add(stepId);
    for (const dependency of step.dependsOn) include(dependency);
    visiting.delete(stepId);
    included.add(stepId);
    orderedChecks.push({ ...step, verification: verification[step.kind] });
  }
  include(final[0].stepId);
  if (included.size !== steps.size) throw new Error("S149_UNREVIEWED_CHECK");

  const gaps = [];
  if (entryCondition === null) gaps.push({ kind: "entry-condition-unknown" });
  for (const item of prerequisites) {
    if (item.source === null) gaps.push({ kind: "prerequisite-source-unknown", prerequisiteId: item.prerequisiteId });
  }
  for (const step of orderedChecks) {
    if (step.ownerRef === null) gaps.push({ kind: "check-owner-unknown", stepId: step.stepId });
    if (step.source === null) gaps.push({ kind: "check-source-unknown", stepId: step.stepId });
  }
  return {
    summary: gaps.length ? "Complete the documented handoff gaps before review." : "Document handoff checklist is ready for human review.",
    scope, title, state: gaps.length ? "draft-needs-author-input" : "draft-ready-for-review",
    entryCondition, prerequisites, orderedChecks, gaps,
    assumptions: ["synthetic-document-handoff-only"], validation: "validated-step-dependencies-and-final-review",
    recommendation: gaps.length ? "resolve-author-input-gaps" : "submit-draft-for-human-review",
    riskFlags: ["source-authority-unverified"], humanReviewRequired: true,
  };
}

module.exports = { authorRunbook };
