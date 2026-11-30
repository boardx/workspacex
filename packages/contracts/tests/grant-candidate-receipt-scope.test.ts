import { expect, it } from "vitest";
import { executor, Receipt } from "../src/grant-candidates";

const projectId = "fixture-grant";
const hash = "a".repeat(64);
const input = {
  roleRef: "D062", projectId, sourceProjectId: projectId,
  executorVersion: executor.version, executorDigest: executor.sourceDigest, syntheticOnly: true,
  programRef: "fixture-program", startDate: "2026-11-01", deadline: "2026-11-30",
  requirements: ["budget", "scope"], applicant: { budget: false, scope: null },
  milestones: [{ id: "review", days: 5, dependsOn: [] }, { id: "delivery", days: 7, dependsOn: ["review"] }],
};
const receipt = {
  artifactId: "artifact", versionId: "v1", versionNumber: 1, contentHash: hash,
  run: {
    schemaVersion: 1, roleRef: "D062", originalId: "human/62", executor,
    qualification: "CANDIDATE_NOT_INSTALLED_OR_QUALIFIED", actorId: "fixture-member",
    projectId, input, inputDigest: hash, markdown: "Draft", markdownDigest: hash, reviewRequired: true,
    sourceVerification: "DECLARED_SYNTHETIC_FIELDS_ONLY", createdAt: "2026-11-30T00:00:00.000Z",
  },
};
it("preserves a valid grant draft, including distinct failed and unknown declared conditions", () => {
  const parsed = Receipt.parse(receipt);
  expect(parsed).toEqual(receipt);
  expect(parsed.run.input.applicant).toEqual({ budget: false, scope: null });
});
it("rejects a grant receipt with a source project different from its input and receipt project", () => {
  const result = Receipt.safeParse({ ...receipt, run: {
    ...receipt.run, input: { ...input, sourceProjectId: "another-project" },
  } });
  expect(result.success).toBe(false);
  if (!result.success) expect(result.error.issues).toContainEqual(expect.objectContaining({
    path: ["run"], message: "candidate_coordinate_mismatch",
  }));
});
