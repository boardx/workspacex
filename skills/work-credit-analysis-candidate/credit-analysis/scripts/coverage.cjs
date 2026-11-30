"use strict";

const fields = ["cashAvailable", "principalDue", "interestDue"];
const overlays = { "en-US": "USD", "zh-CN": "CNY" };
const monthPattern = /^20[0-9]{2}-(0[1-9]|1[0-2])$/;
const validEvidence = (field, evidence) => evidence &&
  Number.isSafeInteger(evidence.amountMinor) && Math.abs(evidence.amountMinor) <= 1_000_000_000_000 &&
  (field === "cashAvailable" || evidence.amountMinor >= 0) &&
  typeof evidence.sourceRef === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(evidence.sourceRef) &&
  typeof evidence.month === "string" && monthPattern.test(evidence.month) && ["USD", "CNY"].includes(evidence.currency);

function coverage(input) {
  if (input?.compatibility !== "S093-synthetic-debt-coverage-v1" || input.syntheticOnly !== true ||
      input.mode !== "debt-service-coverage" || !Object.hasOwn(overlays, input.overlay) ||
      overlays[input.overlay] !== input.basis?.currency || !monthPattern.test(input.basis.month) ||
      fields.some(field => !Object.hasOwn(input, field) || (input[field] !== null && !validEvidence(field, input[field])))) {
    return { ok: false, error: "S093_INPUT_INVALID" };
  }

  const issues = [];
  const inputs = Object.fromEntries(fields.map(field => {
    const evidence = input[field];
    if (evidence === null) {
      issues.push({ field, reason: "missing" });
      return [field, null];
    }
    if (evidence.currency !== input.basis.currency || evidence.month !== input.basis.month) {
      issues.push({ field, reason: "basis-mismatch" });
      return [field, null];
    }
    return [field, evidence];
  }));
  const { cashAvailable, principalDue, interestDue } = inputs;
  const debtServiceMinor = principalDue && interestDue ? principalDue.amountMinor + interestDue.amountMinor : null;
  let result = { state: "not-computable", reason: "evidence-incomplete" };
  let reviewFlag = "insufficient-evidence";
  if (cashAvailable && debtServiceMinor !== null) {
    if (debtServiceMinor === 0) {
      result = { state: "not-computable", reason: "zero-debt-service" };
      reviewFlag = "zero-debt-service";
    } else {
      result = { state: "computed", ratio: cashAvailable.amountMinor / debtServiceMinor, formula: "cash-available/debt-service" };
      reviewFlag = cashAvailable.amountMinor < 0 ? "negative-cash-available"
        : cashAvailable.amountMinor < debtServiceMinor ? "possible-cash-shortfall" : "none";
    }
  }
  return { ok: true, status: "draft-review-required", basis: input.basis, inputs, debtServiceMinor, coverage: result, issues, reviewFlag };
}

module.exports = { coverage };
