import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { BusinessScorecardCandidateInput, BusinessScorecardCandidateOutput } from "../src/business-scorecard-candidate";

const require = createRequire(import.meta.url);
const { scorecard } = require("../../../skills/work-business-scorecard-candidate/business-review/scripts/scorecard.cjs") as {
  scorecard: (input: unknown) => unknown;
};
const period = { start: "2026-10-01", end: "2026-10-31" };
const target = { commitmentId: "c1", metricRef: "cycle-time", definitionVersion: "v2", polarity: "lower-is-better",
  targetValue: 100, targetSetAt: "2026-09-15", targetEvidenceRefId: "planning",
  targetRevisions: [{ value: 112, revisedAt: "2026-10-15", evidenceRefId: "revised-target" }] };
const observation = { commitmentId: "c1", metricRef: "cycle-time", definitionVersion: "v2",
  window: period, value: 112, evidenceRefId: "october-reading" };
const fixture = { syntheticOnly: true, period, commitments: [target], actuals: [observation],
  materiality: { absThreshold: 30, pctThreshold: 10 } };
const run = (changes = {}) => BusinessScorecardCandidateOutput.parse(scorecard(BusinessScorecardCandidateInput.parse({ ...fixture, ...changes })));

it("compares the initial target, retaining the revision and evidence without adopting the revision", () => {
  expect(run().scorecard).toMatchObject([{ comparable: true, baseValue: 100, actual: 112,
    absDelta: 12, pctDelta: 12, direction: "unfavorable", significance: "significant",
    targetRevisions: target.targetRevisions, evidenceRefIds: ["planning", "revised-target", "october-reading"] }]);
});

it("compares absolute materiality independently and does not divide by zero", () => {
  const changes = { commitments: [{ ...target, targetValue: 0 }], actuals: [{ ...observation, value: 12 }] };
  expect(run(changes).scorecard).toMatchObject([{ absDelta: 12, pctDelta: null, significance: "not-significant" }]);
  expect(run({ ...changes, materiality: { absThreshold: 11, pctThreshold: 100 } }).scorecard)
    .toMatchObject([{ significance: "significant" }]);
});

it("reports absent thresholds and tests exact threshold equality without crossing it", () => {
  expect(run({ materiality: undefined }).scorecard).toMatchObject([{ significance: "threshold-not-configured" }]);
  expect(run({ materiality: { absThreshold: 12, pctThreshold: 12 } }).scorecard).toMatchObject([{ significance: "not-significant" }]);
});

it.each([
  [{ ...observation, definitionVersion: "changed" }, "definition-mismatch"],
  [{ ...observation, metricRef: "other" }, "definition-mismatch"],
  [{ ...observation, window: { ...period, end: "2026-10-30" } }, "window-mismatch"],
  [{ ...observation, value: null }, "no-actual"],
])("does not compare incompatible evidence (%s)", (actual, incomparableReason) => {
  const result = run({ actuals: [actual] });
  expect(result.scorecard).toMatchObject([{ comparable: false, incomparableReason, absDelta: null, pctDelta: null, significance: "n/a" }]);
  expect(result.coverageGaps).toEqual(incomparableReason === "no-actual" ? [{ commitmentId: "c1", reason: "missing-actual" }] : []);
});

it("rejects duplicate actuals or a late initial target", () => {
  expect(() => run({ actuals: [observation, observation] })).toThrow("INPUT_INVALID");
  expect(() => run({ commitments: [{ ...target, targetSetAt: "2026-10-02" }] })).toThrow("INPUT_INVALID");
  expect(() => run({ causalClaim: "invented" })).toThrow();
});
