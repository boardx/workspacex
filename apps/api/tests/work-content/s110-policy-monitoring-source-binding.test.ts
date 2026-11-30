import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactPolicyMonitoringCandidate, prepareSyntheticPolicyMonitoringTrial } from "../../src/application/skill/prepare-policy-monitoring-trial";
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
const section = { sectionId: "reports", textSha256: "a".repeat(64), anchor: "row", controlIds: null };
const snapshot = { syntheticOnly: true, kind: "internal-policy-revision", jurisdiction: "US", policyId: "policy", inventoryComplete: true };
const baseline = source("base", { ...snapshot, revisedOn: "2026-11-01", sections: [section] });
const current = source("current", { ...snapshot, revisedOn: "2026-11-30", inventoryComplete: false, sections: [] });
const request = {
  syntheticOnly: true,
  intent: "compare-internal-policy-revisions",
  compatibility: "S110-project-policy-revisions-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US", policyId: "policy" },
  baseline: baseline.ref,
  current: current.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticPolicyMonitoringTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-policy-monitoring/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    stableName: "policy-monitoring", name: "Policy Monitoring", content: "", versionId: "local-s110",
    package: TrustedSkillPackage.parse({ skillId: "s110", versionId: "local-s110", files: pack.skills[0].files }),
  };
  return candidate;
};

it("recognizes the exact installed version only", () => {
  const candidate = pinnedCandidate();
  expect(isExactPolicyMonitoringCandidate(candidate)).toBe(true);
  expect(isExactPolicyMonitoringCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("binds both native versions and leaves current completeness and dates to source data", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce(current.snapshot);
  const ready = await prepare(read);
  expect(read.mock.calls).toEqual([baseline, current].map(item =>
    [actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 }]));
  expect(ready).toMatchObject({
    scope: request.scope,
    baseline: { source: { versionId: baseline.ref.versionId, sha256: baseline.ref.sha256 }, sections: [section], inventoryComplete: true },
    current: { source: { versionId: current.ref.versionId, sha256: current.ref.sha256 }, revisedOn: "2026-11-30", sections: [], inventoryComplete: false },
  });
});

it("rejects untrusted projects, repeated source and caller-supplied inventory claims", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { current: request.baseline })).resolves.toBeNull();
  await expect(prepare(read, { current: { ...request.current, inventoryComplete: true } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects cross-policy selection and a reversed snapshot sequence", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce(current.snapshot);
  await expect(prepare(read, { scope: { ...request.scope, policyId: "other" } })).resolves.toBeNull();
  read.mockResolvedValueOnce(current.snapshot).mockResolvedValueOnce(baseline.snapshot);
  await expect(prepare(read, { baseline: current.ref, current: baseline.ref })).resolves.toBeNull();
});

it("rejects revoked, stale or byte-altered artifact evidence", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new Error("denied"), new ProjectSourceVersionStale()]) {
    read.mockResolvedValueOnce(baseline.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const changedBytes = Buffer.from(current.snapshot.bytes);
  changedBytes[5] = (changedBytes[5] ?? 0) + 1;
  read.mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce({ ...current.snapshot, bytes: changedBytes });
  await expect(prepare(read)).resolves.toBeNull();
});
