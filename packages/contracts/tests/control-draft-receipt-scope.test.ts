import { expect, it } from "vitest";
import { executor, Receipt } from "../src/control-drafts";

const projectId = "fixture-project";
const hash = "a".repeat(64);
const sample = {
  sampleId: "a", sourceProjectId: projectId, sourceRef: "synthetic:a",
  approver: "fixture-reviewer", reviewDate: "2026-11-30", evidencePresent: true,
};
const input = {
  projectId, executorVersion: executor.version, executorDigest: executor.sourceDigest,
  syntheticOnly: true, engagementRef: "fixture-engagement", controlId: "access-review",
  samples: [sample, { ...sample, sampleId: "b", sourceRef: "synthetic:b", evidencePresent: false }],
};
const receipt = {
  artifactId: "artifact", versionId: "v1", versionNumber: 1, contentHash: hash,
  run: {
    schemaVersion: 1, roleRef: "D063", originalId: "human/63",
    executor, projectId, input, inputDigest: hash, actorId: "fixture-member", markdown: "Draft", markdownDigest: hash,
    reviewRequired: true, sourceVerification: "DECLARED_SYNTHETIC_FIELDS_ONLY",
    qualification: "CANDIDATE_NOT_INSTALLED_OR_QUALIFIED", createdAt: "2026-11-30T00:00:00.000Z",
  },
};
function check(proposedInput: typeof input) {
  const result = Receipt.safeParse({ ...receipt, run: { ...receipt.run, input: proposedInput } });
  if (result.success) throw new Error("Conflicting control draft receipt was accepted");
  return result.error.issues;
}

it("preserves the historical shape with distinct samples and same-project evidence declarations", () => {
  expect(Receipt.parse(receipt)).toEqual(receipt);
});

it("rejects an inconsistent receipt envelope and every foreign sample, including those without evidence", () => {
  expect(check({ ...input, projectId: "another" })).toContainEqual(expect.objectContaining({
    path: ["run", "input", "projectId"], message: "control_draft_project_mismatch",
  }));
  expect(check({ ...input, samples: [sample, { ...sample, sampleId: "b", sourceProjectId: "another", evidencePresent: false }] }))
    .toContainEqual(expect.objectContaining({
      path: ["run", "input", "samples", 1, "sourceProjectId"], message: "control_draft_source_project_mismatch",
    }));
});

it("rejects duplicate input sample IDs with the same rule as the executor", () => {
  expect(check({ ...input, samples: [sample, { ...sample, sourceRef: "synthetic:duplicate" }] }))
    .toContainEqual(expect.objectContaining({
      path: ["run", "input", "samples", 1, "sampleId"], message: "control_draft_duplicate_sample",
    }));
});
