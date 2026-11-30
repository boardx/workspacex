import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { VendorReviewCandidateInput, VendorReviewCandidateOutput } from "../src/vendor-review-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-vendor-review-candidate/vendor-review/scripts/compare.cjs";
const { compareVendorEvidence } = require(script) as { compareVendorEvidence: (input: unknown) => unknown };
const ref = (sourceId: string) => ({ sourceId, versionId: "v1", sha256: "a".repeat(64), anchor: "declaration" });
const criteria = [
  { criterionId: "lead-days", required: true, maxAgeDays: 10, rule: { kind: "at-most", threshold: 4, unit: "calendar-days" }, source: ref("rubric") },
  { criterionId: "guide-supplied", required: true, maxAgeDays: 30, rule: { kind: "affirmative" }, source: ref("rubric") },
  { criterionId: "document-count", required: false, maxAgeDays: 30, rule: { kind: "at-least", threshold: 2, unit: "document-count" }, source: ref("rubric") },
];
const lead = {
  observationId: "first", criterionId: "lead-days", observedOn: "2026-01-10",
  reading: { kind: "quantity", value: 4, unit: "calendar-days" }, source: ref("lead"),
};
const guide = {
  observationId: "second", criterionId: "guide-supplied", observedOn: "2026-01-20",
  reading: { kind: "statement", value: true }, source: ref("guide"),
};
const documents = {
  observationId: "third", criterionId: "document-count", observedOn: "2026-01-20",
  reading: { kind: "quantity", value: 0, unit: "document-count" }, source: ref("documents"),
};
const alpha = { vendorRef: "alpha", ownerRef: "owner", observations: [lead, guide, documents] };
const beta = { vendorRef: "beta", ownerRef: "owner", observations: [{ ...lead, observedOn: "2026-01-09" }, { ...guide, reading: null }] };
const input = {
  syntheticOnly: true, scope: { projectId: "p", evaluationId: "suppliers", intent: "compare-declared-vendor-evidence" },
  asOf: "2026-01-20", criteria, vendors: [alpha, beta],
};
const run = (changes = {}) => VendorReviewCandidateOutput.parse(compareVendorEvidence(VendorReviewCandidateInput.parse({ ...input, ...changes })));

it("packs the exact synthetic review method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-vendor-review/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/compare.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("treats a threshold and freshness boundary as inclusive and leaves the optional known zero visible", () => {
  expect(run()).toMatchObject({
    humanReviewRequired: true,
    criteria,
    vendors: [
      { readiness: "ready-for-human-review", assessments: [
        { finding: "met", observations: [{ disposition: "assessed", source: lead.source }] },
        { finding: "met" },
        { finding: "not-met", observations: [{ reading: { value: 0 }, disposition: "assessed" }] },
      ] },
      { readiness: "required-gaps-or-discrepancies", assessments: [
        { finding: "insufficient-evidence", observations: [{ disposition: "stale" }] },
        { finding: "insufficient-evidence", observations: [{ disposition: "missing-date-or-value" }] },
        { finding: "insufficient-evidence", observations: [] },
      ] },
    ],
  });
});

it("does not choose among inconsistent current readings, even when both clear the threshold", () => {
  const conflicting = { ...lead, observationId: "conflict", reading: { ...lead.reading, value: 3 } };
  expect(run({ vendors: [{ ...alpha, observations: [...alpha.observations, conflicting] }, beta] }).vendors[0])
    .toMatchObject({ readiness: "required-gaps-or-discrepancies", assessments: [{ finding: "conflicting-evidence" }, {}, {}] });
});

it("keeps an explicit failure, mismatched unit and missing owner separate", () => {
  const wrongUnit = { ...lead, reading: { ...lead.reading, unit: "hours" } };
  const refused = { ...guide, reading: { ...guide.reading, value: false } };
  const result = run({ vendors: [alpha, { ...beta, observations: [wrongUnit, refused] }] });
  expect(result.vendors[1]).toMatchObject({ assessments: [
    { finding: "insufficient-evidence", observations: [{ disposition: "incompatible-reading" }] },
    { finding: "not-met", observations: [{ disposition: "assessed" }] }, {},
  ] });
  expect(run({ vendors: [{ ...alpha, ownerRef: null }, beta] }).vendors[0]?.readiness).toBe("required-gaps-or-discrepancies");
});

it.each([
  [{ criteria: [...criteria, criteria[0]] }, "S146_DUPLICATE_ID"],
  [{ vendors: [alpha, alpha] }, "S146_DUPLICATE_ID"],
  [{ vendors: [{ ...alpha, observations: [lead, lead] }, beta] }, "S146_INVALID_OBSERVATION_IDENTITY"],
  [{ vendors: [{ ...alpha, observations: [{ ...lead, criterionId: "unknown" }] }, beta] }, "S146_INVALID_OBSERVATION_IDENTITY"],
  [{ vendors: [{ ...alpha, observations: [{ ...lead, observedOn: "2026-01-21" }] }, beta] }, "S146_FUTURE_EVIDENCE"],
  [{ asOf: "2026-02-30" }, "S146_INVALID_DAY"],
])("rejects inconsistent review fixtures (%j)", (changes, error) => {
  expect(() => run(changes)).toThrow(error);
});

it("rejects selection, external actions and claimed qualification", () => {
  expect(() => run({ choose: "alpha" })).toThrow();
  expect(() => run({ contactVendor: true })).toThrow();
  expect(VendorReviewCandidateOutput.safeParse({ ...run(), certified: true }).success).toBe(false);
});
