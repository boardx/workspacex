"use strict";

function projectItem(item, horizonDays) {
  const demandByDay = new Map(item.demand.map(row => [row.day, row.units]));
  if (demandByDay.size !== item.demand.length) throw new Error("S151_DUPLICATE_DEMAND_DAY");
  const receiptIds = new Set(item.receipts.map(row => row.receiptId));
  if (receiptIds.size !== item.receipts.length) throw new Error("S151_DUPLICATE_RECEIPT");
  if ([...item.demand, ...item.receipts].some(row => row.day > horizonDays)) throw new Error("S151_OUTSIDE_HORIZON");

  const openingAvailable = item.stock.onHand === null || item.stock.reserved === null
    ? null : item.stock.onHand - item.stock.reserved;
  let projectedClosing = openingAvailable;
  let firstUnknownDay = null;
  let firstKnownShortfallDay = null;
  const days = [];

  for (let day = 1; day <= horizonDays; day++) {
    const demand = demandByDay.get(day) ?? null;
    let confirmedReceipts = 0;
    let proposedReceiptsExcluded = 0;
    for (const receipt of item.receipts) {
      if (receipt.day !== day) continue;
      if (receipt.state === "confirmed") confirmedReceipts += receipt.units;
      else proposedReceiptsExcluded += receipt.units;
    }

    projectedClosing = projectedClosing === null || demand === null ? null : projectedClosing + confirmedReceipts - demand;
    if (projectedClosing === null && firstUnknownDay === null) firstUnknownDay = day;
    if (projectedClosing !== null && projectedClosing < 0 && firstKnownShortfallDay === null) firstKnownShortfallDay = day;
    days.push({ day, demand, confirmedReceipts, proposedReceiptsExcluded, projectedClosing });
  }
  const finding = firstKnownShortfallDay !== null ? "known-shortfall" :
    firstUnknownDay !== null ? "insufficient-evidence" : "covered-in-fixture";
  return {
    sku: item.sku, unit: item.unit, stockEvidence: item.stock.evidence, planEvidence: item.planEvidence,
    openingAvailable, days, firstKnownShortfallDay, firstUnknownDay, finding,
    proposedAction: firstKnownShortfallDay !== null ? "review-shortfall" :
      firstUnknownDay !== null ? "request-missing-stock-or-demand" : "review-coverage",
  };
}

function projectInventory(input) {
  if (input.syntheticOnly !== true) throw new Error("S151_SYNTHETIC_INPUT_REQUIRED");
  if (new Set(input.items.map(item => item.sku)).size !== input.items.length) throw new Error("S151_DUPLICATE_SKU");
  return {
    summary: "Review the stock coverage projection and its missing data or known shortfalls.",
    scope: input.scope, horizonDays: input.horizonDays,
    items: input.items.map(item => projectItem(item, input.horizonDays)),
    validation: "matched-sku-closed-day-bounds",
    assumptions: ["confirmed-arrival-before-same-day-demand"],
    riskFlags: ["source-authority-unverified", "forecast-is-declared"],
    humanReviewRequired: true,
  };
}

module.exports = { projectInventory };
