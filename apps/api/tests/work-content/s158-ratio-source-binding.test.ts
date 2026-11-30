import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import { DataValidationRatioCandidateOutput } from "@repo/contracts/data-validation-ratio-candidate";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import { isExactDataValidationRatioCandidate, prepareDataValidationRatioTrial } from "../../src/application/skill/prepare-data-validation-ratio-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const require = createRequire(import.meta.url);
const { recomputeRatio } = require("../../../../skills/work-data-validation-ratio-candidate/data-validation/scripts/recompute.cjs") as {
  recomputeRatio(input: unknown): unknown;
};
const actor = { orgId: toOrgId("synthetic-o"), userId: "member" };
const projectId = "synthetic-p";
const policy = { resolveProject: async () => projectId };
const marker = { syntheticOnly: true, projectId };
const source = (artifactId: string, data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  const versionId = `${artifactId}-v1`;
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { ref: { artifactId, versionId, sha256 }, snapshot: { bytes, metadata: { artifactId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
};
const rows = [
  { observationId: "jan-start", observedAt: "2026-01-01T00:00:00.000Z", eligible: true, converted: true },
  { observationId: "jan-second", observedAt: "2026-01-02T00:00:00.000Z", eligible: true, converted: false },
];
const observations = source("raw", { ...marker, kind: "observations", rows });
const definition = {
  metricId: "conversion", denominator: "eligible-observations", numerator: "converted-eligible-observations", unit: "parts-per-million",
};
const contract = source("terms", { ...marker, kind: "metric-contract", definition });
const claimData = {
  ...marker, kind: "ratio-claim", observations: observations.ref, contract: contract.ref,
  window: { startInclusive: "2026-01-01T00:00:00.000Z", endExclusive: "2026-02-01T00:00:00.000Z" },
  figures: { numerator: 1, denominator: 2, ratioPpm: 500000 },
};
const claim = source("result", claimData);
const request = {
  ...marker, compatibility: "S158-project-ratio-v1",
  observations: observations.ref, contract: contract.ref, claim: claim.ref,
};
const reader = () => vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
  .mockResolvedValueOnce(observations.snapshot).mockResolvedValueOnce(contract.snapshot).mockResolvedValueOnce(claim.snapshot);
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareDataValidationRatioTrial(policy, { readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

it("selects only the exact unchanged 4.0.0 package", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-data-validation-ratio/0.1.0.json", import.meta.url), "utf8"));
  const candidate = {
    versionId: "local-s158", name: "Data Validation", content: "", stableName: "data-validation",
    package: TrustedSkillPackage.parse({ skillId: "s158", versionId: "local-s158", files: pack.skills[0].files }),
  };
  expect(isExactDataValidationRatioCandidate(candidate)).toBe(true);
  expect(isExactDataValidationRatioCandidate({ ...candidate, versionId: "other" })).toBe(false);
  expect(isExactDataValidationRatioCandidate({
    ...candidate,
    package: { ...candidate.package, files: candidate.package.files.filter(file => file.path === "SKILL.md") },
  })).toBe(false);
});

it("reads exact sources using one trusted actor, and feeds the real unchanged ratio script", async () => {
  const read = reader();
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([observations, contract, claim].map(({ ref }) => [
    actor.orgId, actor.userId, projectId, { versionId: ref.versionId, expectedSha256: ref.sha256 },
  ]));
  expect(prepared?.sources).toEqual({ observations: observations.ref, contract: contract.ref, claim: claim.ref });
  expect(prepared?.input.metricContract).toEqual({
    ...definition, projectId, versionId: contract.ref.versionId, contractSha256: contract.ref.sha256,
  });
  expect(DataValidationRatioCandidateOutput.parse(recomputeRatio(prepared?.input))).toMatchObject({
    status: "recomputed-match", recomputed: claimData.figures, sourceAuthorityVerified: false,
  });
});

it("declines untrusted scope, inline rows and repeated source identities before reads", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepareDataValidationRatioTrial(undefined, { readCurrentBytes: read }, actor, JSON.stringify(request))).resolves.toBeNull();
  await expect(prepare(read, { projectId: "other" })).resolves.toBeNull();
  await expect(prepare(read, { claim: observations.ref })).resolves.toBeNull();
  await expect(prepare(read, { observations: { ...observations.ref, rows } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("returns the same refusal on denied, stale, truncated and substituted sources", async () => {
  for (const failure of [new Error("denied"), new ProjectSourceVersionStale()]) {
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(contract.snapshot).mockResolvedValueOnce(claim.snapshot);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const changedBytes = Buffer.from(observations.snapshot.bytes);
  changedBytes[0] = changedBytes[0]! + 1;
  for (const changed of [{ ...observations.snapshot, bytes: changedBytes },
    { ...observations.snapshot, bytes: changedBytes.subarray(0, 10) },
    { ...observations.snapshot, metadata: { ...observations.snapshot.metadata, artifactId: "other" } }]) {
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValueOnce(changed)
      .mockResolvedValueOnce(contract.snapshot).mockResolvedValueOnce(claim.snapshot);
    await expect(prepare(read)).resolves.toBeNull();
  }
});

it("refuses a saved claim for a different exact dataset or contract and migrated project metadata", async () => {
  for (const changed of [
    { ...claimData, observations: { ...observations.ref, versionId: "raw-older" } },
    { ...claimData, contract: { ...contract.ref, sha256: "0".repeat(64) } },
    { ...claimData, projectId: "other" },
  ]) {
    const otherClaim = source("other-result", changed);
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValueOnce(observations.snapshot)
      .mockResolvedValueOnce(contract.snapshot).mockResolvedValueOnce(otherClaim.snapshot);
    await expect(prepare(read, { claim: otherClaim.ref })).resolves.toBeNull();
  }
});
