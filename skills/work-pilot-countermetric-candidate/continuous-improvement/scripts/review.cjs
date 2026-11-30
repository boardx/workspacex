"use strict";

function compare(series) {
  const { observed, baseline, direction, sourceRef } = series;
  const directionalDelta = observed === null || baseline === null ? null
    : direction === "higher-better" ? observed - baseline : baseline - observed;
  return { sourceRef, directionalDelta };
}

function review(input) {
  const primary = compare(input.primary);
  const counter = input.counter === null ? null : compare(input.counter);
  let observation = "insufficient-data";
  let meetsStandardizeIf = "cannot-assess";
  if (counter && counter.directionalDelta !== null && primary.directionalDelta !== null) {
    meetsStandardizeIf = false;
    if (counter.directionalDelta < 0) observation = "counter-metric-worse";
    else if (primary.directionalDelta <= 0) observation = "primary-not-improved";
    else {
      observation = "review-checks-met";
      meetsStandardizeIf = "cannot-assess";
    }
  }
  return { pilotId: input.pilotId, primary, counter, observation, meetsStandardizeIf, humanDecisionRequired: true };
}

module.exports = { review };
