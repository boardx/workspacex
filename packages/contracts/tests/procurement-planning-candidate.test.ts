import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ProcurementPlanningCandidateInput, ProcurementPlanningCandidateOutput } from "../src/procurement-planning-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-procurement-planning-candidate/procurement-planning/scripts/prepare.cjs";
const { prepareProcurement } = require(script) as { prepareProcurement: (input: unknown) => unknown };
const ref = (sourceId: string) => ({ sourceId, versionId: "v1", sha256: "a".repeat(64), anchor: "rows" });
const needs = [
  { needId: "later", sku: "paper", unit: "box", neededBy: 8, quantity: 8 },
  { needId: "early", sku: "paper", unit: "box", neededBy: 4, quantity: 4 },
  { needId: "other", sku: "ink", unit: "each", neededBy: 6, quantity: 2 },
];
const commitments = [
  { commitmentId: "initial", sku: "paper", unit: "box", availableOn: 3, quantity: 6, state: "committed" },
  { commitmentId: "next", sku: "paper", unit: "box", availableOn: 7, quantity: 3, state: "committed" },
  { commitmentId: "too-late", sku: "paper", unit: "box", availableOn: 9, quantity: 10, state: "committed" },
  { commitmentId: "tentative", sku: "paper", unit: "box", availableOn: 2, quantity: 5, state: "proposed" },
  { commitmentId: "other", sku: "ink", unit: "each", availableOn: 6, quantity: 2, state: "committed" },
];
const policy = [{ sku: "paper", unit: "box", reviewLeadDays: 10 }];
const input = {
  syntheticOnly: true, scope: { projectId: "p", siteId: "site", intent: "review-procurement-coverage" },
  sources: { needs: ref("needs"), commitments: ref("commitments"), planningPolicy: ref("policy") },
  commitmentCoverage: "complete", needs, commitments, policy,
};
const run = (changes = {}) => ProcurementPlanningCandidateOutput.parse(prepareProcurement(ProcurementPlanningCandidateInput.parse({ ...input, ...changes })));

it("packs the exact tested method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-procurement-planning/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/prepare.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("allocates committed coverage in due order without double counting, late or proposed supply", () => {
  expect(run()).toMatchObject({
    sources: input.sources, excludedProposedCommitmentIds: ["tentative"], humanReviewRequired: true,
    lines: [
      { needId: "early", allocations: [{ commitmentId: "initial", quantity: 4 }], uncoveredQuantity: 0 },
      { needId: "other", allocations: [{ commitmentId: "other", quantity: 2 }], uncoveredQuantity: 0 },
      { needId: "later", allocations: [{ commitmentId: "initial", quantity: 2 }, { commitmentId: "next", quantity: 3 }],
        uncoveredQuantity: 3, reviewByDay: -2, finding: "uncovered-for-review" },
    ],
  });
});

it("holds the same SKU after unknown demand without hiding known coverage for other lines", () => {
  const changed = [needs[0], { ...needs[1], quantity: null }, needs[2], { ...needs[0], needId: "zero", quantity: 0 }];
  expect(run({ needs: changed })).toMatchObject({
    lines: [
      { needId: "early", uncoveredQuantity: null, unknowns: ["need-quantity-unknown"] },
      { needId: "other", uncoveredQuantity: 0 },
      { needId: "later", allocations: [], uncoveredQuantity: null, unknowns: ["earlier-need-unresolved"] },
      { needId: "zero", uncoveredQuantity: 0, unknowns: [] },
    ],
  });
});

it("does not label missing coverage a shortfall, and reports missing lead time for known uncovered needs", () => {
  expect(run({ commitmentCoverage: "unknown" }).lines[2]).toMatchObject({
    uncoveredQuantity: null, reviewByDay: null, unknowns: ["commitment-coverage-unknown"], finding: "insufficient-evidence",
  });
  expect(run({ policy: [] }).lines[2]).toMatchObject({
    uncoveredQuantity: 3, reviewByDay: null, unknowns: ["lead-time-unknown"], finding: "uncovered-for-review",
  });
});

it.each([
  [{ needs: [...needs, needs[0]] }, "S152_DUPLICATE_ID"],
  [{ commitments: [...commitments, commitments[0]] }, "S152_DUPLICATE_ID"],
  [{ policy: [...policy, policy[0]] }, "S152_DUPLICATE_ID"],
  [{ commitments: [{ ...commitments[0], unit: "each" }] }, "S152_UNIT_MISMATCH"],
])("rejects conflicting or ambiguous declared evidence (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("rejects external execution and procurement authorization fields", () => {
  expect(() => run({ createOrder: true })).toThrow();
  expect(() => run({ commitments: [{ ...commitments[0], supplierAccount: "test" }] })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
});
