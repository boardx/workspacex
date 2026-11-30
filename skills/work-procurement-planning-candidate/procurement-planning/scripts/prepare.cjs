"use strict";

const byDayAndId = (left, right) => left.day - right.day || (left.id < right.id ? -1 : 1);

function mapUnique(rows, idKey) {
  const result = new Map(rows.map(row => [row[idKey], row]));
  if (result.size !== rows.length) throw new Error("S152_DUPLICATE_ID");
  return result;
}

function prepareProcurement(input) {
  if (input.syntheticOnly !== true) throw new Error("S152_SYNTHETIC_INPUT_REQUIRED");
  const { scope, sources, needs, commitments, policy } = input;
  mapUnique(needs, "needId");
  mapUnique(commitments, "commitmentId");
  const policyBySku = mapUnique(policy, "sku");

  const units = new Map();
  for (const row of [...needs, ...commitments, ...policy]) {
    const previousUnit = units.get(row.sku);
    if (previousUnit !== undefined && previousUnit !== row.unit) throw new Error("S152_UNIT_MISMATCH");
    units.set(row.sku, row.unit);
  }

  const confirmed = commitments.filter(row => row.state === "committed")
    .map(row => ({ ...row, id: row.commitmentId, day: row.availableOn, available: row.quantity })).sort(byDayAndId);
  const ordered = needs.map(row => ({ row, id: row.needId, day: row.neededBy })).sort(byDayAndId);
  const unresolvedSku = new Set();
  const lines = ordered.map(({ row }) => {
    const { sku, neededBy, quantity } = row;
    const unknowns = [];
    if (quantity === null) unknowns.push("need-quantity-unknown");
    if (quantity !== 0 && unresolvedSku.has(sku)) unknowns.push("earlier-need-unresolved");
    if (quantity === null) unresolvedSku.add(sku);

    const allocations = [];
    let remaining = unknowns.length ? null : quantity;
    if (remaining !== null) {
      for (const supply of confirmed) {
        if (remaining === 0) break;
        if (supply.sku !== sku || supply.day > neededBy || supply.available === 0) continue;
        const used = Math.min(remaining, supply.available);
        allocations.push({ commitmentId: supply.commitmentId, quantity: used });
        supply.available -= used;
        remaining -= used;
      }
    }
    if (remaining !== null && remaining > 0 && input.commitmentCoverage === "unknown") {
      remaining = null;
      unknowns.push("commitment-coverage-unknown");
    }
    const lead = policyBySku.get(sku)?.reviewLeadDays ?? null;
    if (remaining !== null && remaining > 0 && lead === null) unknowns.push("lead-time-unknown");
    return {
      ...row, allocations, uncoveredQuantity: remaining,
      reviewByDay: remaining !== null && remaining > 0 && lead !== null ? neededBy - lead : null,
      finding: remaining === null ? "insufficient-evidence" : remaining === 0 ? "covered-by-commitments" : "uncovered-for-review",
      unknowns,
    };
  });

  return {
    summary: "Review the net needs, committed coverage and unresolved procurement evidence.",
    scope, sources, lines,
    excludedProposedCommitmentIds: commitments.filter(row => row.state === "proposed").map(row => row.commitmentId),
    assumptions: ["need-quantity-already-net-of-stock", "allocate-earliest-due-first"],
    validation: "matched-sku-and-unit-before-allocation",
    riskFlags: ["source-authority-unverified"],
    recommendedAction: "review-evidence-and-uncovered-needs",
    humanReviewRequired: true,
  };
}

module.exports = { prepareProcurement };
