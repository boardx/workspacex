import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactMatterManagementCandidate, prepareSyntheticMatterManagementTrial } from "../../src/application/skill/prepare-matter-management-trial";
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
const checklist = source("checklist", {
  syntheticOnly: true, kind: "matter-stage-checklist", jurisdiction: "US",
  initialStage: "intake", allowedTransitions: [{ from: "intake", to: "review" }],
});
const fields = { sequence: 1, from: "intake", to: "review", occurredOn: "2026-11-30", anchor: "R4" };
const observation = source("observation", { syntheticOnly: true, kind: "matter-stage-event", matterId: "matter", ...fields });
const indexData = {
  syntheticOnly: true, kind: "matter-history", matterId: "matter", reportedStage: "review", checklist: checklist.ref,
  entries: [{ source: observation.ref, sequence: 1, anchor: "R4" }],
};
const history = source("register", indexData);
const request = {
  syntheticOnly: true, intent: "review-supplied-matter-timeline", compatibility: "S113-project-matter-history-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US", matterId: "matter" },
  checklist: checklist.ref, history: history.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticMatterManagementTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-matter-management/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    stableName: "matter-management", name: "Matter Management", content: "", versionId: "local-s113",
    package: TrustedSkillPackage.parse({ skillId: "s113", versionId: "local-s113", files: pack.skills[0].files }),
  };
  return candidate;
};

it("matches only the installed exact candidate package and version", () => {
  const candidate = pinnedCandidate();
  expect(isExactMatterManagementCandidate(candidate)).toBe(true);
  expect(isExactMatterManagementCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("reads all artifacts as the same member and preserves source-owned sequence and dates", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(history.snapshot).mockResolvedValueOnce(observation.snapshot);
  const result = await prepare(read);
  expect(read.mock.calls).toEqual([checklist, history, observation].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(result?.history.events).toEqual([{
    ...fields, source: { versionId: observation.ref.versionId, sha256: observation.ref.sha256 },
  }]);
});

it("fails before deriving observations from a caller-selected project or inline facts", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { history: { ...request.history, events: [fields] } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects an index bound to a different checklist, a duplicated source or an incorrect anchor", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  const unbound = source("unbound", { ...indexData, checklist: { ...checklist.ref, sha256: "0".repeat(64) } });
  read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(unbound.snapshot);
  await expect(prepare(read, { history: unbound.ref })).resolves.toBeNull();
  for (const entries of [[indexData.entries[0], indexData.entries[0]], [{ ...indexData.entries[0], anchor: "other" }]]) {
    const changed = source("changed", { ...indexData, entries });
    read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(changed.snapshot).mockResolvedValueOnce(observation.snapshot);
    await expect(prepare(read, { history: changed.ref })).resolves.toBeNull();
  }
});

it("rejects denied, stale and altered event bytes", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new Error("denied"), new ProjectSourceVersionStale()]) {
    read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(history.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const changed = Buffer.from(observation.snapshot.bytes);
  changed[6] = (changed[6] ?? 0) + 1;
  read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(history.snapshot)
    .mockResolvedValueOnce({ ...observation.snapshot, bytes: changed });
  await expect(prepare(read)).resolves.toBeNull();
});
