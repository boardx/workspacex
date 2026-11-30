"use strict";

function gaps(input) {
  if (!input.claimIds.length || new Set(input.claimIds).size !== input.claimIds.length) {
    throw new Error("INVALID_GAP_INPUT");
  }
  return {
    scope: "synthetic-reviewed-evidence-gaps",
    upstream: input.upstream,
    findings: [],
    unansweredQuestions: input.claimIds.map(questionId => ({ questionId, why: "insufficient" })),
  };
}

module.exports = { gaps };
