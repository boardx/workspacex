import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactPolicyDraftingCandidate, prepareSyntheticPolicyDraftingTrial } from "../../src/application/skill/prepare-policy-drafting-trial";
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
const section = { sectionId: "scope", text: "Baseline wording.", anchor: "L1" };
const scope = { projectId: actor.projectId, jurisdiction: "US", policyId: "policy-a" };
const metadata = { syntheticOnly: true, jurisdiction: scope.jurisdiction, policyId: scope.policyId };
const baseline = source("baseline", { ...metadata, kind: "policy-baseline", sections: [section] });
const changes = [{ sectionId: "scope", intent: "replace", proposedText: "Candidate wording.",
  expectedTextSha256: computeContentHash(Buffer.from(section.text)), anchor: "L3" }];
const briefData = { ...metadata, kind: "policy-change-brief", baseline: baseline.ref, changes };
const brief = source("brief", briefData);
const request = {
  syntheticOnly: true, intent: "assemble-policy-review-draft", compatibility: "S111-project-policy-draft-v1",
  scope, baseline: baseline.ref, changeBrief: brief.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], updates = {}) =>
  prepareSyntheticPolicyDraftingTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...updates }));

it("matches the exact candidate content and owning version", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-policy-drafting/0.1.0.json", import.meta.url), "utf8"));
  const pinned: PinnedSkillContent = {
    stableName: "policy-drafting", name: "Policy Drafting", content: "", versionId: "local-s111",
    package: TrustedSkillPackage.parse({ skillId: "s111", versionId: "local-s111", files: pack.skills[0].files }),
  };
  expect(isExactPolicyDraftingCandidate(pinned)).toBe(true);
  expect(isExactPolicyDraftingCandidate({ ...pinned, versionId: "other" })).toBe(false);
});

it("loads both authorized current versions and retains only source-owned draft inputs", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce(brief.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([baseline, brief].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(prepared).toMatchObject({
    scope, baseline: { sections: [section], source: { versionId: baseline.ref.versionId, sha256: baseline.ref.sha256 } },
    changeBrief: { baselineVersionId: baseline.ref.versionId, changes, source: { versionId: brief.ref.versionId, sha256: brief.ref.sha256 } },
  });
});

it("blocks a mismatched project, repeated artifact or caller-supplied text before reading", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { changeBrief: baseline.ref })).resolves.toBeNull();
  await expect(prepare(read, { changeBrief: { ...brief.ref, changes } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("does not accept a brief targeting even a same-named baseline with a different digest", async () => {
  const wrong = source("wrong-brief", { ...briefData, baseline: { ...baseline.ref, sha256: "0".repeat(64) } });
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce(wrong.snapshot);
  await expect(prepare(read, { changeBrief: wrong.ref })).resolves.toBeNull();
});

it("refuses stale, denied and altered evidence", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new Error("denied"), new ProjectSourceVersionStale()]) {
    read.mockResolvedValueOnce(baseline.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const bytes = Buffer.from(brief.snapshot.bytes);
  bytes[6] = (bytes[6] ?? 0) + 1;
  read.mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce({ ...brief.snapshot, bytes });
  await expect(prepare(read)).resolves.toBeNull();
});
