import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { DiscoveryCriteriaCandidateInput, DiscoveryCriteriaCandidateOutput } from "../src/discovery-criteria-candidate";

const require = createRequire(import.meta.url);
const { freeze } = require("../../../skills/work-discovery-criteria-candidate/product-discovery/scripts/freeze.cjs") as {
  freeze: (input: unknown) => unknown;
};
const test = {
  assumptionId: "A1", category: "desirability-problem", method: "interview-past-behavior", targetRung: "did-past",
  pass: { metric: "experienceParticipants", op: ">=", numerator: 4, denominator: 8, label: "At least half" },
  fail: { metric: "experienceParticipants", op: "<=", numerator: 1, denominator: 8, label: "At most one" },
  minSample: { unit: "participants", n: 5 },
};
const run = (tests: unknown[] = [test]) => DiscoveryCriteriaCandidateOutput.parse(
  freeze(DiscoveryCriteriaCandidateInput.parse({ syntheticOnly: true, tests })),
);

it("freezes valid exact thresholds without claiming an experiment started", () => {
  const { label: _passLabel, ...pass } = test.pass;
  const { label: _failLabel, ...fail } = test.fail;
  expect(run()).toMatchObject({ mode: "criteria-validation-only", researchStarted: false, evidenceStatus: "not-evaluated",
    criteriaDigest: expect.stringMatching(/^[a-f0-9]{64}$/), tests: [{ assumptionId: "A1", pass, fail }] });
});

it("ignores display-label edits but detects changes to the machine criteria", () => {
  const original = run();
  expect(run([{ ...test, pass: { ...test.pass, label: "Updated display" } }])).toEqual(original);
  expect(run([{ ...test, pass: { ...test.pass, numerator: 5 } }]).criteriaDigest).not.toBe(original.criteriaDigest);
});

it.each([
  { ...test, fail: { ...test.fail, numerator: 4 } },
  { ...test, fail: { ...test.fail, denominator: 7 } },
  { ...test, pass: { ...test.pass, numerator: 9 } },
  { ...test, minSample: { ...test.minSample, n: 9 } },
  { ...test, pass: { ...test.pass, metric: "participants" }, fail: { ...test.fail, metric: "participants" } },
  { ...test, targetRung: "said" },
])("rejects criteria that cannot support a falsifiable problem test (%j)", invalid => {
  expect(() => run([invalid])).toThrow("CRITERIA_INVALID");
});

it("rejects duplicate assumptions or caller claims that evidence is verified", () => {
  expect(() => run([test, test])).toThrow("INPUT_INVALID");
  expect(() => run([{ ...test, evidenceStatus: "verified" }])).toThrow();
});
