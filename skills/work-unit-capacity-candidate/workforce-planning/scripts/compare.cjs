"use strict";

function compare(input) {
  if (new Set(input.groups.map(row => JSON.stringify([row.unit, row.period]))).size !== input.groups.length) {
    throw Error("Duplicate unit and period");
  }
  const groups = input.groups.map(({ unit, period, demandMinutes, staffedMinutes, committedMinutes }) => {
    const result = (status, netMinutes = null, balanceMinutes = null) => ({ unit, period, status, netMinutes, balanceMinutes });
    if (staffedMinutes === null || committedMinutes === null) return result("unknown");
    if (committedMinutes > staffedMinutes) return result("inconsistent");
    const netMinutes = staffedMinutes - committedMinutes;
    if (demandMinutes === null) return result("unknown", netMinutes);
    const balance = netMinutes - demandMinutes;
    let status = "balanced";
    if (balance > 0) status = "headroom";
    if (balance < 0) status = "shortfall";
    return result(status, netMinutes, balance);
  });
  return { groups, humanReviewRequired: true };
}

module.exports = { compare };
