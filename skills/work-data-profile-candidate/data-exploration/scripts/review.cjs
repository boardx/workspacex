"use strict";

function boundedCount(value) {
  return value > 0 && value < 10 ? null : value;
}

function profileSyntheticData(input) {
  if (input.syntheticOnly !== true) throw new Error("S157_SYNTHETIC_INPUT_REQUIRED");
  const { source, basis, rowCount, grainKeys, metrics } = input;
  if (grainKeys.length !== rowCount || metrics.some(metric => metric.values.length !== rowCount) ||
      new Set(metrics.map(metric => metric.name)).size !== metrics.length) {
    throw new Error("S157_MISALIGNED_PROFILE");
  }

  const knownKeys = grainKeys.filter(key => key !== null);
  const duplicateCount = knownKeys.length - new Set(knownKeys).size;
  let reason = "full-no-repeats";
  if (basis === "sample") reason = "sample-only";
  if (knownKeys.length !== rowCount) reason = "missing-key";
  if (duplicateCount > 0) reason = "duplicate-observed";
  const status = reason === "duplicate-observed" ? "refuted" : reason === "full-no-repeats" ? "verified" : "unverified";
  const grain = { status, reason, duplicateRowCount: boundedCount(duplicateCount) };

  const columns = metrics.map(metric => {
    const values = metric.values.filter(value => value !== null).sort((left, right) => left - right);
    if (values.length < 10) return { name: metric.name, basis, status: "suppressed-small-cell", numeric: null };
    const quantile = percentile => values[Math.ceil(percentile * values.length / 100) - 1];
    return {
      name: metric.name, basis, status: "profiled",
      numeric: {
        missingCount: boundedCount(rowCount - values.length),
        zeroCount: boundedCount(values.filter(value => value === 0).length),
        negativeCount: boundedCount(values.filter(value => value < 0).length),
        p1: quantile(1), p5: quantile(5), p25: quantile(25), p50: quantile(50),
        p75: quantile(75), p95: quantile(95), p99: quantile(99),
      },
    };
  });
  return {
    summary: "Review bounded numeric distributions and the observed grain of this synthetic dataset.",
    source, basis, rowCount, grain, columns,
    validation: "checked-row-alignment-grain-and-bounded-metrics",
    assumptions: ["synthetic-numeric-snapshot-only"], riskFlags: ["exploratory-descriptive-only"],
    recommendation: "review-missingness-and-grain-before-aggregation", humanReviewRequired: true,
  };
}

module.exports = { profileSyntheticData };
