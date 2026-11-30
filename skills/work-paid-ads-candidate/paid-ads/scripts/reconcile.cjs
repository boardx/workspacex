"use strict";

function reconcileCampaignEnvelope(input) {
  if (input.syntheticOnly !== true) throw new Error("S056_SYNTHETIC_INPUT_REQUIRED");
  const { scope, cap, reserve, allocations } = input;
  if (new Set(allocations.map(row => row.lineId)).size !== allocations.length) throw new Error("S056_DUPLICATE_BUDGET_LINE");
  if (reserve.currency !== cap.currency || allocations.some(row => row.currency !== cap.currency)) {
    throw new Error("S056_INCOMPATIBLE_CURRENCY");
  }

  const channelTotals = new Map();
  const unresolvedLineIds = [];
  const reserveUnknown = reserve.amountMinor === null;
  let knownLowerBoundMinor = reserve.amountMinor ?? 0;
  const lines = allocations.map(row => {
    const subtotalMinor = row.dailyMinor === null ? null : row.dailyMinor * row.plannedDays;
    const stats = channelTotals.get(row.channel) ?? { channel: row.channel, knownSubtotalMinor: 0, unresolvedLines: 0 };
    if (subtotalMinor === null) {
      unresolvedLineIds.push(row.lineId);
      stats.unresolvedLines++;
    } else {
      knownLowerBoundMinor += subtotalMinor;
      stats.knownSubtotalMinor += subtotalMinor;
    }
    channelTotals.set(row.channel, stats);
    return { ...row, subtotalMinor };
  });

  const complete = !reserveUnknown && unresolvedLineIds.length === 0;
  const knownExcessMinor = Math.max(0, knownLowerBoundMinor - cap.limitMinor);
  const state = knownExcessMinor > 0 ? "known-cap-exceeded"
    : complete ? "within-declared-cap-for-review" : "insufficient-budget-evidence";

  return {
    summary: "Review the synthetic campaign budget envelope and unresolved planned amounts.",
    scope, cap, reserve, allocations: lines, channelTotals: [...channelTotals.values()],
    reconciliation: {
      state, knownLowerBoundMinor, totalPlannedMinor: complete ? knownLowerBoundMinor : null,
      remainingMinor: complete && knownExcessMinor === 0 ? cap.limitMinor - knownLowerBoundMinor : null,
      knownExcessMinor,
    },
    unresolvedLineIds, reserveUnknown,
    assumptions: ["daily-plan-multiplied-by-declared-days"], validation: "matched-currencies-and-reconciled-declared-envelope",
    riskFlags: ["source-authority-unverified", "not-a-spending-authorization"],
    recommendation: "review-envelope-and-budget-evidence", humanReviewRequired: true,
  };
}

module.exports = { reconcileCampaignEnvelope };
