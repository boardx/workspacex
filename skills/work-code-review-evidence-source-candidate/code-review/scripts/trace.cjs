"use strict";

function trace(input) {
  if (input.syntheticOnly !== true) throw Error("S175_SYNTHETIC_DRAFT_REQUIRED");
  const ids = new Set(input.requiredChecks.map(check => check.checkId));
  if (ids.size !== input.requiredChecks.length) throw Error("S175_DUPLICATE_REQUIRED_CHECK");
  const receipts = new Map();
  const hashes = new Set();
  for (const receipt of input.receipts) {
    if (!ids.has(receipt.checkId)) throw Error("S175_UNKNOWN_CHECK_RECEIPT");
    if (receipts.has(receipt.checkId) || hashes.has(receipt.receiptSha256)) throw Error("S175_DUPLICATE_RECEIPT");
    receipts.set(receipt.checkId, receipt);
    hashes.add(receipt.receiptSha256);
  }
  const checks = input.requiredChecks.map(check => {
    const receipt = receipts.get(check.checkId) ?? null;
    const status = !receipt ? "missing-receipt" : receipt.revisionSha256 !== input.revisionSha256 ? "stale-revision" : receipt.outcome;
    return { ...check, status, receipt };
  });
  return {
    scope: "synthetic-functional-code-review-evidence", changeId: input.changeId, revisionSha256: input.revisionSha256,
    checks, sources: input.sources, reviewState: checks.every(check => check.status === "pass") ? "evidence-ready-for-review" : "needs-resolution",
    humanDecisionRequired: true,
  };
}

module.exports = { trace };
