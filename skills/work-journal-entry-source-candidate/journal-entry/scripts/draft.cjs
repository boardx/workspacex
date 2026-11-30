"use strict";

const unsignedMoney = /^(?:0|[1-9][0-9]{0,17})$/;

function draft(input) {
  if (input.syntheticOnly !== true) throw new Error("S082_SYNTHETIC_INPUT_REQUIRED");
  const seen = new Set();
  const totals = { debit: 0n, credit: 0n };
  const missing = [];
  let unresolvedAmounts = false;
  for (const line of input.lines) {
    if (seen.has(line.lineId)) throw new Error("S082_DUPLICATE_LINE");
    seen.add(line.lineId);
    if (line.side !== "debit" && line.side !== "credit") throw new Error("S082_INVALID_SIDE");
    const fields = [];
    if (line.accountCode === null) fields.push("accountCode");
    if (line.amountMinorUnits === null) {
      fields.push("amountMinorUnits");
      unresolvedAmounts = true;
    } else {
      if (typeof line.amountMinorUnits !== "string" || !unsignedMoney.test(line.amountMinorUnits)) {
        throw new Error("S082_INVALID_AMOUNT");
      }
      totals[line.side] += BigInt(line.amountMinorUnits);
    }
    if (fields.length) missing.push({ lineId: line.lineId, fields });
  }
  const delta = unresolvedAmounts ? null : totals.debit - totals.credit;
  let status;
  if (missing.length) status = "incomplete";
  else if (delta !== 0n) status = "unbalanced";
  else if (totals.debit === 0n) status = "no-positive-activity";
  else status = "balanced-draft";

  return {
    scope: "synthetic-journal-draft", period: input.period, currency: input.currency, lines: input.lines, status,
    knownDebitMinorUnits: totals.debit.toString(), knownCreditMinorUnits: totals.credit.toString(),
    deltaMinorUnits: delta?.toString() ?? null, missing, requiresHumanReview: true, posted: false, source: input.source,
  };
}

module.exports = { draft };
