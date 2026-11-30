"use strict";

function mapSeeds(input) {
  if (input.syntheticOnly !== true || new Set(input.seeds.map(seed => seed.id)).size !== input.seeds.length) {
    throw new Error("INPUT_INVALID");
  }
  const needs = input.seeds.filter(seed => seed.kind === "need");
  if (!needs.length) throw new Error("EVIDENCE_EMPTY");
  const needIds = new Set(needs.map(seed => seed.id));
  const solutions = input.seeds.filter(seed => seed.kind === "solution");
  if (solutions.some(seed => !needIds.has(seed.addressesNeedId))) throw new Error("INPUT_INVALID");

  return {
    mode: "assumption-seed-review",
    root: input.outcome
      ? { status: "anchored", source: "caller-outcome", outcome: input.outcome }
      : { status: "unanchored" },
    opportunities: needs.map(({ id, text }) => ({ id, text, origin: "assumption" })),
    solutions: solutions.map(({ id, text, addressesNeedId }) => ({
      id, text, addressesNeedId, origin: "reclassified-from-opportunity",
    })),
    decision: { status: "insufficient-evidence", proposedTarget: null },
    handoff: {},
  };
}

module.exports = { mapSeeds };
