import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { z } from "zod";
import { AiVendorReviewCandidateInput, AiVendorReviewCandidateOutput } from "../src/ai-vendor-review-candidate";

const script = new URL("../../../skills/work-ai-vendor-review-candidate/ai-vendor-review/scripts/review.cjs", import.meta.url);
const pack = new URL("../../../skills/starter-packs/work-ai-vendor-review/0.1.0.json", import.meta.url);
type Input = z.input<typeof AiVendorReviewCandidateInput>;
const { reviewVendorEvidence } = createRequire(import.meta.url)(script.pathname) as {
  reviewVendorEvidence: (input: Input) => unknown;
};

const scope = { projectId: "fixture-project", vendorRef: "fixture-vendor" };
const source = { sourceId: "fixture-note", versionId: "v1", sha256: "a".repeat(64), anchor: "a2" };
const primary: Input["observations"][number] = {
  ...scope, observationId: "o1", topic: "training-use", declared: "asserted-absent", source,
};

function fixture(): Input {
  return {
    syntheticOnly: true, scope, fixturePolicy: { ...source, sourceId: "fixture-policy" },
    criteria: [
      { topic: "training-use", expected: "asserted-absent", expectedSource: source },
      { topic: "retention-window", expected: "asserted-present", expectedSource: source },
    ],
    observations: [primary],
  };
}

function run(input: Input) {
  return AiVendorReviewCandidateOutput.parse(reviewVendorEvidence(AiVendorReviewCandidateInput.parse(input)));
}

it("packs the exact reviewed implementation", () => {
  const skill = JSON.parse(readFileSync(pack, "utf8")).skills[0];
  expect(skill.semanticVersion).toBe("0.1.0");
  const entry = skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs"));
  expect(entry.contentBase64).toBe(readFileSync(script).toString("base64"));
});

it("distinguishes match and deviation from missing data", () => {
  const input = fixture();
  expect(run(input).findings.map(finding => finding.status)).toEqual(["declared-match", "unknown"]);
  input.observations.push({ ...primary, observationId: "o2", topic: "retention-window" });
  const result = run(input);
  expect(result.findings.map(finding => finding.status)).toEqual(["declared-match", "declared-deviation"]);
  expect(result.humanReviewRequired).toBe(true);
  expect(AiVendorReviewCandidateOutput.safeParse({ ...result, approveVendor: true }).success).toBe(false);
});

it("preserves conflicting exact observations and rejects stale coordinates as evidence", () => {
  const input = fixture();
  input.observations.push({ ...primary, observationId: "o2", declared: "asserted-present" },
    { ...primary, observationId: "o3", source: { ...source, versionId: "v2" } });
  expect(run(input).findings[0]).toMatchObject({
    status: "conflicting-declarations", exactObservations: [primary, { observationId: "o2" }],
    mismatchedObservationIds: ["o3"],
  });
  input.observations = [{ ...primary, source: { ...source, sha256: "b".repeat(64), anchor: "a9" } }];
  expect(run(input).findings[0]).toMatchObject({ status: "unknown", exactObservations: [], mismatchedObservationIds: ["o1"] });
});

it("rejects unregistered topics, scope mismatch, duplicates and non-synthetic input", () => {
  const input = fixture();
  expect(() => run({ ...input, observations: [{ ...primary, topic: "data-export" }] })).toThrow("S126_SCOPE_OR_CRITERION_MISMATCH");
  expect(() => run({ ...input, observations: [{ ...primary, vendorRef: "another-vendor" }] })).toThrow("S126_SCOPE_OR_CRITERION_MISMATCH");
  expect(() => run({ ...input, observations: [{ ...primary, projectId: "another-project" }] })).toThrow("S126_SCOPE_OR_CRITERION_MISMATCH");
  expect(() => run({ ...input, observations: [primary, primary] })).toThrow("S126_DUPLICATE_CRITERION_OR_OBSERVATION");
  expect(AiVendorReviewCandidateInput.safeParse({ ...input, syntheticOnly: false }).success).toBe(false);
});
