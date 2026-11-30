import { expect, it } from "vitest";
import { executors, Receipt } from "../src/governance-candidates";

const hash = "a".repeat(64);
const projectId = "fixture-project";
const executor = executors.D064;
const input = {
  roleRef: "D064",
  projectId,
  sourceProjectId: projectId,
  syntheticOnly: true,
  executorVersion: executor.version,
  executorDigest: executor.sourceDigest,
  registerRef: "supplier-risk",
  appetite: { lowMax: 4, mediumMax: 12 },
  risks: [{ riskId: "supplier", description: "Fixture evidence", sourceRef: "synthetic:supplier",
    likelihood: 4, impact: 5, ownerRef: null, residual: null }],
};
const receipt = {
  artifactId: "fixture-artifact", versionId: "fixture-v1", versionNumber: 1, contentHash: hash,
  run: {
    schemaVersion: 1, roleRef: "D064", originalId: "human/64",
    qualification: "CANDIDATE_NOT_INSTALLED_OR_QUALIFIED", executor, projectId, actorId: "fixture-member",
    input, inputDigest: hash, markdown: "# Draft", markdownDigest: hash, reviewRequired: true,
    sourceVerification: "DECLARED_SYNTHETIC_FIELDS_ONLY", createdAt: "2026-11-30T00:00:00.000Z",
  },
};

it("accepts the existing same-project D064 receipt shape", () => {
  expect(Receipt.parse(receipt)).toEqual(receipt);
});

it("rejects a D064 receipt when the declared source scope conflicts with its actual project", () => {
  const result = Receipt.safeParse({ ...receipt, run: {
    ...receipt.run, input: { ...input, sourceProjectId: "foreign-project" },
  } });
  expect(result.success).toBe(false);
  if (!result.success) expect(result.error.issues).toContainEqual(expect.objectContaining({
    message: "candidate_coordinate_mismatch", path: ["run"],
  }));
});
