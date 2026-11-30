"use strict";

function analyze(input) {
  if (input.syntheticOnly !== true || input.profile !== "process-deviation" ||
      input.baseline?.outcome !== "deviation" || !input.baseline.evidenceId || !input.processKey ||
      !Array.isArray(input.checks) || input.checks.length > 2) {
    throw new Error("Expected a synthetic process baseline with a recorded deviation");
  }

  const evidenceIds = new Set([input.baseline.evidenceId]);
  const checks = new Map();
  for (const { removed, observation } of input.checks) {
    if (!["occurrence", "escape"].includes(removed) || checks.has(removed) ||
        !["deviation", "no-deviation"].includes(observation?.outcome) ||
        !observation.evidenceId || evidenceIds.has(observation.evidenceId)) {
      throw new Error("Expected distinct checks and distinct evidence for each intervention");
    }
    checks.set(removed, observation);
    evidenceIds.add(observation.evidenceId);
  }

  const supportedChecks = [];
  const openQuestions = ["Can an independent reviewer verify matching conditions and the evidence sources?"];
  for (const removed of ["occurrence", "escape"]) {
    const observation = checks.get(removed);
    if (observation?.outcome === "no-deviation") {
      supportedChecks.push({ removed, evidenceId: observation.evidenceId });
    } else {
      openQuestions.push(removed === "escape"
        ? "At which detection point should the deviation have been caught?"
        : "Which controllable occurrence condition would prevent the deviation?");
    }
  }
  return {
    scope: "matched-counterfactual-preview",
    processKey: input.processKey,
    baselineEvidenceId: input.baseline.evidenceId,
    status: supportedChecks.length ? "provisional" : "inconclusive",
    supportedChecks,
    openQuestions,
  };
}

module.exports = { analyze };
