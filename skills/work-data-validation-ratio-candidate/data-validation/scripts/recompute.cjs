"use strict";

const { createHash } = require("node:crypto");

function observationSnapshotDigest(observations) {
  const tuples = observations.map(row => [row.observationId, row.observedAt, row.eligible, row.converted]);
  return createHash("sha256").update(JSON.stringify(tuples)).digest("hex");
}

function utcMillis(value) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== value) throw new Error("S158_INVALID_UTC_TIMESTAMP");
  return ms;
}

function recomputeRatio(input) {
  if (input.syntheticOnly !== true) throw new Error("S158_SYNTHETIC_INPUT_REQUIRED");
  const { projectId, datasetRef, metricContract, evaluationWindow, claim, observations } = input;
  if (datasetRef.projectId !== projectId || metricContract.projectId !== projectId) {
    throw new Error("S158_SOURCE_SCOPE_MISMATCH");
  }

  const sameMetric = ["projectId", "metricId", "versionId", "contractSha256", "denominator", "numerator", "unit"]
    .every(key => metricContract[key] === claim.metricContract[key]);
  if (!sameMetric || evaluationWindow.startInclusive !== claim.window.startInclusive ||
      evaluationWindow.endExclusive !== claim.window.endExclusive) {
    throw new Error("S158_CLAIM_CONTRACT_MISMATCH");
  }
  if (observationSnapshotDigest(observations) !== datasetRef.sha256) throw new Error("S158_SNAPSHOT_DRIFT");
  if (new Set(observations.map(row => row.observationId)).size !== observations.length) {
    throw new Error("S158_DUPLICATE_OBSERVATION");
  }

  const from = utcMillis(evaluationWindow.startInclusive);
  const to = utcMillis(evaluationWindow.endExclusive);
  if (from >= to) throw new Error("S158_INVALID_WINDOW");
  const included = observations.filter(row => {
    const ms = utcMillis(row.observedAt);
    return ms >= from && ms < to;
  });

  const findings = [];
  if (included.length === 0) findings.push("no-observations-in-window");
  if (included.some(row => row.eligible === null || (row.eligible === true && row.converted === null))) {
    findings.push("unknown-observation");
  }
  if (included.some(row => row.eligible === false && row.converted === true)) {
    findings.push("ineligible-conversion");
  }

  let recomputed = null;
  let deltaPpm = null;
  if (!findings.length) {
    const denominator = included.filter(row => row.eligible === true).length;
    const numerator = included.filter(row => row.eligible === true && row.converted === true).length;
    const ratioPpm = denominator === 0 ? null : Math.floor((numerator * 2_000_000 + denominator) / (2 * denominator));
    recomputed = { numerator, denominator, ratioPpm };

    if (denominator === 0) findings.push("zero-denominator");
    if (claim.figures.numerator !== numerator || claim.figures.denominator !== denominator) {
      findings.push("claimed-count-mismatch");
    }
    if (claim.figures.ratioPpm !== ratioPpm) findings.push("recompute-mismatch");
    if (ratioPpm !== null && claim.figures.ratioPpm !== null) deltaPpm = ratioPpm - claim.figures.ratioPpm;
  }

  return {
    status: findings.length ? "blocked" : "recomputed-match",
    projectId, datasetRef, metricContract, evaluationWindow,
    claimed: claim.figures, recomputed, deltaPpm, findings,
    includedObservations: included.length, excludedOutsideWindow: observations.length - included.length,
    sourceAuthorityVerified: false, humanReviewRequired: true,
  };
}

module.exports = { recomputeRatio };
