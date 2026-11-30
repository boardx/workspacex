"use strict";

const confidenceWeights = { confirmed: 3, provisional: 2, low: 1 };

function plan(input) {
  const roots = new Set(input.rootCauseIds);
  if (roots.size !== input.rootCauseIds.length ||
      new Set(input.candidates.map(candidate => candidate.id)).size !== input.candidates.length) {
    throw Error("Duplicate pilot planning identity");
  }
  const availableSlots = Math.max(0, input.maxConcurrentPilots - input.activePilots);
  const held = [];
  const eligible = [];
  for (const candidate of input.candidates) {
    const { id, rootCauseId, disposition, impact, confidence, effort } = candidate;
    if (!roots.has(rootCauseId)) held.push({ id, reason: "ungrounded" });
    else if (disposition !== "accepted-fixture") held.push({ id, reason: "not-accepted" });
    else if (impact === null || confidence === null || effort === null) held.push({ id, reason: "missing-priority-input" });
    else eligible.push({ id, rootCauseId, numerator: impact * confidenceWeights[confidence], denominator: effort.hours, effortRef: effort.ref });
  }
  eligible.sort((left, right) => right.numerator * left.denominator - left.numerator * right.denominator);
  const ranked = eligible.map((candidate, index) => ({
    ...candidate, disposition: index < availableSlots ? "proposed-pilot" : "queued",
  }));
  return { availableSlots, ranked, held, humanDecisionRequired: true };
}

module.exports = { plan };
