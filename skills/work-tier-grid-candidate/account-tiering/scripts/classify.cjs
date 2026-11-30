"use strict";

function summarize(signals) {
  if (signals.reduce((weight, row) => weight + row.weight, 0) !== 10 ||
      signals.some(row => row.points !== null && row.points > row.weight)) {
    throw Error("Invalid axis weights or points");
  }
  const observed = signals.filter(row => row.points !== null);
  const availableWeight = observed.reduce((total, row) => total + row.weight, 0);
  if (availableWeight < 6) return { score: null, availableWeight };
  const points = observed.reduce((sum, row) => sum + row.points, 0);
  return { score: 10 * points / availableWeight, availableWeight };
}

function classify(input) {
  const fit = summarize(input.fit);
  const engagement = summarize(input.engagement);
  if (input.hardDisqualification && fit.score !== null) fit.score = Math.min(fit.score, 5);
  let tier = "unscorable";
  if (fit.score !== null && engagement.score !== null) {
    if (fit.score >= 6) tier = engagement.score >= 6 ? "A" : "B";
    else tier = engagement.score >= 6 ? "C" : "deprioritize";
  }
  return { fit, engagement, tier, humanReviewRequired: true };
}

module.exports = { classify };
