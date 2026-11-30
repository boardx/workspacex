"use strict";

function classify(input) {
  if (input.syntheticOnly !== true || new Set(input.changes.map(item => item.changeId)).size !== input.changes.length) {
    throw new Error("INPUT_INVALID");
  }
  const tierChangeIds = input.changes.filter(item => item.userFacing).map(item => item.changeId);
  const excludedInternalChangeIds = input.changes.filter(item => !item.userFacing).map(item => item.changeId);
  const { reach, monetization, migration, regulatory } = input.dimensions;
  const total = reach + monetization + migration + regulatory;
  if (!tierChangeIds.length && total !== 0) throw new Error("LAUNCH_TIER_WITHOUT_USER_FACING_CHANGE");
  const tier = total >= 9 ? 1 : total >= 6 ? 2 : total >= 3 ? 3 : 4;
  return {
    mode: "synthetic-tier-review",
    launchLabel: input.launchLabel,
    tier,
    tierTrace: { reach, monetization, migration, regulatory, total },
    tierChangeIds,
    excludedInternalChangeIds,
    unresolvedHighTierGates: tier <= 2
      ? ["G-POSITIONING", "G-SUPPORT", "G-ROLLBACK"].map(gateId => ({ gateId, status: "blocked" }))
      : [],
    readiness: "not-evaluated",
  };
}

module.exports = { classify };
