"use strict";

const checks = ["bank-reconciliation", "subledger-tie-out", "cutoff-review", "journal-review"];
const proposedActions = {
  "evidence-ready": "review-evidence",
  missing: "obtain-current-evidence",
  stale: "obtain-current-evidence",
  unknown: "clarify-open-count",
  conflicting: "reconcile-conflicting-counts",
  "open-exceptions": "resolve-open-exceptions",
};

function assess(check, items, period) {
  const current = items.filter(item => item.period === period);
  const stale = items.filter(item => item.period !== period);
  const counts = new Set(current.map(item => item.openExceptionCount).filter(count => count !== null));
  let state;
  let openExceptionCount = null;

  if (!current.length) state = stale.length ? "stale" : "missing";
  else if (counts.size > 1) state = "conflicting";
  else if (counts.size === 1 && [...counts][0] > 0) {
    state = "open-exceptions";
    openExceptionCount = [...counts][0];
  }
  else if (current.some(item => item.openExceptionCount === null)) state = "unknown";
  else {
    state = "evidence-ready";
    openExceptionCount = 0;
  }

  return {
    check, state, openExceptionCount, proposedAction: proposedActions[state],
    currentEvidenceIds: current.map(item => item.evidenceId),
    staleEvidenceIds: stale.map(item => item.evidenceId),
  };
}

function checklist(input) {
  if (input.syntheticOnly !== true) throw new Error("S084_SYNTHETIC_INPUT_REQUIRED");
  const seen = new Set();
  for (const item of input.evidence) {
    if (seen.has(item.evidenceId)) throw new Error("S084_DUPLICATE_EVIDENCE_ID");
    seen.add(item.evidenceId);
  }
  const rows = checks.map(check => assess(check, input.evidence.filter(item => item.check === check), input.period));
  const riskFlags = rows.filter(row => row.state !== "evidence-ready").map(({ check, state }) => ({ check, state }));
  return {
    period: input.period,
    scope: "month-end-evidence-checklist",
    validation: riskFlags.length ? "needs-evidence-or-resolution" : "ready-for-human-review",
    requiresHumanDecision: true,
    summary: `${checks.length - riskFlags.length} of ${checks.length} required checks have current evidence with no open exceptions reported.`,
    checks: rows,
    riskFlags,
  };
}

module.exports = { checklist };
