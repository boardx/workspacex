"use strict";

const reasons = ["missing-pbc", "missing-ledger", "amount-mismatch", "missing-amount", "duplicate-key"];

function index(rows) {
  const entries = new Map();
  const duplicates = new Set();
  for (const row of rows) {
    const key = JSON.stringify(row.key);
    if (entries.has(key)) duplicates.add(key);
    entries.set(key, row);
  }
  return { entries, duplicates };
}

function reconcile(input) {
  const { pbc, ledger, ...context } = input;
  const left = index(pbc);
  const right = index(ledger);
  const keys = [...new Set([...left.entries.keys(), ...right.entries.keys()])].sort();
  const counts = new Map(reasons.map(reason => [reason, 0]));
  const samples = [];
  let pbcTotal = 0n;
  let ledgerTotal = 0n;
  let pbcOnly = 0n;
  let ledgerOnly = 0n;
  let pairedDifference = 0n;
  function record(key, reason, pbcMinorUnits, ledgerMinorUnits) {
    counts.set(reason, counts.get(reason) + 1);
    if (samples.length < 50) samples.push({ key: JSON.parse(key), reason, pbcMinorUnits, ledgerMinorUnits });
  }
  for (const key of keys) {
    const a = left.entries.get(key);
    const b = right.entries.get(key);
    if (left.duplicates.has(key) || right.duplicates.has(key)) {
      record(key, "duplicate-key", null, null);
      continue;
    }
    if (a?.amountMinorUnits === null || b?.amountMinorUnits === null) {
      record(key, "missing-amount", a?.amountMinorUnits ?? null, b?.amountMinorUnits ?? null);
      continue;
    }
    const pbcValue = BigInt(a?.amountMinorUnits ?? "0");
    const ledgerValue = BigInt(b?.amountMinorUnits ?? "0");
    pbcTotal += pbcValue;
    ledgerTotal += ledgerValue;
    if (!a) {
      ledgerOnly += ledgerValue;
      record(key, "missing-pbc", null, b.amountMinorUnits);
    } else if (!b) {
      pbcOnly += pbcValue;
      record(key, "missing-ledger", a.amountMinorUnits, null);
    } else if (pbcValue !== ledgerValue) {
      pairedDifference += pbcValue - ledgerValue;
      record(key, "amount-mismatch", a.amountMinorUnits, b.amountMinorUnits);
    }
  }

  const bridgedLedger = pbcTotal - pbcOnly + ledgerOnly - pairedDifference;
  const unverifiable = counts.get("duplicate-key") > 0 || counts.get("missing-amount") > 0;
  return {
    ...context,
    status: "pending-review",
    gate: "block",
    uncoveredRuleFamilies: ["double-entry", "account-mapping", "closed-period-integrity", "exchange-rate"],
    reconciliationStatus: unverifiable ? "unverifiable" : samples.length ? "fail" : "pass",
    snapshots: { pbc: pbc.length, ledger: ledger.length },
    counts: [...counts].map(([reason, count]) => ({ reason, count })),
    samples,
    bridge: unverifiable ? null : {
      pbcTotal: String(pbcTotal),
      pbcOnly: String(pbcOnly),
      ledgerOnly: String(ledgerOnly),
      pairedDifference: String(pairedDifference),
      bridgedLedger: String(bridgedLedger),
      ledgerTotal: String(ledgerTotal),
    },
  };
}

module.exports = { reconcile };
