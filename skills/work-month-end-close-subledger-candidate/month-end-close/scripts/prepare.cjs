"use strict";

const { prepare: prepareCutoff } = require("./prepare-cutoff.cjs");

function prepare({ subledgerEvidence, ...input }) {
  const draft = prepareCutoff(input);
  if (subledgerEvidence === null) return { ...draft, subledgerEvidence };

  const { projectId, period, state, findings, observedDifferences, sourceRefs: { subledger, generalLedger } } = subledgerEvidence;
  if (projectId !== input.projectId || period !== input.period ||
      subledger.artifactId === generalLedger.artifactId || subledger.versionId === generalLedger.versionId ||
      new Set(findings.map(row => row.accountRef)).size !== findings.length) throw new Error("S084_SUBLEDGER_SCOPE_MISMATCH");
  for (const row of findings) {
    const left = row.subledgerAnchor !== null;
    const right = row.generalLedgerAnchor !== null;
    if ((!left && !right) || ((!left || !right) && row.deltaMinor !== null)) throw new Error("S084_SUBLEDGER_INCONSISTENT");
    const status = !left ? "missing-subledger" : !right ? "missing-general-ledger"
      : row.deltaMinor === null ? "unknown" : row.deltaMinor === "0" ? "matched" : "difference";
    if (row.status !== status) throw new Error("S084_SUBLEDGER_INCONSISTENT");
  }
  const actualDifferences = findings.filter(row => row.status === "difference").length;
  const actualState = actualDifferences ? "open-exceptions"
    : findings.length && findings.every(row => row.status === "matched") ? "evidence-ready" : "unknown";
  if (observedDifferences !== actualDifferences || state !== actualState) throw new Error("S084_SUBLEDGER_INCONSISTENT");

  const proposedAction = state === "evidence-ready" ? "review-evidence"
    : state === "open-exceptions" ? "resolve-open-exceptions" : "clarify-open-count";
  draft.checks = draft.checks.map(row => row.check === "subledger-tie-out" ? {
    ...row, state, proposedAction,
    currentEvidenceIds: [subledger.versionId, generalLedger.versionId], openExceptionCount: state === "evidence-ready" ? 0 : null,
  } : row);
  draft.riskFlags = draft.checks.filter(row => row.state !== "evidence-ready").map(({ check, state }) => ({ check, state }));
  const ready = draft.checks.length - draft.riskFlags.length;
  draft.summary = `${ready} of 4 monthly close controls are ready for human review. Remaining controls need evidence or resolution.`;
  return { ...draft, subledgerEvidence };
}

module.exports = { prepare };
