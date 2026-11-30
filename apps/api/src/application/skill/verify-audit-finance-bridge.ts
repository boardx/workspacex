import { isDeepStrictEqual } from "node:util";
import type { FinanceLedgerInput, FinanceLedgerOutput } from "@repo/contracts/data-validation-finance";
import type { z } from "zod";

/** Recalculate the S158 bridge before S086 copies it into a pending-review draft. */
export function matchesAuditFinanceBridge(input: z.infer<typeof FinanceLedgerInput>, draft: z.infer<typeof FinanceLedgerOutput>): boolean {
  const amounts = (rows: z.infer<typeof FinanceLedgerInput>["pbc"]): Map<string, bigint> | null => {
    const byKey = new Map<string, bigint>();
    for (const row of rows) {
      const key = JSON.stringify(row.key);
      if (row.amountMinorUnits === null || byKey.has(key)) return null;
      byKey.set(key, BigInt(row.amountMinorUnits));
    }
    return byKey;
  };
  const pbc = amounts(input.pbc);
  const ledger = amounts(input.ledger);
  if (!pbc || !ledger) return draft.bridge === null && draft.reconciliationStatus === "unverifiable";

  let pbcTotal = 0n;
  let ledgerTotal = 0n;
  let pbcOnly = 0n;
  let ledgerOnly = 0n;
  let pairedDifference = 0n;
  let mismatch = false;
  for (const [key, amount] of pbc) {
    const paired = ledger.get(key);
    pbcTotal += amount;
    if (paired === undefined) pbcOnly += amount;
    else pairedDifference += amount - paired;
    mismatch ||= paired !== amount;
  }
  for (const [key, amount] of ledger) {
    ledgerTotal += amount;
    if (!pbc.has(key)) {
      ledgerOnly += amount;
      mismatch = true;
    }
  }
  return draft.reconciliationStatus === (mismatch ? "fail" : "pass") && isDeepStrictEqual(draft.bridge, {
    pbcTotal: String(pbcTotal),
    pbcOnly: String(pbcOnly),
    ledgerOnly: String(ledgerOnly),
    pairedDifference: String(pairedDifference),
    bridgedLedger: String(pbcTotal - pbcOnly + ledgerOnly - pairedDifference),
    ledgerTotal: String(ledgerTotal),
  });
}
