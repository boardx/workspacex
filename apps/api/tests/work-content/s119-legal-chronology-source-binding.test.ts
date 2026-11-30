import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactLegalChronologyCandidate, prepareSyntheticLegalChronologyTrial } from "../../src/application/skill/prepare-legal-chronology-trial";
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
const eventIndex = source("events", {
  syntheticOnly: true, kind: "chronology-event-index", jurisdiction: "US", matterId: "matter",
  events: [{ eventId: "review", label: "Synthetic review" }],
});
const fields = { eventId: "review", statedOn: null, anchor: "R4" };
const observation = source("statement", { syntheticOnly: true, kind: "chronology-date-statement", matterId: "matter", ...fields });
const indexData = {
  syntheticOnly: true, kind: "chronology-evidence-index", eventIndex: eventIndex.ref,
  entries: [{ source: observation.ref, eventId: "review", anchor: "R4" }],
};
const evidence = source("evidence", indexData);
const request = {
  syntheticOnly: true, intent: "organize-supplied-chronology-evidence", compatibility: "S119-project-chronology-evidence-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US", matterId: "matter" },
  eventIndex: eventIndex.ref, evidence: evidence.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticLegalChronologyTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-legal-chronology/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    stableName: "legal-chronology", name: "Legal Chronology", content: "", versionId: "local-s119",
    package: TrustedSkillPackage.parse({ skillId: "s119", versionId: "local-s119", files: pack.skills[0].files }),
  };
  return candidate;
};

it("matches only the installed exact candidate package and version", () => {
  const candidate = pinnedCandidate();
  expect(isExactLegalChronologyCandidate(candidate)).toBe(true);
  expect(isExactLegalChronologyCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("reads all artifacts as the same member and preserves source-owned unknown dates", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(eventIndex.snapshot).mockResolvedValueOnce(evidence.snapshot).mockResolvedValueOnce(observation.snapshot);
  const result = await prepare(read);
  expect(read.mock.calls).toEqual([eventIndex, evidence, observation].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(result?.evidence.statements).toEqual([{
    ...fields, source: { versionId: observation.ref.versionId, sha256: observation.ref.sha256 },
  }]);
});

it("fails before deriving observations from a caller-selected project or inline facts", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { evidence: { ...request.evidence, statements: [fields] } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects an index bound to a different event index, a duplicated source or an incorrect anchor", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  const unbound = source("unbound", { ...indexData, eventIndex: { ...eventIndex.ref, sha256: "0".repeat(64) } });
  read.mockResolvedValueOnce(eventIndex.snapshot).mockResolvedValueOnce(unbound.snapshot);
  await expect(prepare(read, { evidence: unbound.ref })).resolves.toBeNull();
  for (const entries of [[indexData.entries[0], indexData.entries[0]], [{ ...indexData.entries[0], anchor: "other" }]]) {
    const changed = source("changed", { ...indexData, entries });
    read.mockResolvedValueOnce(eventIndex.snapshot).mockResolvedValueOnce(changed.snapshot).mockResolvedValueOnce(observation.snapshot);
    await expect(prepare(read, { evidence: changed.ref })).resolves.toBeNull();
  }
});

it("rejects denied, stale and altered statement bytes", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new Error("denied"), new ProjectSourceVersionStale()]) {
    read.mockResolvedValueOnce(eventIndex.snapshot).mockResolvedValueOnce(evidence.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const changed = Buffer.from(observation.snapshot.bytes);
  changed[6] = (changed[6] ?? 0) + 1;
  read.mockResolvedValueOnce(eventIndex.snapshot).mockResolvedValueOnce(evidence.snapshot)
    .mockResolvedValueOnce({ ...observation.snapshot, bytes: changed });
  await expect(prepare(read)).resolves.toBeNull();
});
