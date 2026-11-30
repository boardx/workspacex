"use strict";

function scoreIce(input) {
  if (input.syntheticOnly !== true || !Array.isArray(input.candidates) ||
      input.candidates.length < 2 || input.candidates.length > 150) {
    throw new Error("Expected two to 150 synthetic candidates");
  }

  const seen = new Set();
  const result = { status: "proposed", scope: "ice-scoring-only", scores: [], unestimated: [] };
  for (const { candidateId, impact, confidence, ease } of input.candidates) {
    if (typeof candidateId !== "string" || !candidateId || candidateId.length > 80 || seen.has(candidateId)) {
      throw new Error("Expected unique candidate IDs");
    }
    seen.add(candidateId);

    const factors = ease === undefined ? [impact, confidence] : [impact, confidence, ease];
    if (factors.some(factor => !factor || !Number.isInteger(factor.value) ||
        factor.value < 1 || factor.value > 10 || !["estimate", "assumed"].includes(factor.source))) {
      throw new Error("Expected sourced integer ICE factors from 1 to 10");
    }
    if (ease === undefined) {
      result.unestimated.push(candidateId);
      continue;
    }

    const confidenceUsed = factors.some(factor => factor.source === "assumed")
      ? Math.min(confidence.value, 3)
      : confidence.value;
    result.scores.push({
      candidateId,
      confidenceUsed,
      score: { value: impact.value * confidenceUsed * ease.value, display: "band-only" },
    });
  }
  return result;
}

module.exports = { scoreIce };
