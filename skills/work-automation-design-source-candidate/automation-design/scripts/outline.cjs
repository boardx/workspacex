"use strict";

function outline(input) {
  if (input.syntheticOnly !== true || input.scope !== "human-governance-draft") throw Error("S185_GOVERNANCE_DRAFT_REQUIRED");
  const seen = new Set();
  const steps = input.steps.map(step => {
    if (seen.has(step.stepId)) throw Error("S185_DUPLICATE_STEP");
    seen.add(step.stepId);
    const reviewRequired = step.intent === "request-human-review" || step.intent === "propose-external-effect";
    const blockers = [];
    if (step.evidenceRef === null) blockers.push("step-evidence-missing");
    if (reviewRequired && !step.decision) blockers.push("decision-reference-missing");
    if (step.decision) {
      if (step.decision.proposalSha256 !== input.proposalSha256) blockers.push("stale-decision-reference");
      if (step.decision.reviewerRole === step.ownerRole) blockers.push("reviewer-conflicts-with-owner");
    }
    return { ...step, reviewRequired, blockers };
  });
  return {
    scope: "synthetic-automation-governance-draft", proposalSha256: input.proposalSha256, steps, sources: input.sources,
    status: steps.some(step => step.blockers.length) ? "needs-resolution" : "ready-for-human-review",
    humanDecisionRequired: true,
  };
}

module.exports = { outline };
