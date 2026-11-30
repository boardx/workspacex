"use strict";

const within = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const fail = error => ({ ok: false, error });

function draftQuote(input) {
  if (input?.compatibility !== "S036-synthetic-quote-v1" || input.syntheticOnly !== true || input.mode !== "new-deal" ||
      !["USD", "CNY"].includes(input.currency) || !input.catalog?.sourceRef ||
      !Array.isArray(input.catalog.lines) || !within(input.catalog.lines.length, 1, 100) ||
      !Array.isArray(input.requestedLines) || !within(input.requestedLines.length, 1, 50)) return fail("QUOTE_INPUT_INVALID");
  const policy = input.discountPolicy;
  if (!policy) return fail("QUOTE_POLICY_REQUIRED");
  const { managerMaxBps, dealDeskMaxBps, financeExecMaxBps } = policy;
  if (!policy.sourceRef || !within(managerMaxBps, 0, 10_000) ||
      !within(dealDeskMaxBps, managerMaxBps, 10_000) || !within(financeExecMaxBps, dealDeskMaxBps, 10_000)) {
    return fail("QUOTE_INPUT_INVALID");
  }

  const catalog = new Map(input.catalog.lines.map(line => [line.sku, line]));
  if (catalog.size !== input.catalog.lines.length ||
      new Set(input.requestedLines.map(line => line.sku)).size !== input.requestedLines.length) return fail("QUOTE_INPUT_INVALID");
  const lines = [];
  for (const request of input.requestedLines) {
    const list = catalog.get(request.sku);
    if (!list) return fail("QUOTE_UNKNOWN_SKU");
    if (list.currency !== input.currency || list.taxBasis !== "exclusive") return fail("QUOTE_INCOMPATIBLE_BASIS");
    const netUnitMinor = request.requestedNetUnitMinor ?? list.listUnitMinor;
    if (!within(list.listUnitMinor, 1, 100_000_000) || !within(netUnitMinor, 0, list.listUnitMinor) ||
        !within(request.quantity, 1, 10_000)) return fail("QUOTE_INPUT_INVALID");
    const discountScaled = (list.listUnitMinor - netUnitMinor) * 10_000;
    let requiredApproval = "out-of-policy";
    if (discountScaled === 0) requiredApproval = "none";
    else if (discountScaled <= list.listUnitMinor * managerMaxBps) requiredApproval = "manager";
    else if (discountScaled <= list.listUnitMinor * dealDeskMaxBps) requiredApproval = "deal-desk";
    else if (discountScaled <= list.listUnitMinor * financeExecMaxBps) requiredApproval = "finance-exec";
    lines.push({ sku: request.sku, quantity: request.quantity, listUnitMinor: list.listUnitMinor, netUnitMinor,
      lineSubtotalExTaxMinor: request.quantity * netUnitMinor, requiredApproval });
  }

  return {
    ok: true, status: "internal-draft", currency: input.currency, catalogRef: input.catalog.sourceRef, policyRef: policy.sourceRef, lines,
    subtotalExTaxMinor: lines.reduce((sum, line) => sum + line.lineSubtotalExTaxMinor, 0),
    taxAmount: "not-computed", readiness: lines.some(line => line.requiredApproval === "out-of-policy") ? "blocked-by-policy" : "human-review-required",
  };
}

module.exports = { draftQuote };
