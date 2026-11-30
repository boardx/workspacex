import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactVendorAgreementReviewCandidate, prepareSyntheticVendorAgreementReviewTrial } from "../../src/application/skill/prepare-vendor-agreement-review-trial";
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
const agreementData = {
  syntheticOnly: true, kind: "agreement", jurisdiction: "US",
  commitments: [{ serviceId: "api", window: "calendar-month", uptimeBps: 9990, anchor: { blockId: "L4", quote: "API: 9990 basis points." } }],
  renewal: { automatic: true, noticeDays: 45, anchor: { blockId: "L8", quote: "Notice: 45 days." } },
};
const checklistData = {
  syntheticOnly: true, kind: "checklist", jurisdiction: "US",
  services: [{ serviceId: "api", window: "calendar-month", minUptimeBps: 9990 }], maxNoticeDays: 30,
};
const agreement = source("agreement", agreementData);
const checklist = source("checklist", checklistData);
const request = {
  syntheticOnly: true,
  intent: "triage-vendor-service-commitments",
  compatibility: "S105-project-vendor-agreement-review-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US" },
  agreement: agreement.ref,
  checklist: checklist.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticVendorAgreementReviewTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-vendor-agreement-review/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    versionId: "local-s105", name: "Vendor Agreement Review", content: "", stableName: "vendor-agreement-review",
    package: TrustedSkillPackage.parse({ skillId: "s105", versionId: "local-s105", files: pack.skills[0].files }),
  };
  return candidate;
};

it("selects only the exact installed candidate", () => {
  const candidate = pinnedCandidate();
  expect(isExactVendorAgreementReviewCandidate(candidate)).toBe(true);
  expect(isExactVendorAgreementReviewCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("reads both current sources under the same authorized actor and binds normalized commitments and checklist thresholds", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(agreement.snapshot).mockResolvedValueOnce(checklist.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([
    [actor.orgId, actor.userId, actor.projectId, { versionId: agreement.ref.versionId, expectedSha256: agreement.ref.sha256 }],
    [actor.orgId, actor.userId, actor.projectId, { versionId: checklist.ref.versionId, expectedSha256: checklist.ref.sha256 }],
  ]);
  expect(prepared).toMatchObject({
    scope: request.scope,
    agreement: { source: { versionId: agreement.ref.versionId, sha256: agreement.ref.sha256 }, commitments: agreementData.commitments },
    checklist: { source: { versionId: checklist.ref.versionId, sha256: checklist.ref.sha256 }, maxNoticeDays: checklistData.maxNoticeDays },
  });
});

it("refuses a foreign project, a repeated source and self-provided commitments without reads", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { checklist: request.agreement })).resolves.toBeNull();
  await expect(prepare(read, { agreement: { ...request.agreement, commitments: agreementData.commitments } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("refuses missing access, stale evidence and incorrect bytes despite an unchanged claimed digest", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  read.mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce(checklist.snapshot);
  await expect(prepare(read)).resolves.toBeNull();
  read.mockResolvedValueOnce(agreement.snapshot).mockRejectedValueOnce(new ProjectSourceVersionStale());
  await expect(prepare(read)).resolves.toBeNull();
  const changedBytes = Buffer.from(agreement.snapshot.bytes);
  changedBytes[10] = (changedBytes[10] ?? 0) + 1;
  read.mockResolvedValueOnce({ ...agreement.snapshot, bytes: changedBytes }).mockResolvedValueOnce(checklist.snapshot);
  await expect(prepare(read)).resolves.toBeNull();
});

it("derives the overlay from source and cannot substitute a different document jurisdiction", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  read.mockResolvedValueOnce(agreement.snapshot).mockResolvedValueOnce(checklist.snapshot);
  await expect(prepare(read, { scope: { ...request.scope, jurisdiction: "CN" } })).resolves.toBeNull();
  const different = source("policy-cn", { ...checklistData, jurisdiction: "CN" });
  read.mockResolvedValueOnce(agreement.snapshot).mockResolvedValueOnce(different.snapshot);
  await expect(prepare(read, { checklist: different.ref })).resolves.toMatchObject({ scope: { jurisdiction: "US" }, checklist: { jurisdiction: "CN" } });
});
