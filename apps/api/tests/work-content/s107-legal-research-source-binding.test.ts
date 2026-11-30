import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactLegalResearchCandidate, prepareSyntheticLegalResearchTrial } from "../../src/application/skill/prepare-legal-research-trial";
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
const fixtureScope = { syntheticOnly: true, useScope: "closed-synthetic-research", license: "CC0-1.0" };
const asOf = "2026-11-30";
const plan = source("plan", {
  ...fixtureScope, sourceType: "research-plan", jurisdiction: "US", asOf,
  issues: [{ issueId: "notice", requiredKinds: ["rule-record"] }],
});
const recordData = {
  ...fixtureScope, sourceType: "research-record", issueId: "notice", jurisdiction: "US",
  effectiveFrom: "2026-01-01", effectiveUntil: null, position: "context", kind: "rule-record",
  anchor: { blockId: "L4", quote: "Synthetic record of notice procedures." },
};
const record = source("record", recordData);
const corpusData = {
  ...fixtureScope, sourceType: "research-corpus", researchPlan: plan.ref,
  entries: [{ source: record.ref, issueId: "notice", blockId: "L4" }],
};
const corpus = source("corpus", corpusData);
const request = {
  syntheticOnly: true,
  compatibility: "S107-project-closed-corpus-v1",
  intent: "check-closed-corpus-research-evidence",
  scope: { projectId: actor.projectId, jurisdiction: "US", asOf },
  researchPlan: plan.ref,
  corpus: corpus.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticLegalResearchTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

it("recognizes the exact immutable installed candidate only", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-legal-research/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    stableName: "legal-research", name: "Legal Research", content: "", versionId: "local-s107",
    package: TrustedSkillPackage.parse({ skillId: "s107", versionId: "local-s107", files: pack.skills[0].files }),
  };
  expect(isExactLegalResearchCandidate(candidate)).toBe(true);
  expect(isExactLegalResearchCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("reads and validates all three current versions and the exact indexed source anchor", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(corpus.snapshot).mockResolvedValueOnce(record.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([plan, corpus, record].map(item =>
    [actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 }]));
  expect(prepared?.corpus.records).toEqual([{
    source: { versionId: record.ref.versionId, sha256: record.ref.sha256 },
    issueId: "notice", jurisdiction: "US", effectiveFrom: "2026-01-01", effectiveUntil: null,
    kind: "rule-record", position: "context", anchor: recordData.anchor,
  }]);
});

it("rejects caller scope, inline records, and a changed as-of date or plan binding", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { corpus: { ...request.corpus, records: [recordData] } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(corpus.snapshot);
  await expect(prepare(read, { scope: { ...request.scope, asOf: "2026-12-01" } })).resolves.toBeNull();
  const wrongCorpus = source("wrong-corpus", { ...corpusData, researchPlan: { ...plan.ref, sha256: "0".repeat(64) } });
  read.mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(wrongCorpus.snapshot);
  await expect(prepare(read, { corpus: wrongCorpus.ref })).resolves.toBeNull();
  expect(read).toHaveBeenCalledTimes(4);
});

it("fails closed for missing fixture license, unsupported use, or nonmatching source anchor", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const data of [
    { ...recordData, license: undefined },
    { ...recordData, useScope: "other" },
    { ...recordData, anchor: { ...recordData.anchor, blockId: "L99" } },
  ]) {
    const bad = source("bad-record", data);
    const badCorpus = source("bad-corpus", { ...corpusData, entries: [{ ...corpusData.entries[0], source: bad.ref }] });
    read.mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(badCorpus.snapshot).mockResolvedValueOnce(bad.snapshot);
    await expect(prepare(read, { corpus: badCorpus.ref })).resolves.toBeNull();
  }
});

it("cannot derive a record from stale, denied or byte-altered material", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new ProjectSourceVersionStale(), new Error("denied")]) {
    read.mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(corpus.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const changedBytes = Buffer.from(record.snapshot.bytes);
  changedBytes[5] = (changedBytes[5] ?? 0) + 1;
  read.mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(corpus.snapshot)
    .mockResolvedValueOnce({ ...record.snapshot, bytes: changedBytes });
  await expect(prepare(read)).resolves.toBeNull();
});
