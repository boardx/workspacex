"use strict";

function triage(input) {
  if (input.syntheticOnly !== true || input.scope !== "offline-functional-qa") throw Error("S176_FUNCTIONAL_DRAFT_REQUIRED");
  const seen = new Set();
  const observations = input.observations.map(item => {
    if (seen.has(item.checkId)) throw Error("S176_DUPLICATE_CHECK");
    seen.add(item.checkId);
    const gaps = [];
    if (item.baseline === "unknown" || item.baselineEvidence === null) gaps.push("baseline");
    if (item.candidate === "unknown" || item.candidateEvidence === null) gaps.push("candidate");
    let disposition = "evidence-missing";
    if (!gaps.length) {
      const baselineDiffers = item.baseline === "differs-from-expectation";
      const candidateDiffers = item.candidate === "differs-from-expectation";
      if (baselineDiffers && candidateDiffers) disposition = "both-differ";
      else if (baselineDiffers) disposition = "baseline-only-difference";
      else if (candidateDiffers) disposition = "candidate-only-difference";
      else disposition = "both-match";
    }
    return { ...item, disposition, gaps };
  });
  return {
    scope: "synthetic-functional-triage-draft", observations, sources: input.sources,
    validation: observations.some(row => row.gaps.length) ? "needs-evidence" : "observations-ready-for-review",
    cause: "not-determined", requiresHumanReview: true,
  };
}

module.exports = { triage };
