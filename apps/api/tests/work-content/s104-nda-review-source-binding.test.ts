import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactNdaReviewCandidate, prepareSyntheticNdaReviewTrial } from "../../src/application/skill/prepare-nda-review-trial";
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
const ndaData = {
  syntheticOnly: true, kind: "nda", jurisdiction: "US",
  partyIds: ["alpha", "beta"],
  obligations: [{ receivingPartyId: "alpha", term: { kind: "fixed-days", days: 365 }, anchor: { blockId: "L4", quote: "Alpha: 365 days." } }],
};
const checklistData = {
  syntheticOnly: true, kind: "checklist", jurisdiction: "US",
  requireBothDirections: true, maxFixedDays: 365,
};
const nda = source("nda", ndaData);
const checklist = source("checklist", checklistData);
const request = {
  syntheticOnly: true,
  intent: "triage-nda-obligations",
  compatibility: "S104-project-nda-review-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US" },
  nda: nda.ref,
  checklist: checklist.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticNdaReviewTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-nda-review/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    versionId: "local-s104", name: "NDA Review", content: "", stableName: "nda-review",
    package: TrustedSkillPackage.parse({ skillId: "s104", versionId: "local-s104", files: pack.skills[0].files }),
  };
  return candidate;
};

it("selects only the exact installed candidate", () => {
  const candidate = pinnedCandidate();
  expect(isExactNdaReviewCandidate(candidate)).toBe(true);
  expect(isExactNdaReviewCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("reads both current sources under the same authorized actor and binds normalized obligations and checklist thresholds", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(nda.snapshot).mockResolvedValueOnce(checklist.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([
    [actor.orgId, actor.userId, actor.projectId, { versionId: nda.ref.versionId, expectedSha256: nda.ref.sha256 }],
    [actor.orgId, actor.userId, actor.projectId, { versionId: checklist.ref.versionId, expectedSha256: checklist.ref.sha256 }],
  ]);
  expect(prepared).toMatchObject({
    scope: request.scope,
    nda: { source: { versionId: nda.ref.versionId, sha256: nda.ref.sha256 }, obligations: ndaData.obligations },
    checklist: { source: { versionId: checklist.ref.versionId, sha256: checklist.ref.sha256 }, maxFixedDays: checklistData.maxFixedDays },
  });
});

it("refuses a foreign project, a repeated source and self-provided obligations without reads", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { checklist: request.nda })).resolves.toBeNull();
  await expect(prepare(read, { nda: { ...request.nda, obligations: ndaData.obligations } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("refuses missing access, stale evidence and incorrect bytes despite an unchanged claimed digest", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  read.mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce(checklist.snapshot);
  await expect(prepare(read)).resolves.toBeNull();
  read.mockResolvedValueOnce(nda.snapshot).mockRejectedValueOnce(new ProjectSourceVersionStale());
  await expect(prepare(read)).resolves.toBeNull();
  const changedBytes = Buffer.from(nda.snapshot.bytes);
  changedBytes[10] = (changedBytes[10] ?? 0) + 1;
  read.mockResolvedValueOnce({ ...nda.snapshot, bytes: changedBytes }).mockResolvedValueOnce(checklist.snapshot);
  await expect(prepare(read)).resolves.toBeNull();
});

it("derives the overlay from source and cannot substitute a different document jurisdiction", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  read.mockResolvedValueOnce(nda.snapshot).mockResolvedValueOnce(checklist.snapshot);
  await expect(prepare(read, { scope: { ...request.scope, jurisdiction: "CN" } })).resolves.toBeNull();
  const different = source("policy-cn", { ...checklistData, jurisdiction: "CN" });
  read.mockResolvedValueOnce(nda.snapshot).mockResolvedValueOnce(different.snapshot);
  await expect(prepare(read, { checklist: different.ref })).resolves.toMatchObject({ scope: { jurisdiction: "US" }, checklist: { jurisdiction: "CN" } });
});
