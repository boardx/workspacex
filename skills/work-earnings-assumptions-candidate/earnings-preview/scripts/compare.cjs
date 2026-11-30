"use strict";

function compare(input) {
  if (new Set(input.metrics.map(row => row.id)).size !== input.metrics.length) throw Error("Duplicate metric identifier");
  const checks = input.metrics.map(({ id, prior, scenario }) => {
    const result = (status, variance = null) => ({
      id, priorRef: prior?.ref ?? null, scenarioRef: scenario?.ref ?? null, status, variance,
    });
    if (prior === null || scenario === null) return result("needs-data");
    if (prior.unit !== scenario.unit || prior.basis !== scenario.basis) return result("basis-mismatch");
    return result("comparable", scenario.value - prior.value);
  });
  return { checks, humanReviewRequired: true };
}

module.exports = { compare };
