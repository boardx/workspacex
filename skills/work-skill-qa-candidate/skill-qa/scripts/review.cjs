"use strict";

const subjectKeys = ["stableId", "version", "contentSha256", "suiteSha256", "fixturesSha256", "graderVersion"];
const requiredCoverage = ["normal-input", "invalid-input", "missing-input"];

function reviewSkillQa(input) {
  if (input.syntheticOnly !== true) throw new Error("S183_SYNTHETIC_INPUT_REQUIRED");
  const { scope, subject, cases, receipts } = input;
  const caseIds = new Set(cases.map(item => item.caseId));
  const receiptByCase = new Map(receipts.map(item => [item.caseId, item]));
  if (caseIds.size !== cases.length || receiptByCase.size !== receipts.length) {
    throw new Error("S183_DUPLICATE_CASE_OR_RECEIPT");
  }
  if (cases.some(item => (item.kind === "normal-input" && item.expected !== "artifact-produced") ||
      (["invalid-input", "missing-input"].includes(item.kind) && item.expected === "artifact-produced"))) {
    throw new Error("S183_INCOMPATIBLE_EXPECTED_OUTCOME");
  }
  const missingCoverage = requiredCoverage.filter(kind => !cases.some(item => item.kind === kind));
  const unexpectedCaseIds = receipts.filter(item => !caseIds.has(item.caseId)).map(item => item.caseId);
  const caseResults = cases.map(test => {
    const receipt = receiptByCase.get(test.caseId);
    const base = { caseId: test.caseId, expected: test.expected, observed: null, evidence: receipt?.evidence ?? null };
    if (!receipt) return { ...base, status: "missing-receipt" };
    if (receipt.inputSha256 !== test.inputSha256 || subjectKeys.some(key => receipt.subject[key] !== subject[key])) {
      return { ...base, status: "mismatched-evidence" };
    }
    if (receipt.state !== "completed") return { ...base, status: receipt.state };
    return { ...base, observed: receipt.observed, status: receipt.observed === test.expected ? "matched" : "unexpected-outcome" };
  });
  const ready = !missingCoverage.length && !unexpectedCaseIds.length && caseResults.every(item => item.status === "matched");

  return {
    summary: ready ? "All declared development evidence matches the planned cases." : "Resolve development evidence gaps before review.",
    scope, subject, status: ready ? "review-ready" : "blocked", caseResults, unexpectedCaseIds, missingCoverage,
    recommendation: ready ? "submit-development-evidence-for-review" : "resolve-evidence-gaps",
    assumptions: ["synthetic-receipts-only"], validation: "compared-declared-evidence",
    riskFlags: ["receipt-authority-unverified"], humanReviewRequired: true,
  };
}

module.exports = { reviewSkillQa };
