"use strict";

function millis(timestamp) {
  const value = Date.parse(timestamp);
  if (!Number.isFinite(value) || new Date(value).toISOString() !== timestamp) {
    throw new Error("S186_INVALID_UTC_TIMESTAMP");
  }
  return value;
}

function summarize(snapshot, from, to, seen) {
  const durations = [];
  for (const item of snapshot.deliveryItems) {
    if (seen.has(item.itemId)) throw new Error("S186_DUPLICATE_DELIVERY");
    seen.add(item.itemId);
    const deliveredAt = millis(item.deliveredAt);
    if (deliveredAt < from || deliveredAt >= to) throw new Error("S186_DELIVERY_OUTSIDE_WINDOW");

    if (item.startedAt !== null) {
      const startedAt = millis(item.startedAt);
      if (startedAt > deliveredAt) throw new Error("S186_NEGATIVE_CYCLE_TIME");
      durations.push(deliveredAt - startedAt);
    }
  }
  const observedDeliveries = snapshot.deliveryItems.length;
  const missingStartTimes = observedDeliveries - durations.length;
  const complete = snapshot.coverage === "complete";
  let medianCycleMs = null;
  if (complete && durations.length > 0 && missingStartTimes === 0) {
    durations.sort((a, b) => a - b);
    const middle = Math.floor(durations.length / 2);
    medianCycleMs = durations.length % 2 ? durations[middle] : (durations[middle - 1] + durations[middle]) / 2;
  }
  return {
    source: snapshot.source, populationRef: snapshot.populationRef, window: snapshot.window, coverage: snapshot.coverage, observedDeliveries,
    deliveries: complete ? observedDeliveries : null, timedDeliveries: durations.length, missingStartTimes, medianCycleMs,
  };
}

function measureEngineeringEffectiveness(input) {
  if (input.syntheticOnly !== true) throw new Error("S186_SYNTHETIC_INPUT_REQUIRED");
  const { scope, baseline, current } = input;
  if (baseline.populationRef !== scope.populationRef || current.populationRef !== scope.populationRef) {
    throw new Error("S186_POPULATION_MISMATCH");
  }
  if (baseline.source.sourceId === current.source.sourceId || baseline.source.sha256 === current.source.sha256) {
    throw new Error("S186_DISTINCT_SNAPSHOTS_REQUIRED");
  }
  const baselineFrom = millis(baseline.window.from);
  const baselineTo = millis(baseline.window.to);
  const currentFrom = millis(current.window.from);
  const currentTo = millis(current.window.to);
  if (baselineFrom >= baselineTo || currentFrom >= currentTo || baselineTo > currentFrom ||
      baselineTo - baselineFrom !== currentTo - currentFrom) throw new Error("S186_INCOMPARABLE_WINDOW");

  const seen = new Set();
  const first = summarize(baseline, baselineFrom, baselineTo, seen);
  const second = summarize(current, currentFrom, currentTo, seen);
  const deliveryDelta = first.deliveries === null || second.deliveries === null ? null : second.deliveries - first.deliveries;
  const medianCycleDeltaMs = first.medianCycleMs === null || second.medianCycleMs === null
    ? null : second.medianCycleMs - first.medianCycleMs;
  const unknowns = [];
  if (deliveryDelta === null) unknowns.push("delivery-coverage-not-established");
  if (medianCycleDeltaMs === null) unknowns.push("cycle-time-not-established");

  return {
    summary: unknowns.length ? "Some team-level flow measures could not be compared." : "Team-level flow measures are ready for review.",
    scope, baseline: first, current: second,
    comparison: { deliveryDelta, medianCycleDeltaMs, status: deliveryDelta === null ? "not-comparable"
      : medianCycleDeltaMs === null ? "partial-comparison" : "comparable" },
    unknowns, validation: "equal-duration-declared-team-population",
    riskFlags: ["source-authority-unverified", "no-productivity-attribution"],
    assumptions: ["synthetic-team-snapshots-only"],
    recommendation: unknowns.length ? "resolve-source-gaps" : "review-team-flow-metrics",
    humanReviewRequired: true,
  };
}

module.exports = { measureEngineeringEffectiveness };
