"use strict";

const unsignedMoney = /^(?:0|[1-9][0-9]{0,17})$/;
function money(value) {
  if (value === null) return null;
  if (typeof value !== "string" || !unsignedMoney.test(value)) throw new Error("S080_INVALID_AMOUNT");
  return BigInt(value);
}

function assess(cap, allocations) {
  const missingAllocationIds = [];
  let knownSubtotal = 0n;
  for (const { allocationId, minorUnits } of allocations) {
    const amount = money(minorUnits);
    if (amount === null) missingAllocationIds.push(allocationId);
    else knownSubtotal += amount;
  }
  const ceiling = money(cap.minorUnits);
  const knownOverage = ceiling !== null && knownSubtotal > ceiling ? knownSubtotal - ceiling : null;
  const complete = !missingAllocationIds.length;
  const state = knownOverage !== null ? "over-cap" : ceiling === null || !complete ? "unverifiable" : "within-cap";
  return {
    state, cap, knownSubtotalMinorUnits: knownSubtotal.toString(),
    finalTotalMinorUnits: complete ? knownSubtotal.toString() : null,
    knownOverageMinorUnits: knownOverage?.toString() ?? null,
    missingAllocationIds,
  };
}

function plan(input) {
  if (input.syntheticOnly !== true) throw new Error("S080_SYNTHETIC_INPUT_REQUIRED");
  const allocationsByCenter = new Map();
  for (const { centerId } of input.centers) {
    if (allocationsByCenter.has(centerId)) throw new Error("S080_DUPLICATE_CENTER");
    allocationsByCenter.set(centerId, []);
  }
  const seen = new Set();
  for (const allocation of input.allocations) {
    const bucket = allocationsByCenter.get(allocation.centerId);
    if (!bucket) throw new Error("S080_UNKNOWN_CENTER");
    if (seen.has(allocation.allocationId)) throw new Error("S080_DUPLICATE_ALLOCATION");
    seen.add(allocation.allocationId);
    bucket.push(allocation);
  }
  const overall = assess(input.planCap, input.allocations);
  const centers = input.centers.map(({ centerId, cap }) => {
    const allocations = allocationsByCenter.get(centerId);
    return { centerId, allocations, ...assess(cap, allocations) };
  });
  const ready = overall.state === "within-cap" && centers.every(center => center.state === "within-cap");
  return {
    scope: "synthetic-budget-allocation-draft", month: input.month, currency: input.currency,
    plan: overall, centers, sources: input.sources, validation: ready ? "ready-for-review" : "needs-resolution", requiresHumanReview: true,
  };
}

module.exports = { plan };
