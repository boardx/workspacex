"use strict";

function component(hours, rate) {
  if (hours === 0) return 0;
  return hours === null || rate === null ? null : hours * rate;
}

function compare(input) {
  if (new Set(input.scenarios.map(row => row.id)).size !== input.scenarios.length) throw Error("Duplicate cost scenario");
  const scenarios = input.scenarios.map(row => {
    const regular = component(row.regularHours, row.regularRateMinor);
    const extra = component(row.extraHours, row.extraRateMinor);
    const laborMinor = regular === null || extra === null ? null : regular + extra;
    const totalMinor = laborMinor === null || row.fixedCostMinor === null ? null : laborMinor + row.fixedCostMinor;
    const deltaToLimitMinor = totalMinor === null ? null : totalMinor - input.costLimitMinor;
    let state = "incomplete";
    if (deltaToLimitMinor !== null) state = deltaToLimitMinor > 0 ? "above-limit" : "within-limit";
    return { id: row.id, laborMinor, totalMinor, deltaToLimitMinor, state };
  });
  return { scenarios, humanReviewRequired: true };
}

module.exports = { compare };
