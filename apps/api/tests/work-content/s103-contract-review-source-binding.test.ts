import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactContractReviewCandidate, prepareSyntheticContractReviewTrial } from "../../src/application/skill/prepare-contract-review-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const actor = { orgId: toOrgId("synthetic-o"), userId: "member", projectId: "synthetic-p" };
const source = (artifactId: string, data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  const versionId = `${artifactId}-v1`;
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { ref: { artifactId, versionId, sha256 }, snapshot: { bytes, metadata: { artifactId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
};
const contractData = {
  syntheticOnly: true, kind: "contract", jurisdiction: "US",
  clauses: [{ topic: "notices", blockId: "L4", text: "Send notice to the named contact." }],
};
const playbookData = {
  syntheticOnly: true, kind: "playbook", jurisdiction: "US",
  criteria: [{ criterionId: "N1", topic: "notices", expectedExactText: "Send notice to the named contact.", priority: "required" }],
};
const contract = source("contract", contractData);
const playbook = source("playbook", playbookData);
const request = {
  syntheticOnly: true,
  intent: "compare-contract-playbook",
  compatibility: "S103-project-contract-review-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US" },
  contract: contract.ref,
  playbook: playbook.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticContractReviewTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

it("selects only the exact installed candidate", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-contract-review/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    versionId: "local-s103", name: "Contract Review", content: "", stableName: "contract-review",
    package: TrustedSkillPackage.parse({ skillId: "s103", versionId: "local-s103", files: pack.skills[0].files }),
  };
  expect(isExactContractReviewCandidate(candidate)).toBe(true);
  expect(isExactContractReviewCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("reads both current sources under the same authorized actor and binds real clauses and criteria", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(contract.snapshot).mockResolvedValueOnce(playbook.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([
    [actor.orgId, actor.userId, actor.projectId, { versionId: contract.ref.versionId, expectedSha256: contract.ref.sha256 }],
    [actor.orgId, actor.userId, actor.projectId, { versionId: playbook.ref.versionId, expectedSha256: playbook.ref.sha256 }],
  ]);
  expect(prepared).toMatchObject({
    scope: request.scope,
    contract: { source: { versionId: contract.ref.versionId, sha256: contract.ref.sha256 }, clauses: contractData.clauses },
    playbook: { source: { versionId: playbook.ref.versionId, sha256: playbook.ref.sha256 }, criteria: playbookData.criteria },
  });
});

it("refuses a foreign project, a repeated source and self-provided clauses without reads", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { playbook: request.contract })).resolves.toBeNull();
  await expect(prepare(read, { contract: { ...request.contract, clauses: contractData.clauses } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("refuses missing access, stale evidence and incorrect bytes despite an unchanged claimed digest", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  read.mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce(playbook.snapshot);
  await expect(prepare(read)).resolves.toBeNull();
  read.mockResolvedValueOnce(contract.snapshot).mockRejectedValueOnce(new ProjectSourceVersionStale());
  await expect(prepare(read)).resolves.toBeNull();
  const changedBytes = Buffer.from(contract.snapshot.bytes);
  changedBytes[10] = (changedBytes[10] ?? 0) + 1;
  read.mockResolvedValueOnce({ ...contract.snapshot, bytes: changedBytes }).mockResolvedValueOnce(playbook.snapshot);
  await expect(prepare(read)).resolves.toBeNull();
});

it("derives the overlay from source and cannot substitute a different document jurisdiction", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  read.mockResolvedValueOnce(contract.snapshot).mockResolvedValueOnce(playbook.snapshot);
  await expect(prepare(read, { scope: { ...request.scope, jurisdiction: "CN" } })).resolves.toBeNull();
  const different = source("policy-cn", { ...playbookData, jurisdiction: "CN" });
  read.mockResolvedValueOnce(contract.snapshot).mockResolvedValueOnce(different.snapshot);
  await expect(prepare(read, { playbook: different.ref })).resolves.toMatchObject({ scope: { jurisdiction: "US" }, playbook: { jurisdiction: "CN" } });
});
