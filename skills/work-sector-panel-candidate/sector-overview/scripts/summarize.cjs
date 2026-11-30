"use strict";

function summarize(input) {
  if (new Set(input.segments.map(row => row.id)).size !== input.segments.length) throw Error("Duplicate segment identifier");
  let includedWeight = 0;
  let weightedSum = 0;
  const excluded = [];
  for (const row of input.segments) {
    if (row.period !== input.period) {
      excluded.push({ id: row.id, reason: "period-mismatch" });
    } else if (row.rateBps === null) {
      excluded.push({ id: row.id, reason: "unknown-rate" });
    } else {
      includedWeight += row.weight;
      weightedSum += row.rateBps * row.weight;
    }
  }
  return {
    period: input.period, includedWeight, weightedRateBps: includedWeight ? weightedSum / includedWeight : null,
    excluded, humanReviewRequired: true,
  };
}

module.exports = { summarize };
