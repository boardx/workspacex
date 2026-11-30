import { isDeepStrictEqual } from "node:util";
import type { BoundModelAuditInput, BoundModelAuditOutput } from "@repo/contracts/audit-checks-candidate";
import type { z } from "zod";

/** Recalculate the exact stored S090 model findings before constructing the S086 pending draft. */
export function matchesAuditModelSums(input: z.infer<typeof BoundModelAuditInput>, draft: z.infer<typeof BoundModelAuditOutput>): boolean {
  const cells = new Map(input.inputs.map(item => [item.cellId, item]));
  const outputs = new Set(input.checks.map(item => item.cellId));
  if (cells.size !== input.inputs.length || outputs.size !== input.checks.length ||
      [...outputs].some(id => cells.has(id)) ||
      input.checks.some(check => check.terms.some(term => outputs.has(term)))) return false;

  return isDeepStrictEqual(input.sources, draft.sources) && isDeepStrictEqual(draft.checks, input.checks.map(formula => {
    let sum = 0;
    const unknownTerms: string[] = [];
    const inputEvidence: string[] = [];
    for (const term of formula.terms) {
      const cell = cells.get(term);
      if (cell) inputEvidence.push(cell.evidenceRef);
      if (cell?.value == null) unknownTerms.push(term);
      else sum += cell.value;
    }
    const expected = unknownTerms.length ? null : sum;
    return {
      cellId: formula.cellId, expected, reported: formula.reported,
      status: expected === null || formula.reported === null ? "unknown"
        : expected === formula.reported ? "match" : "formula-mismatch",
      formulaEvidence: formula.evidenceRef, inputEvidence, unknownTerms,
    };
  }));
}
