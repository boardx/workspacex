import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { PipelineStageReviewCandidateInput, PipelineStageReviewCandidateOutput } from "../src/pipeline-stage-review-candidate";

const require = createRequire(import.meta.url);
const { review } = require("../../../skills/work-pipeline-stage-review-candidate/pipeline-review/scripts/review.cjs") as {
  review: (input: unknown) => unknown;
};
const deal = { id: "synth-deal", startStage: "qualify", currentStage: "proposal", observations: [
  { criterionId: "need", valuePresent: true, evidence: { ref: "fixture:line-12", date: "2026-11-20" } },
  { criterionId: "owner", valuePresent: false },
  { criterionId: "proposal-view", valuePresent: true },
] };
const fixture = { syntheticOnly: true, asOf: "2026-11-30", evidenceFreshDays: 10,
  stages: [
    { id: "qualify", exitCriteria: ["need", "owner"] },
    { id: "proposal", exitCriteria: ["proposal-view"] },
    { id: "final", exitCriteria: ["final-signoff"] },
  ],
  opportunities: [deal],
};
const run = (changes = {}) => PipelineStageReviewCandidateOutput.parse(review(PipelineStageReviewCandidateInput.parse({ ...fixture, ...changes })));

it("supports advancement only with fresh departure evidence, preserving prior-stage gaps", () => {
  expect(run().opportunities).toMatchObject([{
    movement: "advancing", movementBasis: "confirmed-exit", evidenceGap: ["owner"],
    criteria: [
      { criterionId: "need", state: "confirmed", evidenceRef: "fixture:line-12" },
      { criterionId: "owner", state: "unknown", evidenceRef: null },
      { criterionId: "proposal-view", state: "assumed", evidenceRef: null },
    ],
  }]);
});

it("classifies stale exit evidence as assumed, and current-stage evidence cannot support earlier exits", () => {
  const observations = [
    { criterionId: "need", valuePresent: true, evidence: { ref: "fixture:stale", date: "2026-11-19" } },
    { criterionId: "proposal-view", valuePresent: true, evidence: { ref: "fixture:present", date: "2026-11-30" } },
  ];
  expect(run({ opportunities: [{ ...deal, observations }] }).opportunities).toMatchObject([{
    movement: "stalled", movementBasis: "stage-claim-unsupported", evidenceGap: ["need", "owner"],
  }]);
});

it("keeps unchanged, regressed and missing-start stages distinct", () => {
  const opportunities = ["proposal", "final", null].map((startStage, index) => ({ ...deal, id: String(index), startStage }));
  expect(run({ opportunities }).opportunities.map(item => item.movement)).toEqual(["steady", "regressed", "insufficient-data"]);
});

it("rejects duplicate observations, unknown stages and future evidence", () => {
  const observation = deal.observations[0]!;
  for (const invalid of [
    { ...deal, currentStage: "unregistered" },
    { ...deal, observations: [observation, observation] },
    { ...deal, observations: [{ ...observation, evidence: { ref: "fixture:future", date: "2026-12-01" } }] },
  ]) expect(() => run({ opportunities: [invalid] })).toThrow("INPUT_INVALID");
});
