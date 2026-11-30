import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { EngineeringEffectivenessCandidateInput, EngineeringEffectivenessCandidateOutput } from "../src/engineering-effectiveness-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-engineering-effectiveness-candidate/engineering-effectiveness/scripts/measure.cjs";
const { measureEngineeringEffectiveness } = require(script) as { measureEngineeringEffectiveness: (input: unknown) => unknown };
const scope = { projectId: "p", teamId: "team", populationRef: "accepted-feature-work", intent: "compare-team-delivery-flow" };
const baseline = {
  source: { sourceId: "first", versionId: "v1", sha256: "a".repeat(64), anchor: "deliveries" },
  populationRef: scope.populationRef, coverage: "complete",
  window: { from: "2026-01-01T00:00:00.000Z", to: "2026-01-08T00:00:00.000Z" },
  deliveryItems: [
    { itemId: "item-1", startedAt: "2025-12-31T22:00:00.000Z", deliveredAt: "2026-01-01T00:00:00.000Z" },
    { itemId: "item-2", startedAt: "2026-01-02T00:00:00.000Z", deliveredAt: "2026-01-02T04:00:00.000Z" },
  ],
};
const current = {
  source: { sourceId: "second", versionId: "v1", sha256: "b".repeat(64), anchor: "deliveries" },
  populationRef: scope.populationRef, coverage: "complete",
  window: { from: "2026-01-08T00:00:00.000Z", to: "2026-01-15T00:00:00.000Z" },
  deliveryItems: [
    { itemId: "item-3", startedAt: "2026-01-08T00:00:00.000Z", deliveredAt: "2026-01-08T00:00:00.000Z" },
    { itemId: "item-4", startedAt: "2026-01-09T00:00:00.000Z", deliveredAt: "2026-01-09T01:00:00.000Z" },
    { itemId: "item-5", startedAt: "2026-01-10T00:00:00.000Z", deliveredAt: "2026-01-10T02:00:00.000Z" },
  ],
};
const input = { syntheticOnly: true, scope, baseline, current };
const run = (changes = {}) => EngineeringEffectivenessCandidateOutput.parse(
  measureEngineeringEffectiveness(EngineeringEffectivenessCandidateInput.parse({ ...input, ...changes })),
);

it("ships the tested executable in an immutable starting package", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-engineering-effectiveness/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/measure.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("computes complete team delivery counts and median from both odd and even sample sizes", () => {
  expect(run()).toMatchObject({
    baseline: { deliveries: 2, medianCycleMs: 10_800_000, source: baseline.source },
    current: { deliveries: 3, medianCycleMs: 3_600_000, source: current.source },
    comparison: { status: "comparable", deliveryDelta: 1, medianCycleDeltaMs: -7_200_000 },
    unknowns: [], riskFlags: ["source-authority-unverified", "no-productivity-attribution"], humanReviewRequired: true,
  });
});

it("keeps observed partial counts separate from unknown whole-window counts and medians", () => {
  expect(run({ current: { ...current, coverage: "partial" } })).toMatchObject({
    current: { observedDeliveries: 3, deliveries: null, medianCycleMs: null },
    comparison: { status: "not-comparable", deliveryDelta: null, medianCycleDeltaMs: null },
    unknowns: ["delivery-coverage-not-established", "cycle-time-not-established"],
  });
});

it("distinguishes a complete empty snapshot and missing start data from unknown coverage", () => {
  expect(run({ current: { ...current, deliveryItems: [] } })).toMatchObject({
    current: { deliveries: 0, medianCycleMs: null }, comparison: { status: "partial-comparison", deliveryDelta: -2 },
  });
  expect(run({ current: { ...current, deliveryItems: [...current.deliveryItems.slice(0, 2), {
    ...current.deliveryItems[2], startedAt: null,
  }] } })).toMatchObject({
    current: { deliveries: 3, timedDeliveries: 2, missingStartTimes: 1, medianCycleMs: null },
    comparison: { status: "partial-comparison", deliveryDelta: 1, medianCycleDeltaMs: null },
  });
});

it.each([
  [{ current: { ...current, populationRef: "other" } }, "S186_POPULATION_MISMATCH"],
  [{ current: { ...current, source: { ...current.source, sha256: baseline.source.sha256 } } }, "S186_DISTINCT_SNAPSHOTS_REQUIRED"],
  [{ current: { ...current, window: { ...current.window, to: "2026-01-16T00:00:00.000Z" } } }, "S186_INCOMPARABLE_WINDOW"],
  [{ current: { ...current, window: baseline.window } }, "S186_INCOMPARABLE_WINDOW"],
  [{ current: { ...current, deliveryItems: [{ ...current.deliveryItems[0], itemId: "item-1" }] } }, "S186_DUPLICATE_DELIVERY"],
  [{ current: { ...current, deliveryItems: [{ ...current.deliveryItems[0], deliveredAt: current.window.to }] } }, "S186_DELIVERY_OUTSIDE_WINDOW"],
  [{ current: { ...current, deliveryItems: [{ ...current.deliveryItems[0], startedAt: current.window.to }] } }, "S186_NEGATIVE_CYCLE_TIME"],
])("declines incompatible or corrupt records (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("declines attribution, personnel identifiers and operational instructions", () => {
  expect(() => run({ scoreEmployees: true })).toThrow();
  expect(() => run({ current: { ...current, deliveryItems: [{ ...current.deliveryItems[0], employeeId: "person" }] } })).toThrow();
  expect(() => run({ schedule: "weekly" })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
});
