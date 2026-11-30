"use strict";

function validAmount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function screen(input) {
  const { budget, options } = input;
  if (input.syntheticOnly !== true || input.mode !== "evidence-backed" ||
      !budget?.constraintId || budget.source !== "input" ||
      !["CNY", "USD"].includes(budget.currency) || !validAmount(budget.maxMinorUnits) ||
      !Array.isArray(options) || options.length < 2 || options.length > 20) {
    throw new Error("Expected a synthetic evidence-backed budget constraint");
  }

  const seen = new Set();
  const survivors = [];
  const screenedOut = [];
  const openQuestions = [];
  for (const { optionId, estimate } of options) {
    if (!optionId || seen.has(optionId)) throw new Error("Expected unique option IDs");
    seen.add(optionId);
    if (estimate && (!estimate.claimRef || !validAmount(estimate.minorUnits) ||
        !["CNY", "USD"].includes(estimate.currency))) {
      throw new Error("Invalid budget estimate");
    }
    if (!estimate || estimate.currency !== budget.currency) {
      survivors.push({ optionId, constraintSatisfied: "unknown", claimRef: estimate?.claimRef ?? null });
      openQuestions.push(`Provide a ${budget.currency} cost estimate for ${optionId}.`);
    } else if (estimate.minorUnits > budget.maxMinorUnits) {
      screenedOut.push({
        optionId, reason: "violates-constraint", constraintId: budget.constraintId,
        claimRef: estimate.claimRef, minorUnits: estimate.minorUnits,
      });
    } else {
      survivors.push({ optionId, constraintSatisfied: true, claimRef: estimate.claimRef });
    }
  }

  if (!seen.has(input.baselineOptionId)) throw new Error("Baseline option must be present");
  if (!survivors.some(option => option.optionId === input.baselineOptionId)) {
    openQuestions.push("Provide a baseline that satisfies the budget constraint.");
  }
  if (survivors.length < 2 || survivors.length > 3) {
    openQuestions.push("Frame a comparison of two or three surviving options with the baseline.");
  }

  return {
    scope: "budget-screen-only",
    source: input.source,
    status: openQuestions.length ? "needs-framing" : "provisional-pending-risk",
    budget,
    survivors,
    screenedOut,
    openQuestions,
    riskHandoff: { pending: true },
  };
}

module.exports = { screen };
