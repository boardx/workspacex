"use strict";

const zTwoSidedAlpha05 = 1.959963984540054;
const zPower80 = 0.8416212335729143;

function size(input) {
  if (input.syntheticOnly !== true || input.alpha !== 0.05 || input.power !== 0.8 ||
      input.minDurationDays > input.maxDurationDays) throw new Error("INPUT_INVALID");
  const dilutionFactor = input.analysisPopulation === "all-assigned" ? input.triggerRate : 1;
  const effectiveMde = input.practicalMde * dilutionFactor;
  const direction = input.direction === "increase" ? 1 : -1;
  const undilutedRate = input.baseline + direction * input.practicalMde;
  if (effectiveMde < 0.000001 || undilutedRate <= 0 || undilutedRate >= 1) throw new Error("INPUT_INVALID");

  const treatment = input.baseline + direction * effectiveMde;
  const variance = input.baseline * (1 - input.baseline) + treatment * (1 - treatment);
  const samplePerArm = Math.ceil((zTwoSidedAlpha05 + zPower80) ** 2 * variance / effectiveMde ** 2);
  const rawDays = Math.ceil(2 * samplePerArm / (input.eligibleUnitsPerDay * input.trafficFraction));
  const requiredDurationDays = Math.ceil(Math.max(rawDays, input.minDurationDays) / 7) * 7;
  if (!Number.isSafeInteger(samplePerArm) || !Number.isSafeInteger(requiredDurationDays)) throw new Error("INPUT_INVALID");

  return {
    mode: "synthetic-two-proportion-sizing",
    status: requiredDurationDays > input.maxDurationDays ? "infeasible-within-duration" : "sizing-preview",
    alpha: input.alpha, power: input.power, dilutionFactor, effectiveMde, samplePerArm, requiredDurationDays, experimentStarted: false,
  };
}

module.exports = { size };
