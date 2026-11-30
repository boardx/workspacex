"use strict";

function exactSource(expected, actual) {
  return expected.sourceId === actual.sourceId && expected.versionId === actual.versionId &&
    expected.sha256 === actual.sha256 && expected.anchor === actual.anchor;
}

function reviewClosingDocuments(input) {
  if (input.syntheticOnly !== true) throw new Error("S122_SYNTHETIC_INPUT_REQUIRED");
  const { scope, checklistSource, requirements, receipts } = input;
  const requiredIds = new Set(requirements.map(item => item.itemId));
  if (requiredIds.size !== requirements.length || new Set(receipts.map(item => item.receiptId)).size !== receipts.length ||
      !requirements.some(item => item.required)) throw new Error("S122_INVALID_CHECKLIST");
  if (receipts.some(receipt => receipt.projectId !== scope.projectId || receipt.handoffRef !== scope.handoffRef ||
      !requiredIds.has(receipt.itemId))) throw new Error("S122_SCOPE_OR_CHECKLIST_MISMATCH");

  const phases = [];
  let earlierHeld = false;
  for (const phase of ["records", "handoff"]) {
    const items = requirements.filter(item => item.phase === phase).map(item => {
      const matchingReceipts = [];
      const staleOrMismatchedReceiptIds = [];
      for (const receipt of receipts) {
        if (receipt.itemId !== item.itemId) continue;
        if (receipt.kind === item.recordKind && exactSource(item.expected, receipt.evidence)) matchingReceipts.push(receipt);
        else staleOrMismatchedReceiptIds.push(receipt.receiptId);
      }
      const statuses = new Set(matchingReceipts.map(receipt => receipt.status));
      const status = statuses.size === 0 ? "exact-record-missing" : statuses.size > 1 ? "conflicting-exact-records"
        : statuses.has("pending-review") ? "pending-review" : item.ownerRef === null ? "owner-unknown" : "exact-record-present";
      return { ...item, status, matchingReceipts, staleOrMismatchedReceiptIds };
    });
    if (!items.length) continue;
    const phaseHeld = items.some(item => item.required && item.status !== "exact-record-present");
    phases.push({ phase, items, status: earlierHeld ? "prior-phase-held" : phaseHeld ? "required-evidence-held" : "ready-for-document-review" });
    earlierHeld ||= phaseHeld;
  }

  return {
    summary: "Review the exact document coordinates, evidence gaps and handoff dependencies.",
    scope, checklistSource, phases,
    validation: "compared-records-against-the-versioned-checklist",
    assumptions: ["synthetic-document-evidence-only"], riskFlags: ["source-authority-unverified", "no-transaction-clearance"],
    recommendation: "review-document-evidence-and-dependencies", humanReviewRequired: true,
  };
}

module.exports = { reviewClosingDocuments };
