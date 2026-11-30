"use strict";

function prepare(input) {
  const sources = [input.reconciliationDraft.sources, input.modelAuditDraft.sources,
    input.documentReviewDraft.sources, input.financeLedgerDraft.sources];
  const receipts = [input.reconciliation, input.modelAudit, input.documentReview, input.financeLedger];
  if (sources.some(source => source.projectId !== input.projectId) ||
      new Set(receipts.map(receipt => receipt.trialRunId)).size !== receipts.length) {
    throw new Error("AUDIT_EVIDENCE_SCOPE_UNAVAILABLE");
  }

  const items = [];
  const add = (area, subjectId, reason, receipt) => items.push({ area, subjectId, reason, receipt });
  const reconciliationReasons = {
    mismatch: "source-mismatch", unknown: "source-unknown",
    "missing-ledger": "ledger-missing", "missing-statement": "statement-missing",
  };
  for (const row of input.reconciliationDraft.rows) {
    if (Object.hasOwn(reconciliationReasons, row.status)) {
      add("reconciliation", row.key, reconciliationReasons[row.status], input.reconciliation);
    }
  }
  for (const check of input.modelAuditDraft.checks) {
    if (check.status === "formula-mismatch") add("model", check.cellId, "formula-mismatch", input.modelAudit);
    if (check.status === "unknown") add("model", check.cellId, "formula-unknown", input.modelAudit);
  }
  for (const criterion of input.documentReviewDraft.criteria) {
    if (criterion.status === "not-met") add("document", criterion.criterionId, "criterion-not-met", input.documentReview);
  }
  for (const rule of input.financeLedgerDraft.uncoveredRuleFamilies) {
    add("financial-scope", rule, "rule-uncovered", input.financeLedger);
  }
  return { projectId: input.projectId, status: "pending-review", financeGate: "block", items };
}

module.exports = { prepare };
