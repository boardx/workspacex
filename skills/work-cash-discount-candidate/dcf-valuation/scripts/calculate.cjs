"use strict";

function calculate(input) {
  const sorted = [...input.periods].sort((left, right) => left.period - right.period);
  if (sorted.some((row, index) => row.period !== index + 1)) throw Error("Discount periods must be contiguous and distinct");
  const periods = sorted.map(({ period, cashFlowMinor, discountBps }) => {
    if (cashFlowMinor === null || discountBps === null) return { period, presentValueMinor: null };
    const rounded = Math.floor((Math.abs(cashFlowMinor) * discountBps + 5000) / 10000);
    return { period, presentValueMinor: rounded === 0 ? 0 : rounded * Math.sign(cashFlowMinor) };
  });
  const missingPeriods = periods.filter(row => row.presentValueMinor === null).map(row => row.period);
  const totalPresentValueMinor = missingPeriods.length ? null : periods.reduce((total, row) => total + row.presentValueMinor, 0);
  return { periods, totalPresentValueMinor, missingPeriods, humanReviewRequired: true };
}

module.exports = { calculate };
