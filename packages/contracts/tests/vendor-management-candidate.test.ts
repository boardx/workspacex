import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { VendorManagementCandidateInput, VendorManagementCandidateOutput } from "../src/vendor-management-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-vendor-management-candidate/vendor-management/scripts/inspect.cjs";
const { reviewVendorMilestones } = require(script) as { reviewVendorMilestones: (input: unknown) => unknown };
const ref = (sourceId: string) => ({ sourceId, versionId: "v5", sha256: "a".repeat(64), anchor: "section-3" });
const milestones = [
  { milestoneId: "delivery", ownerRef: "fixture-owner", dueOn: "2026-03-20", dependencies: ["documents"], source: ref("contract") },
  { milestoneId: "documents", ownerRef: "operations", dueOn: "2026-03-24", dependencies: [], source: ref("contract") },
  { milestoneId: "guide", ownerRef: null, dueOn: null, dependencies: [], source: ref("contract") },
];
const deliveryReview = { reviewId: "review-delivery", milestoneId: "delivery", reviewedOn: "2026-03-20", outcome: "accepted", source: ref("review") };
const documentReview = { reviewId: "review-documents", milestoneId: "documents", reviewedOn: "2026-03-24", outcome: "accepted", source: ref("documents") };
const input = {
  syntheticOnly: true, scope: { projectId: "p", vendorRef: "vendor", contractRef: "fixture", intent: "review-existing-contract-milestones" },
  asOf: "2026-03-24", milestones, reviews: [deliveryReview],
};
const run = (changes = {}) => VendorManagementCandidateOutput.parse(reviewVendorMilestones(VendorManagementCandidateInput.parse({ ...input, ...changes })));

it("ships the exact tested method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-vendor-management/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/inspect.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("reports open dependencies, deadlines and missing evidence without closing the milestone", () => {
  expect(run()).toMatchObject({
    humanReviewRequired: true,
    milestones: [
      { finding: "dependency-unresolved", dueStatus: "past-due", reviews: [deliveryReview], blockingDependencies: ["documents"] },
      { finding: "awaiting-review", dueStatus: "due-today", unknowns: ["acceptance-evidence-missing"] },
      { finding: "awaiting-review", dueStatus: "due-date-unknown", unknowns: ["owner-unconfirmed", "deadline-unknown", "acceptance-evidence-missing"] },
    ],
  });
});

it("classifies reported acceptance only when prerequisites also have declared accepted reviews", () => {
  expect(run({ reviews: [deliveryReview, documentReview] }).milestones.slice(0, 2)).toMatchObject([
    { finding: "reported-accepted", dueStatus: "closed-for-fixture", blockingDependencies: [] },
    { finding: "reported-accepted", dueStatus: "closed-for-fixture" },
  ]);
});

it("reports contradictions without picking a winner or clearing dependent work", () => {
  const conflict = { ...documentReview, reviewId: "another", reviewedOn: "2026-03-22", outcome: "rejected" };
  expect(run({ reviews: [deliveryReview, documentReview, conflict] }).milestones.slice(0, 2)).toMatchObject([
    { finding: "dependency-unresolved", blockingDependencies: ["documents"] },
    { finding: "conflicting-reviews", dueStatus: "due-today", reviews: [documentReview, conflict] },
  ]);
});

it.each([
  [{ milestones: [...milestones, milestones[0]] }, "S147_DUPLICATE_ID"],
  [{ reviews: [deliveryReview, deliveryReview] }, "S147_DUPLICATE_ID"],
  [{ milestones: [{ ...milestones[0], dependencies: ["unknown"] }, ...milestones.slice(1)] }, "S147_INVALID_DEPENDENCIES"],
  [{ milestones: [milestones[0], { ...milestones[1], dependencies: ["delivery"] }, milestones[2]] }, "S147_CYCLIC_DEPENDENCIES"],
  [{ reviews: [{ ...deliveryReview, reviewedOn: "2026-03-25" }] }, "S147_REVIEW_OUTSIDE_SCOPE"],
  [{ asOf: "2026-02-30" }, "S147_INVALID_DAY"],
])("refuses corrupt milestone evidence (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("does not accept any request to write, contact or assert legal approval", () => {
  expect(() => run({ contactSupplier: true })).toThrow();
  expect(() => run({ approval: "passed" })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
});
