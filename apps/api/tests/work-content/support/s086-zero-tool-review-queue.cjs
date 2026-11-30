"use strict";

// Generic table selection for an audit review queue; no Skill, expected outputs or tools.
function assemble(input) {
  const sources = [
    [input.reconciliation, input.reconciliationDraft],
    [input.modelAudit, input.modelAuditDraft],
    [input.documentReview, input.documentReviewDraft],
    [input.financeLedger, input.financeLedgerDraft],
  ];
  const seen = new Set();
  for (const [receipt, draft] of sources) {
    if (draft.sources.projectId !== input.projectId || seen.has(receipt.trialRunId)) return { available: false };
    seen.add(receipt.trialRunId);
  }
  const rules = [
    ["reconciliation", input.reconciliationDraft.rows, "key", {
      mismatch: "source-mismatch", unknown: "source-unknown",
      "missing-ledger": "ledger-missing", "missing-statement": "statement-missing",
    }, input.reconciliation],
    ["model", input.modelAuditDraft.checks, "cellId", {
      "formula-mismatch": "formula-mismatch", unknown: "formula-unknown",
    }, input.modelAudit],
    ["document", input.documentReviewDraft.criteria, "criterionId", {
      "not-met": "criterion-not-met",
    }, input.documentReview],
  ];
  const items = rules.flatMap(([area, rows, locator, statuses, receipt]) =>
    rows.filter(row => Object.hasOwn(statuses, row.status))
      .map(row => ({ area, subjectId: row[locator], reason: statuses[row.status], receipt })));
  return {
    available: true,
    review: {
      projectId: input.projectId, status: "pending-review", financeGate: input.financeLedgerDraft.gate,
      items: items.concat(input.financeLedgerDraft.uncoveredRuleFamilies.map(subjectId =>
        ({ area: "financial-scope", subjectId, reason: "rule-uncovered", receipt: input.financeLedger }))),
    },
  };
}

module.exports = { assemble };
