"use strict";

function sum(values) {
  return values.includes(null) ? null : values.reduce((total, value) => total + value, 0);
}

function compare(id, expected, reported) {
  const difference = expected === null || reported === null ? null : reported - expected;
  const state = difference === null ? "missing" : difference === 0 ? "matches" : "differs";
  return { id, expected, reported, difference, state };
}

function reconcile(input) {
  const checks = [
    compare("cash-roll-forward", sum([input.openingCash, input.operatingCashFlow, input.investingCashFlow, input.financingCashFlow]), input.closingCash),
    compare("profit-link", input.incomeStatementProfit, input.equityStatementProfit),
    compare("balance-sheet", sum([input.totalLiabilities, input.totalEquity]), input.totalAssets),
  ];
  let status = "balanced";
  if (checks.some(check => check.state === "missing")) status = "incomplete";
  if (checks.some(check => check.state === "differs")) status = "needs-review";
  return { scope: "statement-reconciliation-draft", status, checks, humanReviewRequired: true };
}

module.exports = { reconcile };
