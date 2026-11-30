"use strict";

const { createHash } = require("node:crypto");

function scale(minor, basisPoints) {
  return minor * BigInt(basisPoints) / 10_000n;
}

function calculateMarketSize(input) {
  if (input.syntheticOnly !== true || input.marketKind !== "product-or-service") {
    throw new Error("S167_UNSUPPORTED_PROFILE");
  }
  const { marketDefinition, topDown, bottomUp, scenarios, tolerancePct, scopeDifferences } = input;
  for (const path of [topDown, bottomUp]) {
    if (new Set(path.map(row => row.coverageKey)).size !== path.length) throw new Error("S167_OVERLAPPING_COVERAGE");
  }
  if (new Set(scenarios.map(scenario => scenario.scenarioId)).size !== scenarios.length) {
    throw new Error("S167_DUPLICATE_SCENARIO");
  }

  const topSources = new Set(topDown.map(row => row.evidence.sourceId));
  const topDigests = new Set(topDown.map(row => row.evidence.sha256));
  if (bottomUp.some(row => topSources.has(row.evidence.sourceId) || topDigests.has(row.evidence.sha256))) {
    throw new Error("S167_METHODS_SHARE_SOURCE");
  }
  const rows = [...topDown, ...bottomUp];
  for (const row of rows) {
    if (row.basis.denominatorId !== marketDefinition.denominatorId) throw new Error("S167_DENOMINATOR_MISMATCH");
    if (["currency", "priceBasis", "taxBasis"].some(key => row.basis[key] !== marketDefinition[key])) {
      throw new Error("S167_INCOMPATIBLE_VALUE_BASIS");
    }
    if (row.evidence.asOfYear > marketDefinition.baseYear) throw new Error("S167_FUTURE_SOURCE");
  }
  if (topDown.some(row => row.valueBasis !== "end-customer-spend")) throw new Error("S167_ILLEGAL_SUM");

  const top = topDown.reduce((total, row) => total + BigInt(row.annualMinor), 0n);
  const bottom = bottomUp.reduce((total, segment) => total + scale(
    BigInt(segment.accounts) * BigInt(segment.annualUnitsPerAccount) * BigInt(segment.priceMinorPerUnit),
    segment.addressableBps,
  ), 0n);
  if (top + bottom === 0n) throw new Error("S167_NO_NONZERO_ESTIMATE");

  const difference = top >= bottom ? top - bottom : bottom - top;
  const total = top + bottom;
  const gap = difference * 20_000n;
  const reconciled = gap <= BigInt(tolerancePct * 100) * total;
  if (!reconciled && !scopeDifferences.some(reason => reason.trim())) {
    throw new Error("S167_SCOPE_DIFFERENCE_REQUIRED");
  }
  const bounds = top <= bottom ? [top, bottom] : [bottom, top];

  return {
    marketDefinition, verdict: "directional", topDownTamMinor: top.toString(), bottomUpTamMinor: bottom.toString(),
    reconciliation: {
      status: reconciled ? "reconciled" : "unreconciled",
      gapBasisPoints: Number((gap + total / 2n) / total), tolerancePct, scopeDifferences,
    },
    scenarios: scenarios.map(scenario => {
      const sam = bounds.map(tam => scale(tam, scenario.serviceableBps));
      const supported = scenario.comparableMaxShareBps !== null &&
        (scenario.attainableShareBps <= scenario.comparableMaxShareBps || Boolean(scenario.shareJustification?.trim()));
      return {
        scenarioId: scenario.scenarioId,
        samRangeMinor: sam.map(String),
        somRangeMinor: supported ? sam.map(value => scale(value, scenario.attainableShareBps).toString()) : null,
        horizonYears: scenario.horizonYears, notARevenueForecast: true,
        shareStatus: supported ? "declared-for-review" : "unsupported-share",
        constraintBasis: scenario.evidence,
      };
    }),
    sources: rows.map(row => row.evidence),
    staleSourceIds: [...new Set(rows.filter(row => marketDefinition.baseYear - row.evidence.asOfYear > 3)
      .map(row => row.evidence.sourceId))],
    calculatorInputSha256: createHash("sha256").update(JSON.stringify(input)).digest("hex"),
    sourceAuthorityVerified: false, humanReviewRequired: true,
  };
}

module.exports = { calculateMarketSize };
