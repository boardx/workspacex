"use strict";

const { prepare: prepareSubledger } = require("./prepare-subledger.cjs");

function prepare({ journalEvidence, ...input }) {
  const draft = prepareSubledger(input);
  if (journalEvidence === null) return { ...draft, journalEvidence };

  const { projectId, period, state, source, findings, observedExceptions } = journalEvidence;
  if (projectId !== input.projectId || period !== input.period ||
      new Set(findings.map(row => row.entryId)).size !== findings.length) throw new Error("S084_JOURNAL_SCOPE_MISMATCH");
  if (findings.some(row => row.status !== "review-unverified" && row.reviewAnchor === null)) {
    throw new Error("S084_JOURNAL_INCONSISTENT");
  }
  const count = findings.filter(row => row.status === "issue-open" || row.status === "same-person").length;
  if (observedExceptions !== count || (state === "open-exceptions") !== (count > 0) ||
      (state === "evidence-ready" && (!findings.length || findings.some(row => row.status !== "no-issue-recorded")))) {
    throw new Error("S084_JOURNAL_INCONSISTENT");
  }
  const proposedAction = state === "evidence-ready" ? "review-evidence"
    : state === "open-exceptions" ? "resolve-open-exceptions" : "clarify-open-count";
  draft.checks = draft.checks.map(row => row.check === "journal-review" ? {
    ...row, state, proposedAction,
    currentEvidenceIds: [source.versionId], openExceptionCount: state === "evidence-ready" ? 0 : null,
  } : row);
  draft.riskFlags = draft.checks.filter(row => row.state !== "evidence-ready").map(({ check, state }) => ({ check, state }));
  const ready = draft.checks.length - draft.riskFlags.length;
  draft.validation = ready === draft.checks.length && draft.financeEvidence.reconciliationStatus === "pass" ? "ready-for-human-review" : "needs-evidence-or-resolution";
  draft.summary = draft.validation === "ready-for-human-review" ? "All four control evidence checks are ready for human review."
    : ready === draft.checks.length ? "Control evidence is ready for review. The separate PBC reconciliation still needs resolution."
      : `${ready} of 4 monthly close controls are ready for human review. Remaining controls need evidence or resolution.`;
  return { ...draft, journalEvidence };
}

module.exports = { prepare };
