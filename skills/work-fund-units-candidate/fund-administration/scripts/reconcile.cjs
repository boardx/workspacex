"use strict";

function reconcile(input) {
  if (new Set(input.movements.map(row => row.id)).size !== input.movements.length) throw Error("Duplicate movement identity");
  const missingMovementIds = input.movements.filter(row => row.units === null || row.evidenceRef === null).map(row => row.id);
  let expectedClosingUnits = null;
  if (input.openingUnits !== null && missingMovementIds.length === 0) {
    expectedClosingUnits = input.movements.reduce((total, entry) =>
      total + (entry.kind === "issued" ? entry.units : -entry.units), input.openingUnits);
  }
  const deltaUnits = input.closingUnits === null || expectedClosingUnits === null ? null : input.closingUnits - expectedClosingUnits;
  let status = "incomplete";
  if (deltaUnits !== null) status = deltaUnits === 0 ? "matched" : "discrepancy";
  if (expectedClosingUnits !== null && expectedClosingUnits < 0) status = "invalid-negative-balance";
  return { period: input.period, reportedClosingUnits: input.closingUnits, expectedClosingUnits, deltaUnits,
    missingMovementIds, status, humanReviewRequired: true };
}

module.exports = { reconcile };
