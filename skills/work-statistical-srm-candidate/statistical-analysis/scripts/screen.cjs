"use strict";

const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");

// Upper-tail probability 0.001 for one degree of freedom.
const criticalChiSquare = 10.827566170662733;
const sha256 = input => createHash("sha256").update(input).digest("hex");

function chiSquareUpperTail(statistic) {
  if (statistic === 0) return 1;
  // For df=1 the upper tail is erfc(x). Shift the integration interval by
  // x before applying composite Simpson quadrature to keep the integrand bounded.
  const x = Math.sqrt(statistic / 2);
  const steps = 2048;
  const width = 12 / steps;
  let sum = 1 + Math.exp(-12 * (12 + 2 * x));
  for (let i = 1; i < steps; i++) {
    const offset = i * width;
    sum += (i % 2 === 0 ? 2 : 4) * Math.exp(-offset * (offset + 2 * x));
  }
  return 2 / Math.sqrt(Math.PI) * Math.exp(-x * x) * sum * width / 3;
}

function screenAllocation(input) {
  if (input.syntheticOnly !== true) throw new Error("S161_SYNTHETIC_INPUT_REQUIRED");
  const { projectId, design, observation } = input;
  if ([design.evidence, observation.evidence].some(ref => ref.projectId !== projectId)) {
    throw new Error("S161_SOURCE_SCOPE_MISMATCH");
  }
  if (design.evidence.sourceId === observation.evidence.sourceId) {
    throw new Error("S161_SEPARATE_DESIGN_AND_OBSERVATION_REQUIRED");
  }
  const [firstArm, secondArm] = design.arms;
  const unitsByArm = new Map(observation.arms.map(arm => [arm.armId, arm.units]));
  if (firstArm.armId === secondArm.armId || unitsByArm.size !== 2 ||
      design.arms.some(arm => !unitsByArm.has(arm.armId))) {
    throw new Error("S161_ARM_MISMATCH");
  }
  if (firstArm.weightBasisPoints + secondArm.weightBasisPoints !== 10_000) {
    throw new Error("S161_INVALID_ALLOCATION");
  }

  const total = observation.arms[0].units + observation.arms[1].units;
  const arms = design.arms.map(({ armId, weightBasisPoints }) => ({
    armId, units: unitsByArm.get(armId), expectedUnits: total * weightBasisPoints / 10_000,
  }));

  const unavailable = design.randomizationUnit !== observation.countingUnit ? "unit-mismatch"
    : total === 0 ? "empty-sample" : arms.some(arm => arm.expectedUnits < 5) ? "expected-count-too-small" : null;
  let srm = { status: "not-run", reason: unavailable };
  let verdict = "inconclusive";
  if (!unavailable) {
    const chiSquare = arms.reduce((sum, arm) => sum + (arm.units - arm.expectedUnits) ** 2 / arm.expectedUnits, 0);
    const detected = chiSquare > criticalChiSquare;
    srm = { status: "evaluated", threshold: 0.001, method: "pearson-chi-square-df1",
      chiSquare, pValue: Math.min(1, chiSquareUpperTail(chiSquare)), detected, arms };
    verdict = detected ? "invalid-design" : "allocation-screen-passed";
  }

  return {
    mode: "experiment-srm-preflight", projectId,
    designRef: design.evidence, observationRef: observation.evidence,
    inputSnapshotSha256: sha256(JSON.stringify(input)),
    codeSha256: sha256(readFileSync(__filename)),
    srm, verdict, effectsAnalyzed: false, sourcesVerified: false, humanReviewRequired: true,
  };
}

module.exports = { screenAllocation };
