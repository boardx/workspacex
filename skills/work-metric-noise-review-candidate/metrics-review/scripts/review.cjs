"use strict";

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function review(input) {
  const { current, alignedHistory, metricId, definitionVersion } = input;
  const observations = [current, ...alignedHistory];
  if (input.syntheticOnly !== true || new Set(observations.map(item => item.periodId)).size !== observations.length ||
      observations.some(item => item.numerator > item.denominator || item.shapeKey !== current.shapeKey)) {
    throw new Error("INPUT_INVALID");
  }
  const minimum = input.minDenominator ?? 200;
  const currentRate = current.denominator === 0 ? null : current.numerator / current.denominator;
  const preview = { mode: "synthetic-rate-noise-review", metricId, currentRate,
    verdict: "caller-declared", confidence: "low", historyUsed: [], noiseBand: null, cause: "not-assessed" };

  if (!definitionVersion) return { ...preview, verdict: "untrusted", reason: "no-definition", movement: "not-evaluated" };
  if (observations.some(observation => observation.definitionVersion !== definitionVersion)) {
    return { ...preview, verdict: "incomparable", reason: "definition-changed", movement: "not-evaluated" };
  }
  if (current.denominator < minimum) return { ...preview, reason: "insufficient-sample", movement: "insufficient-sample" };
  const history = alignedHistory.filter(observation => observation.denominator >= minimum);
  const historyUsed = history.map(observation => observation.periodId);
  if (history.length < 6) return { ...preview, historyUsed, reason: "no-baseline", movement: "no-baseline" };

  const rates = history.map(observation => observation.numerator / observation.denominator);
  const center = median(rates);
  const mad = median(rates.map(value => Math.abs(value - center)));
  const width = (input.k ?? 3) * mad * 1.4826;
  const noiseBand = { center, mad, lower: center - width, upper: center + width };
  const movement = currentRate > noiseBand.upper ? "up" : currentRate < noiseBand.lower ? "down" : "flat";
  return { ...preview, historyUsed, noiseBand, movement, reason: movement === "flat" ? "within-band" : "outside-band" };
}

module.exports = { review };
