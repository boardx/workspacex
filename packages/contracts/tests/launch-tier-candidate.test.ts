import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { LaunchTierCandidateInput, LaunchTierCandidateOutput } from "../src/launch-tier-candidate";
const require = createRequire(import.meta.url);
const { classify } = require("../../../skills/work-launch-tier-candidate/product-launch/scripts/tier.cjs") as {
  classify: (input: unknown) => unknown;
};
const visible = { changeId: "visible", refId: "prd-6", userFacing: true };
const internal = { changeId: "internal", refId: "issue-2", userFacing: false };
const reasons = { reach: "Fixture segment", monetization: "Fixture pricing surface",
  migration: "Fixture import change", regulatory: "Fixture data category" };
const dimensions = { reach: 3, monetization: 2, migration: 2, regulatory: 2, reasons };
const fixture = { syntheticOnly: true, launchLabel: "Offline classification", changes: [visible, internal], dimensions };
const run = (changes = {}) => LaunchTierCandidateOutput.parse(classify(LaunchTierCandidateInput.parse({ ...fixture, ...changes })));

it.each([
  [0, 0, 1, 1, 4], [1, 0, 1, 1, 3], [2, 1, 1, 1, 3], [3, 1, 1, 1, 2],
  [2, 2, 2, 2, 2], [3, 2, 2, 2, 1], [3, 3, 3, 3, 1],
])("classifies the original boundary scores (%d, %d, %d, %d)", (reach, monetization, migration, regulatory, tier) => {
  const result = run({ dimensions: { reach, monetization, migration, regulatory, reasons } });
  expect(result).toMatchObject({ tier, tierTrace: { total: reach + monetization + migration + regulatory },
    readiness: "not-evaluated", tierChangeIds: [visible.changeId], excludedInternalChangeIds: [internal.changeId] });
  expect(result.unresolvedHighTierGates).toEqual(tier <= 2 ? ["G-POSITIONING", "G-SUPPORT", "G-ROLLBACK"].map(gateId => ({
    gateId, status: "blocked",
  })) : []);
});

it("prevents an invisible change from driving launch classification", () => {
  expect(() => run({ changes: [internal] })).toThrow("LAUNCH_TIER_WITHOUT_USER_FACING_CHANGE");
  expect(run({ changes: [internal], dimensions: { reach: 0, monetization: 0, migration: 0, regulatory: 0, reasons } }))
    .toMatchObject({ tier: 4, tierChangeIds: [] });
});

it("rejects arbitrary boosts, approval claims and ambiguous change IDs", () => {
  expect(() => run({ dimensions: { ...dimensions, reach: 4 } })).toThrow();
  expect(() => run({ dimensions: { ...dimensions, executiveInterest: 3 } })).toThrow();
  expect(() => run({ changes: [visible, { ...internal, changeId: visible.changeId }] })).toThrow("INPUT_INVALID");
  expect(() => run({ readiness: "go" })).toThrow();
  expect(LaunchTierCandidateOutput.safeParse({ ...run(), readiness: "go" }).success).toBe(false);
});
