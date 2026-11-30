import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactRenewalRadarCandidate, prepareRenewalRadarTrial, prepareSyntheticRenewalRadarTrial } from "../../src/application/skill/prepare-renewal-radar-trial";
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
const scope = { projectId: actor.projectId, asOf: "2026-01-01", windowDays: 120 };
const metadata = { syntheticOnly: true, projectId: scope.projectId };
const contracts = [{ contractId: "contract", expiresOn: "2026-04-01", autoRenews: true, noticeDays: 60, signal: "health-red", anchor: "renewal-L1" }];
const snapshotData = { ...metadata, kind: "renewal-contract-snapshot", asOf: scope.asOf, contracts };
const snapshot = source("snapshot", snapshotData);
const policyData = { ...metadata, kind: "renewal-lead-policy", internalLeadDays: 10, procurementLeadDays: 30 };
const policy = source("policy", policyData);
const request = {
  syntheticOnly: true, mode: "radar", compatibility: "S033-project-renewal-radar-v1",
  scope, snapshot: snapshot.ref, policy: policy.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], updates = {}) =>
  prepareSyntheticRenewalRadarTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...updates }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-renewal-radar/1.1.0.json", import.meta.url), "utf8"));
  const pinned: PinnedSkillContent = {
    stableName: "renewal-radar", name: "Renewal Radar", content: "", versionId: "local-s033",
    package: TrustedSkillPackage.parse({ skillId: "s033", versionId: "local-s033", files: pack.skills[0].files }),
  };
  return pinned;
};

it("matches the exact candidate content and owning version", () => {
  const pinned = pinnedCandidate();
  expect(isExactRenewalRadarCandidate(pinned)).toBe(true);
  expect(isExactRenewalRadarCandidate({ ...pinned, versionId: "other" })).toBe(false);
});

it("loads exact current snapshot and impact policy under one authorized member", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(snapshot.snapshot).mockResolvedValueOnce(policy.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([snapshot, policy].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(prepared).toMatchObject({
    scope, snapshot: { contracts,
      source: { versionId: snapshot.ref.versionId, sha256: snapshot.ref.sha256 } },
    policy: { internalLeadDays: 10, procurementLeadDays: 30, source: { versionId: policy.ref.versionId, sha256: policy.ref.sha256 } },
  });
});

it("blocks cross-project, repeated artifacts, and caller-selected contracts or targets", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { policy: snapshot.ref })).resolves.toBeNull();
  await expect(prepare(read, { snapshot: { ...snapshot.ref, contracts } })).resolves.toBeNull();
  await expect(prepare(read, { policy: { ...policy.ref, internalLeadDays: 0 } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("binds the snapshot date to the requested reporting date", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(snapshot.snapshot).mockResolvedValueOnce(policy.snapshot);
  await expect(prepare(read, { scope: { ...scope, asOf: "2026-01-02" } })).resolves.toBeNull();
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
  await expect(prepareRenewalRadarTrial(undefined, { readCurrentBytes }, actor, input)).resolves.toBeNull();
  await expect(prepareRenewalRadarTrial({ resolveProject: async () => "other" }, { readCurrentBytes }, actor, input)).resolves.toBeNull();
  expect(readCurrentBytes).not.toHaveBeenCalled();
  readCurrentBytes.mockResolvedValueOnce(snapshot.snapshot).mockResolvedValueOnce(policy.snapshot);
  await expect(prepareRenewalRadarTrial({ resolveProject: async () => actor.projectId }, { readCurrentBytes }, actor, input)).resolves.toMatchObject({ scope });
});

it("refuses a different source artifact even when the returned version and bytes match", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(snapshot.snapshot)
    .mockResolvedValueOnce({ ...policy.snapshot, metadata: { ...policy.snapshot.metadata, artifactId: "other-policy" } });
  await expect(prepare(read)).resolves.toBeNull();
});

it("rejects a foreign project marker or account names in authorized files", async () => {
  for (const data of [{ ...snapshotData, projectId: "other" }, {
    ...snapshotData, contracts: [{ ...contracts[0], customerName: "named-business" }],
  }]) {
    const invalid = source("snapshot", data);
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
      .mockResolvedValueOnce(invalid.snapshot).mockResolvedValueOnce(policy.snapshot);
    await expect(prepare(read, { snapshot: invalid.ref })).resolves.toBeNull();
  }
});
