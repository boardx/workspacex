import { isDeepStrictEqual } from "node:util";
import type { BoundReconciliationInput, BoundReconciliationOutput } from "@repo/contracts/audit-checks-candidate";
import type { z } from "zod";

/** Recalculate the S083 deltas and evidence anchors from the exact authorized snapshots. */
export function matchesAuditReconciliation(
  input: z.infer<typeof BoundReconciliationInput>,
  output: z.infer<typeof BoundReconciliationOutput>,
): boolean {
  const ledger = new Map(input.ledger.map(row => [row.key, row]));
  const statement = new Map(input.statement.map(row => [row.key, row]));
  if (ledger.size !== input.ledger.length || statement.size !== input.statement.length ||
      output.currency !== input.currency || !isDeepStrictEqual(output.sources, input.sources)) return false;

  const keys = [...new Set([...ledger.keys(), ...statement.keys()])].sort();
  return isDeepStrictEqual(output.rows, keys.map(key => {
    const left = ledger.get(key);
    const right = statement.get(key);
    const deltaMinorUnits = left?.minorUnits == null || right?.minorUnits == null ? null : left.minorUnits - right.minorUnits;
    const status = left === undefined ? "missing-ledger" : right === undefined ? "missing-statement"
      : deltaMinorUnits === null ? "unknown" : deltaMinorUnits === 0 ? "matched" : "mismatch";
    return {
      key, status, deltaMinorUnits,
      ledgerEvidence: left?.evidenceRef ?? null, statementEvidence: right?.evidenceRef ?? null,
    };
  }));
}
