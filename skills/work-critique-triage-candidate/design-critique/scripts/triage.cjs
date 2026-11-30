"use strict";

const cutoff = { exploration: 3, refinement: 2, final: 1 };

function triage(input) {
  if (new Set(input.observations.map(row => row.id)).size !== input.observations.length) throw Error("Duplicate observation identity");
  const findings = [];
  const deferred = [];
  const hypotheses = [];
  const ordered = [...input.observations].sort((left, right) => right.severity - left.severity);
  for (const row of ordered) {
    if (row.kind === "inferred") hypotheses.push(row);
    else if (row.severity >= cutoff[input.stage]) findings.push(row);
    else deferred.push(row);
  }
  return { stage: input.stage, findings, deferred, hypotheses, humanReviewRequired: true };
}

module.exports = { triage };
