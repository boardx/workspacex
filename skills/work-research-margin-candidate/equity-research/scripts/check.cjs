"use strict";

function check(input) {
  if (new Set(input.samples.map(row => row.id)).size !== input.samples.length) throw Error("Duplicate sample identifier");
  const samples = input.samples.map(({ id, revenue, operatingIncome }) => {
    const result = (status, marginBps = null) => ({
      id, revenueRef: revenue?.ref ?? null, operatingIncomeRef: operatingIncome?.ref ?? null, status, marginBps,
    });
    if (revenue === null || operatingIncome === null) return result("missing-data");
    if (revenue.period !== operatingIncome.period || revenue.unit !== operatingIncome.unit) return result("basis-mismatch");
    if (revenue.amount <= 0) return result("invalid-revenue");
    return result("calculated", operatingIncome.amount * 10_000 / revenue.amount);
  });
  return { samples, humanReviewRequired: true };
}

module.exports = { check };
