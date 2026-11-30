"use strict";

function bridge(input) {
  if (input.syntheticOnly !== true) throw new Error("S085_SYNTHETIC_INPUT_REQUIRED");
  const seen = new Set();
  const rows = input.rows.map(({ sku, actual, baseline }) => {
    if (seen.has(sku)) throw new Error("S085_DUPLICATE_SKU");
    seen.add(sku);

    const unknownInputs = Object.entries({ actual, baseline }).flatMap(([side, item]) =>
      ["unitPriceMinor", "units"].filter(field => item[field] === null).map(field => `${side}.${field}`));
    const revenue = item => item.unitPriceMinor === null || item.units === null ? null : item.unitPriceMinor * item.units;
    const actualMinor = revenue(actual);
    const baselineMinor = revenue(baseline);
    const complete = actualMinor !== null && baselineMinor !== null;
    return {
      sku,
      actualEvidence: actual.evidenceRef,
      baselineEvidence: baseline.evidenceRef,
      status: complete ? "reconciled" : "unknown",
      actualMinor,
      baselineMinor,
      deltaMinor: complete ? actualMinor - baselineMinor : null,
      priceEffectMinor: complete ? (actual.unitPriceMinor - baseline.unitPriceMinor) * actual.units : null,
      volumeEffectMinor: complete ? (actual.units - baseline.units) * baseline.unitPriceMinor : null,
      unknownInputs,
    };
  });
  return {
    scope: "price-volume-bridge-only",
    currency: input.currency, period: input.period, baselineKind: input.baselineKind,
    requiresReview: true, sources: input.sources, rows,
  };
}

module.exports = { bridge };
