import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactPeopleAnalyticsCandidate, preparePeopleAnalyticsTrial, prepareSyntheticPeopleAnalyticsTrial } from "../../src/application/skill/prepare-people-analytics-trial";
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
const scope = { projectId: actor.projectId, jurisdiction: "US", periodId: "assessment-a" };
const metadata = { syntheticOnly: true, jurisdiction: scope.jurisdiction };
const measures = [{ metric: "training-participation", eligible: 20, observed: 12, anchor: "coverage-L1" }];
const snapshotData = { ...metadata, projectId: scope.projectId, kind: "people-analytics-aggregate-snapshot", periodId: scope.periodId, measures };
const snapshot = source("snapshot", snapshotData);
const definitions = [{ metric: "training-participation", targetBasisPoints: 6000, anchor: "policy-L1" }];
const policyData = { ...metadata, projectId: scope.projectId, kind: "people-analytics-metric-policy", minimumCohort: 10, definitions };
const policy = source("policy", policyData);
const request = {
  syntheticOnly: true, intent: "compare-aggregate-coverage", compatibility: "S136-project-people-analytics-v1",
  scope, snapshot: snapshot.ref, policy: policy.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], updates = {}) =>
  prepareSyntheticPeopleAnalyticsTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...updates }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-people-analytics/0.1.0.json", import.meta.url), "utf8"));
  const pinned: PinnedSkillContent = {
    stableName: "people-analytics", name: "People Analytics", content: "", versionId: "local-s136",
    package: TrustedSkillPackage.parse({ skillId: "s136", versionId: "local-s136", files: pack.skills[0].files }),
  };
  return pinned;
};

it("matches the exact candidate content and owning version", () => {
  const pinned = pinnedCandidate();
  expect(isExactPeopleAnalyticsCandidate(pinned)).toBe(true);
  expect(isExactPeopleAnalyticsCandidate({ ...pinned, versionId: "other" })).toBe(false);
});

it("loads exact current snapshot and impact policy under one authorized member", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(snapshot.snapshot).mockResolvedValueOnce(policy.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([snapshot, policy].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(prepared).toMatchObject({
    scope, snapshot: { periodId: scope.periodId, measures,
      source: { versionId: snapshot.ref.versionId, sha256: snapshot.ref.sha256 } },
    policy: { definitions, source: { versionId: policy.ref.versionId, sha256: policy.ref.sha256 } },
  });
});

it("blocks cross-project, repeated artifacts, and caller-selected measures or definitions", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { policy: snapshot.ref })).resolves.toBeNull();
  await expect(prepare(read, { snapshot: { ...snapshot.ref, measures } })).resolves.toBeNull();
  await expect(prepare(read, { policy: { ...policy.ref, definitions } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("binds period and jurisdiction to the source and retains wrong-table overlay for the candidate hold", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const mismatchedScope of [{ ...scope, periodId: "other" }, { ...scope, jurisdiction: "CN" }]) {
    read.mockResolvedValueOnce(snapshot.snapshot).mockResolvedValueOnce(policy.snapshot);
    await expect(prepare(read, { scope: mismatchedScope })).resolves.toBeNull();
  }
  const other = source("other-policy", { ...policyData, jurisdiction: "CN" });
  read.mockResolvedValueOnce(snapshot.snapshot).mockResolvedValueOnce(other.snapshot);
  await expect(prepare(read, { policy: other.ref })).resolves.toMatchObject({
    scope, policy: { jurisdiction: "CN" },
  });
});

it("refuses stale, denied and altered impact policy bytes", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new Error("denied"), new ProjectSourceVersionStale()]) {
    read.mockResolvedValueOnce(snapshot.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const bytes = Buffer.from(policy.snapshot.bytes);
  bytes[6] = (bytes[6] ?? 0) + 1;
  read.mockResolvedValueOnce(snapshot.snapshot).mockResolvedValueOnce({ ...policy.snapshot, bytes });
  await expect(prepare(read)).resolves.toBeNull();
});

it("requires trusted synthetic context before performing any project reads", async () => {
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  const input = JSON.stringify(request);
  await expect(preparePeopleAnalyticsTrial(undefined, { readCurrentBytes }, actor, input)).resolves.toBeNull();
  await expect(preparePeopleAnalyticsTrial({ resolveProject: async () => "other" }, { readCurrentBytes }, actor, input)).resolves.toBeNull();
  expect(readCurrentBytes).not.toHaveBeenCalled();
  readCurrentBytes.mockResolvedValueOnce(snapshot.snapshot).mockResolvedValueOnce(policy.snapshot);
  await expect(preparePeopleAnalyticsTrial({ resolveProject: async () => actor.projectId }, { readCurrentBytes }, actor, input)).resolves.toMatchObject({ scope });
});

it("refuses a different source artifact even when the returned version and bytes match", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(snapshot.snapshot)
    .mockResolvedValueOnce({ ...policy.snapshot, metadata: { ...policy.snapshot.metadata, artifactId: "other-policy" } });
  await expect(prepare(read)).resolves.toBeNull();
});

it("rejects a foreign project marker or individual employee data in authorized files", async () => {
  for (const data of [{ ...snapshotData, projectId: "other" }, {
    ...snapshotData, measures: [{ ...measures[0], employeeId: "individual" }],
  }]) {
    const invalid = source("snapshot", data);
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
      .mockResolvedValueOnce(invalid.snapshot).mockResolvedValueOnce(policy.snapshot);
    await expect(prepare(read, { snapshot: invalid.ref })).resolves.toBeNull();
  }
});

it("refuses current policy bytes that attempt to lower the minimum cohort", async () => {
  const weakPolicy = source("policy", { ...policyData, minimumCohort: 4 });
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(snapshot.snapshot).mockResolvedValueOnce(weakPolicy.snapshot);
  await expect(prepare(read, { policy: weakPolicy.ref })).resolves.toBeNull();
});
