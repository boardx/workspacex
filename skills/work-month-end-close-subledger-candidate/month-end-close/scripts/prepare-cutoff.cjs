"use strict";

const { prepare: prepareBank } = require("./prepare-bank.cjs");

function prepare({ cutoffEvidence, ...input }) {
  const draft = prepareBank(input);
  if (cutoffEvidence === null) return { ...draft, cutoffEvidence };

  const { findings, observedExceptionCount, projectId, period, source, state } = cutoffEvidence;
  if (projectId !== input.projectId || period !== input.period ||
      new Set(findings.map(row => row.entryId)).size !== findings.length) {
    throw new Error("S084_CUTOFF_SCOPE_MISMATCH");
  }
  let actualCount = 0;
  let anyAligned = false;
  let anyUnknown = false;
  for (const row of findings) {
    const { servicePeriod, postingPeriod } = row;
    const status = servicePeriod === null || postingPeriod === null ? "unknown"
      : servicePeriod !== period && postingPeriod !== period ? "outside-period"
        : servicePeriod === postingPeriod ? "aligned" : "cutoff-difference";
    if (row.status !== status) throw new Error("S084_CUTOFF_INCONSISTENT");
    if (status === "cutoff-difference") actualCount++;
    if (status === "aligned") anyAligned = true;
    if (status === "unknown") anyUnknown = true;
  }
  if (observedExceptionCount !== actualCount || (state === "open-exceptions") !== (actualCount > 0) ||
      (state === "evidence-ready" && (!anyAligned || anyUnknown))) throw new Error("S084_CUTOFF_INCONSISTENT");

  const proposedAction = state === "evidence-ready" ? "review-evidence"
    : state === "open-exceptions" ? "resolve-open-exceptions" : "clarify-open-count";
  draft.checks = draft.checks.map(row => row.check === "cutoff-review" ? {
    ...row, state, proposedAction,
    currentEvidenceIds: [source.versionId], openExceptionCount: state === "evidence-ready" ? 0 : null,
  } : row);
  draft.riskFlags = draft.checks.filter(row => row.state !== "evidence-ready").map(({ check, state }) => ({ check, state }));
  const ready = draft.checks.length - draft.riskFlags.length;
  draft.summary = `${ready} of 4 monthly close controls are ready for human review. Remaining controls need evidence or resolution.`;
  return { ...draft, cutoffEvidence };
}

module.exports = { prepare };
