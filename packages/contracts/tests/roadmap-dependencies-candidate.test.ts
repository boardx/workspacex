import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { RoadmapDependenciesCandidateInput, RoadmapDependenciesCandidateOutput } from "../src/roadmap-dependencies-candidate";

const { preflight } = createRequire(import.meta.url)("../../../skills/work-roadmap-dependencies-candidate/roadmap-planning/scripts/preflight.cjs") as {
  preflight: (input: unknown) => unknown;
};
const prerequisite = { itemId: "data", requestedHorizon: "next", outcomeId: "reduces-rework", dependencies: [] };
const feature = { itemId: "feature", requestedHorizon: "now", outcomeId: "reduces-rework",
  dependencies: [{ itemId: "data", type: "technical", acknowledged: false }] };
const downstream = { itemId: "rollout", requestedHorizon: "now", outcomeId: "reduces-rework",
  dependencies: [{ itemId: "feature", type: "sequential", acknowledged: true }] };
const input = { syntheticOnly: true, outcomeIds: ["reduces-rework"], items: [downstream, feature, prerequisite] };
const run = (changes = {}) => RoadmapDependenciesCandidateOutput.parse(preflight(RoadmapDependenciesCandidateInput.parse({ ...input, ...changes })));

it("cascades a prerequisite delay and preserves input ordering and uncommitted status", () => {
  expect(run()).toMatchObject({
    placements: [{ itemId: "rollout", effectiveHorizon: "next" }, { itemId: "feature", effectiveHorizon: "next" },
      { itemId: "data", effectiveHorizon: "next" }],
    adjustments: [
      { itemId: "feature", reason: "dependency-later", dependencyIds: ["data"] },
      { itemId: "rollout", reason: "dependency-later", dependencyIds: ["feature"] },
    ],
    planStatus: "not-committed",
  });
});

it("keeps unanchored initiatives in Later and surfaces an unacknowledged Now dependency", () => {
  const result = run({ items: [
    { ...feature, dependencies: [{ itemId: "data", type: "team", acknowledged: false }] },
    { ...prerequisite, requestedHorizon: "now" },
    { ...downstream, outcomeId: null },
  ] });
  expect(result.placements).toMatchObject([
    { itemId: "feature", effectiveHorizon: "now", waitingForAcknowledgement: ["data"] },
    { itemId: "data", effectiveHorizon: "now" },
    { itemId: "rollout", effectiveHorizon: "later" },
  ]);
  expect(result.adjustments).toEqual([{ itemId: "rollout", from: "now", to: "later", reason: "unanchored-outcome", dependencyIds: [] }]);
});

it("reports actual cycle participants and rejects missing dependency or outcome references", () => {
  expect(() => run({ items: [downstream, feature, { ...prerequisite,
    dependencies: [{ itemId: "feature", type: "technical", acknowledged: true }],
  }] })).toThrow("DEPENDENCY_CYCLE:feature,data,feature");
  expect(() => run({ items: [feature] })).toThrow("INPUT_INVALID");
  expect(() => run({ items: [{ ...prerequisite, outcomeId: "unregistered" }] })).toThrow("INPUT_INVALID");
});

it("refuses cross-scope approval and date claims", () => {
  expect(() => run({ items: [{ ...prerequisite, approvedBy: "reviewer", targetDate: "2026-12-01" }] })).toThrow();
  expect(RoadmapDependenciesCandidateOutput.safeParse({ ...run(), planStatus: "committed" }).success).toBe(false);
});
