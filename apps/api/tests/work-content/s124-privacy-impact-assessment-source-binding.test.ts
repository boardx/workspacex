import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactPrivacyImpactAssessmentCandidate, prepareSyntheticPrivacyImpactAssessmentTrial } from "../../src/application/skill/prepare-privacy-impact-assessment-trial";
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
const scope = { projectId: actor.projectId, jurisdiction: "US", assessmentId: "assessment-a" };
const metadata = { syntheticOnly: true, jurisdiction: scope.jurisdiction };
const fields = [{ entryId: "e", fieldRef: "symbolic-ref", category: "aggregate", purposeId: null,
  necessity: "unverified", anchor: "field-L1" }];
const inventoryData = { ...metadata, kind: "privacy-field-inventory", assessmentId: scope.assessmentId, fields };
const inventory = source("inventory", inventoryData);
const purposes = [{ purposeId: "p1", permittedCategories: ["aggregate"], allowOptional: false, anchor: "purpose-L1" }];
const checklistData = { ...metadata, kind: "privacy-purpose-checklist", purposes };
const checklist = source("checklist", checklistData);
const request = {
  syntheticOnly: true, intent: "check-purpose-to-field-scope", compatibility: "S124-project-privacy-impact-v1",
  scope, inventory: inventory.ref, checklist: checklist.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], updates = {}) =>
  prepareSyntheticPrivacyImpactAssessmentTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...updates }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-privacy-impact-assessment/0.1.0.json", import.meta.url), "utf8"));
  const pinned: PinnedSkillContent = {
    stableName: "privacy-impact-assessment", name: "Privacy Impact Assessment", content: "", versionId: "local-s124",
    package: TrustedSkillPackage.parse({ skillId: "s124", versionId: "local-s124", files: pack.skills[0].files }),
  };
  return pinned;
};

it("matches the exact candidate content and owning version", () => {
  const pinned = pinnedCandidate();
  expect(isExactPrivacyImpactAssessmentCandidate(pinned)).toBe(true);
  expect(isExactPrivacyImpactAssessmentCandidate({ ...pinned, versionId: "other" })).toBe(false);
});

it("loads exact current inventory and purpose checklist under one authorized member", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(inventory.snapshot).mockResolvedValueOnce(checklist.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([inventory, checklist].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(prepared).toMatchObject({
    scope, inventory: { assessmentId: scope.assessmentId, fields,
      source: { versionId: inventory.ref.versionId, sha256: inventory.ref.sha256 } },
    checklist: { purposes, source: { versionId: checklist.ref.versionId, sha256: checklist.ref.sha256 } },
  });
});

it("blocks cross-project, repeated artifacts, and caller-selected fields or purposes", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { checklist: inventory.ref })).resolves.toBeNull();
  await expect(prepare(read, { inventory: { ...inventory.ref, fields } })).resolves.toBeNull();
  await expect(prepare(read, { checklist: { ...checklist.ref, purposes } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("binds assessment and jurisdiction to the source and retains wrong-table overlay for the candidate hold", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const mismatchedScope of [{ ...scope, assessmentId: "other" }, { ...scope, jurisdiction: "CN" }]) {
    read.mockResolvedValueOnce(inventory.snapshot).mockResolvedValueOnce(checklist.snapshot);
    await expect(prepare(read, { scope: mismatchedScope })).resolves.toBeNull();
  }
  const other = source("other-table", { ...checklistData, jurisdiction: "CN" });
  read.mockResolvedValueOnce(inventory.snapshot).mockResolvedValueOnce(other.snapshot);
  await expect(prepare(read, { checklist: other.ref })).resolves.toMatchObject({
    scope, checklist: { jurisdiction: "CN" },
  });
});

it("refuses stale, denied and altered purpose checklist bytes", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new Error("denied"), new ProjectSourceVersionStale()]) {
    read.mockResolvedValueOnce(inventory.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const bytes = Buffer.from(checklist.snapshot.bytes);
  bytes[6] = (bytes[6] ?? 0) + 1;
  read.mockResolvedValueOnce(inventory.snapshot).mockResolvedValueOnce({ ...checklist.snapshot, bytes });
  await expect(prepare(read)).resolves.toBeNull();
});
