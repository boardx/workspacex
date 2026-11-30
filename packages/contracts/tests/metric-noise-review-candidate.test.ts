import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { MetricNoiseReviewCandidateInput, MetricNoiseReviewCandidateOutput } from "../src/metric-noise-review-candidate";

const { review } = createRequire(import.meta.url)("../../../skills/work-metric-noise-review-candidate/metrics-review/scripts/review.cjs") as {
  review: (input: unknown) => unknown;
};
const current = { periodId: "week-7", shapeKey: "whole-week", definitionVersion: "v2", numerator: 140, denominator: 200 };
const alignedHistory = [96, 98, 100, 100, 102, 104].map((numerator, index) => ({
  ...current, periodId: `week-${index + 1}`, numerator,
}));
const fixture = { syntheticOnly: true, metricId: "rate", definitionVersion: "v2", current, alignedHistory };
const run = (changes = {}) => MetricNoiseReviewCandidateOutput.parse(review(MetricNoiseReviewCandidateInput.parse({ ...fixture, ...changes })));

it("measures a declared rate above a median/MAD band without a causal claim", () => {
  const result = run();
  expect(result).toMatchObject({ movement: "up", reason: "outside-band", currentRate: 0.7,
    verdict: "caller-declared", confidence: "low", cause: "not-assessed", historyUsed: alignedHistory.map(row => row.periodId) });
  expect(result.noiseBand?.center).toBeCloseTo(0.5);
  expect(result.noiseBand?.mad).toBeCloseTo(0.01);
  expect(result.noiseBand?.upper).toBeCloseTo(0.544478);
  expect(run({ current: { ...current, numerator: 100 } }).movement).toBe("flat");
  expect(run({ current: { ...current, numerator: 70 } }).movement).toBe("down");
});

it("withholds movement when a definition is missing or a period version differs", () => {
  expect(run({ definitionVersion: null })).toMatchObject({ verdict: "untrusted", reason: "no-definition",
    movement: "not-evaluated", noiseBand: null });
  expect(run({ current: { ...current, definitionVersion: "v3" } })).toMatchObject({ verdict: "incomparable",
    reason: "definition-changed", movement: "not-evaluated", noiseBand: null });
});

it("distinguishes zero or insufficient sample and excludes inadequate history", () => {
  expect(run({ current: { ...current, numerator: 0, denominator: 0 } })).toMatchObject({
    currentRate: null, movement: "insufficient-sample", noiseBand: null,
  });
  const tooFew = [{ ...current, periodId: "too-small", numerator: 9, denominator: 10 }, ...alignedHistory.slice(0, 5)];
  expect(run({ alignedHistory: tooFew })).toMatchObject({ movement: "no-baseline",
    historyUsed: alignedHistory.slice(0, 5).map(row => row.periodId), noiseBand: null });
});

it("rejects duplicate periods, impossible rates and mismatched history shapes", () => {
  expect(() => run({ alignedHistory: [current] })).toThrow("INPUT_INVALID");
  expect(() => run({ current: { ...current, numerator: 201 } })).toThrow("INPUT_INVALID");
  expect(() => run({ alignedHistory: [{ ...current, periodId: "other", shapeKey: "partial-week" }] })).toThrow("INPUT_INVALID");
});
