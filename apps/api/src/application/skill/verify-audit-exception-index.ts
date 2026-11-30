import { isDeepStrictEqual } from "node:util";
import { AuditExceptionIndexInput, AuditExceptionIndexOutput } from "@repo/contracts/audit-exception-index-candidate";
import type { z } from "zod";

export function matchesAuditExceptionIndex(rawInput: unknown, rawOutput: unknown): boolean {
  const input = AuditExceptionIndexInput.safeParse(rawInput);
  const output = AuditExceptionIndexOutput.safeParse(rawOutput);
  if (!input.success || !output.success || output.data.projectId !== input.data.projectId) return false;
  const value = input.data;
  const expected: z.infer<typeof AuditExceptionIndexOutput>["items"] = [];
  for (const { key, status } of value.reconciliationDraft.rows) {
    if (status === "matched") continue;
    const reason = {
      mismatch: "source-mismatch", unknown: "source-unknown",
      "missing-ledger": "ledger-missing", "missing-statement": "statement-missing",
    } as const;
    expected.push({ area: "reconciliation", subjectId: key, reason: reason[status], receipt: value.reconciliation });
  }
  for (const { cellId, status } of value.modelAuditDraft.checks) {
    if (status !== "match") expected.push({
      area: "model", subjectId: cellId, reason: status === "unknown" ? "formula-unknown" : status, receipt: value.modelAudit,
    });
  }
  for (const { criterionId, status } of value.documentReviewDraft.criteria) {
    if (status === "not-met") expected.push({
      area: "document", subjectId: criterionId, reason: "criterion-not-met", receipt: value.documentReview,
    });
  }
  for (const rule of value.financeLedgerDraft.uncoveredRuleFamilies) {
    expected.push({ area: "financial-scope", subjectId: rule, reason: "rule-uncovered", receipt: value.financeLedger });
  }
  return isDeepStrictEqual(output.data.items, expected);
}
