"use strict";

function index(rows) {
  const byKey = new Map(rows.map(row => [row.key, row]));
  if (byKey.size !== rows.length) throw new Error("S083_DUPLICATE_KEY");
  return byKey;
}

function check(input) {
  if (input.syntheticOnly !== true) throw new Error("S083_SYNTHETIC_INPUT_REQUIRED");
  const ledger = index(input.ledger);
  const statement = index(input.statement);
  const keys = [...new Set([...ledger.keys(), ...statement.keys()])].sort();
  const rows = keys.map(key => {
    const left = ledger.get(key);
    const right = statement.get(key);
    const deltaMinorUnits = left?.minorUnits == null || right?.minorUnits == null
      ? null : left.minorUnits - right.minorUnits;
    const status = !left ? "missing-ledger" : !right ? "missing-statement"
      : deltaMinorUnits === null ? "unknown" : deltaMinorUnits === 0 ? "matched" : "mismatch";
    return { key, status, deltaMinorUnits, ledgerEvidence: left?.evidenceRef ?? null, statementEvidence: right?.evidenceRef ?? null };
  });
  return { scope: "exact-key-reconciliation", currency: input.currency, rows, requiresReview: true, sources: input.sources };
}

module.exports = { check };
