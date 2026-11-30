"use strict";

function evaluate(input) {
  if (new Set(input.channels.map(channel => channel.id)).size !== input.channels.length) {
    throw Error("Duplicate marketing channel");
  }

  const plannedSpendMinor = input.channels.reduce((total, channel) => total + channel.plannedSpendMinor, 0);
  const channels = input.channels.map(({ id, assumptionRef, plannedSpendMinor, projectedConversions }) => {
    const result = (status, costPerConversionMinor = null) => ({ id, assumptionRef, status, costPerConversionMinor });
    if (assumptionRef === null || projectedConversions === null) return result("missing-assumption");
    if (projectedConversions === 0) return result("no-projected-conversions");
    const aboveCeiling = plannedSpendMinor > input.efficiencyCeilingMinor * projectedConversions;
    return result(aboveCeiling ? "above-ceiling" : "within-ceiling", plannedSpendMinor / projectedConversions);
  });
  return { plannedSpendMinor, budgetRemainingMinor: input.budgetMinor - plannedSpendMinor, channels, humanReviewRequired: true };
}

module.exports = { evaluate };
