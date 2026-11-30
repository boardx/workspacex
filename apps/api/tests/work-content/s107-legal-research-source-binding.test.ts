import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunExecutorPort, SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { AgentRunStore, PinnedSkillContent } from "../../src/application/agent-run/ports";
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

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-legal-research/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    stableName: "legal-research", name: "Legal Research", content: "", versionId: "local-s107",
    package: TrustedSkillPackage.parse({ skillId: "s107", versionId: "local-s107", files: pack.skills[0].files }),
  };
  return candidate;
};

it("recognizes the exact immutable installed candidate only", () => {
  const candidate = pinnedCandidate();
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

it("rejects a submission without synthetic authority and accepts a matching server-selected scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(corpus.snapshot).mockResolvedValueOnce(record.snapshot);
  const enqueue = vi.fn();
  const kick = vi.fn();
  const resolveProject = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(actor.projectId);
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn().mockResolvedValue([pinned]) } as unknown as AgentRunStore,
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as IdentityRepository,
    { enqueue } as unknown as SkillTrialRunStore, { kick } as SkillTrialRunExecutorPort, {} as LoggerPort,
    { readCurrentBytes }, {} as ObjectStore, { resolveProject },
  );
  const submit = () => controller.trialRun(actor, pinned.versionId, { versionId: pinned.versionId, sampleInput: JSON.stringify(request) });
  await expect(submit()).rejects.toMatchObject({ status: 404 });
  expect(enqueue).not.toHaveBeenCalled();
  expect(readCurrentBytes).not.toHaveBeenCalled();
  await expect(submit()).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(resolveProject).toHaveBeenLastCalledWith({ orgId: actor.orgId, userId: actor.userId });
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(kick).toHaveBeenCalledWith(actor.orgId);
});

it("dispatches the exact immutable script and skips storage when indexed corpus record access is revoked", async () => {
  const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
  const pinned = pinnedCandidate();
  const run = { id: "trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(request) };
  const sandbox = vi.fn(async (_input: unknown) => ({
    exitCode: 0, stdout: "draft", stderr: "", files: [{ name: "legal-research-evidence.json", contentBase64: "e30=", sizeBytes: 2 }],
    timedOut: false, durationMs: 1,
  }));
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(corpus.snapshot).mockResolvedValueOnce(record.snapshot)
    .mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(corpus.snapshot).mockRejectedValueOnce(new Error("revoked"));
  const putOnce = vi.fn();
  const complete = vi.fn();
  const succeed = vi.fn();
  const fail = vi.fn();
  const deps = {
    store: { claimQueued: async () => [run], succeed, fail },
    runs: { readPinnedSkills: async () => [pinned] },
    model: { complete }, sandbox: { run: sandbox }, objects: { putOnce }, projectSources: { readCurrentBytes },
    modelProvider: "test", modelId: "enabled-model", log: () => undefined,
  } as unknown as ExecuteTrialRunDeps;

  await executeQueuedTrialRuns(deps, { orgId: actor.orgId });
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(sandbox).not.toHaveBeenCalled();
  expect(readCurrentBytes).not.toHaveBeenCalled();

  fail.mockClear();
  const resolveProject = vi.fn().mockResolvedValue(actor.projectId);
  await executeQueuedTrialRuns({ ...deps, syntheticTrialProject: { resolveProject } }, { orgId: actor.orgId });
  expect(resolveProject).toHaveBeenCalledTimes(2);
  expect(readCurrentBytes).toHaveBeenCalledTimes(6);
  expect(sandbox).toHaveBeenCalledTimes(1);
  expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining("scripts/check.cjs") }));
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(putOnce).not.toHaveBeenCalled();
  expect(succeed).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});
