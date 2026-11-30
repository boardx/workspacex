import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { ExperimentSizeCandidateInput, ExperimentSizeCandidateOutput } from "../src/experiment-size-candidate";

const { size } = createRequire(import.meta.url)("../../../skills/work-experiment-size-candidate/experiment-design/scripts/size.cjs") as {
  size: (input: unknown) => unknown;
};
const fixture = { syntheticOnly: true, baseline: 0.1, practicalMde: 0.005, direction: "increase",
  alpha: 0.05, power: 0.8, analysisPopulation: "triggered", triggerRate: 0.2,
  eligibleUnitsPerDay: 10_000, trafficFraction: 1, minDurationDays: 14, maxDurationDays: 28 };
const run = (changes = {}) => ExperimentSizeCandidateOutput.parse(size(ExperimentSizeCandidateInput.parse({ ...fixture, ...changes })));

it("calculates the original two-arm sizing case, rounded up to whole weeks", () => {
  const result = run();
  expect(Math.abs(result.samplePerArm - 57_760) / 57_760).toBeLessThan(0.01);
  expect(result).toMatchObject({ effectiveMde: 0.005, requiredDurationDays: 14, status: "sizing-preview",
    alpha: 0.05, power: 0.8, experimentStarted: false });
});

it("shows dilution rather than silently switching analysis populations", () => {
  const result = run({ analysisPopulation: "all-assigned" });
  expect(result).toMatchObject({ dilutionFactor: 0.2, effectiveMde: 0.001, status: "infeasible-within-duration" });
  expect(result.samplePerArm / run().samplePerArm).toBeGreaterThan(24);
  expect(result.samplePerArm / run().samplePerArm).toBeLessThan(26);
});

it("does not relax alpha or power when traffic is insufficient", () => {
  expect(run({ eligibleUnitsPerDay: 500 })).toMatchObject({
    status: "infeasible-within-duration", alpha: 0.05, power: 0.8, experimentStarted: false,
  });
});

it("rejects incompatible effects, duration inputs and attempts to claim preregistration", () => {
  expect(() => run({ practicalMde: 0.1, direction: "decrease" })).toThrow("INPUT_INVALID");
  expect(() => run({ minDurationDays: 35 })).toThrow("INPUT_INVALID");
  expect(() => run({ alpha: 0.1 })).toThrow();
  expect(() => run({ preregistered: true })).toThrow();
});
