"use strict";

const { checklist } = require("./checklist.cjs");

const actions = {
  "evidence-ready": "review-evidence",
  unknown: "clarify-open-count",
  "open-exceptions": "resolve-open-exceptions",
};

function prepare({ projectId, period, financeEvidence, bankEvidence }) {
  const output = checklist({ syntheticOnly: true, period, evidence: [] });
  if (bankEvidence !== null) {
    const { bank, ledger } = bankEvidence.sourceRefs;
    if (bankEvidence.period !== period || bankEvidence.projectId !== projectId ||
        bank.artifactId === ledger.artifactId || bank.versionId === ledger.versionId) {
      throw new Error("S084_BANK_EVIDENCE_SCOPE_MISMATCH");
    }
    if ((bankEvidence.state === "evidence-ready" && bankEvidence.deltaMinor !== "0") ||
        (bankEvidence.state === "unknown" && bankEvidence.deltaMinor !== null && bankEvidence.deltaMinor !== "0")) {
      throw new Error("S084_BANK_EVIDENCE_INCONSISTENT");
    }
    const state = bankEvidence.state;
    output.checks = output.checks.map(row => row.check === "bank-reconciliation" ? {
      ...row,
      state,
      currentEvidenceIds: [bank.versionId, ledger.versionId],
      openExceptionCount: state === "evidence-ready" ? 0 : null,
      proposedAction: actions[state],
    } : row);
    output.riskFlags = output.checks
      .filter(row => row.state !== "evidence-ready").map(({ check, state }) => ({ check, state }));
    output.summary = state === "evidence-ready"
      ? "Bank evidence is ready for review. Three independent controls still need evidence."
      : "Bank evidence needs reconciliation or clarification. Three independent controls still need evidence.";
  }
  return { ...output, financeEvidence, bankEvidence };
}

module.exports = { prepare };
