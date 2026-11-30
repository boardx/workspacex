import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunExecutorPort, SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { AgentRunStore, PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactRegulatoryMonitoringCandidate, prepareSyntheticRegulatoryMonitoringTrial } from "../../src/application/skill/prepare-regulatory-monitoring-trial";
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
const notice = {
  noticeId: "report", topic: "reports", phase: "draft", statedEffectiveDate: null,
  textSha256: "a".repeat(64), anchor: "row",
};
const snapshot = { syntheticOnly: true, kind: "regulatory-notice-snapshot", jurisdiction: "US", coveredTopics: ["reports"], collectionComplete: true };
const baseline = source("base", { ...snapshot, observedOn: "2026-11-01", notices: [notice] });
const current = source("current", { ...snapshot, observedOn: "2026-11-30", collectionComplete: false, notices: [] });
const request = {
  syntheticOnly: true,
  intent: "compare-regulatory-notice-snapshots",
  compatibility: "S108-project-notice-snapshots-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US", topics: ["reports"] },
  baseline: baseline.ref,
  current: current.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticRegulatoryMonitoringTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-regulatory-monitoring/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    stableName: "regulatory-monitoring", name: "Regulatory Monitoring", content: "", versionId: "local-s108",
    package: TrustedSkillPackage.parse({ skillId: "s108", versionId: "local-s108", files: pack.skills[0].files }),
  };
  return candidate;
};

it("recognizes the exact installed version only", () => {
  const candidate = pinnedCandidate();
  expect(isExactRegulatoryMonitoringCandidate(candidate)).toBe(true);
  expect(isExactRegulatoryMonitoringCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("binds both native versions and leaves current completeness and dates to source data", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce(current.snapshot);
  const ready = await prepare(read);
  expect(read.mock.calls).toEqual([baseline, current].map(item =>
    [actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 }]));
  expect(ready).toMatchObject({
    scope: request.scope,
    baseline: { source: { versionId: baseline.ref.versionId, sha256: baseline.ref.sha256 }, notices: [notice], collectionComplete: true },
    current: { source: { versionId: current.ref.versionId, sha256: current.ref.sha256 }, observedOn: "2026-11-30", notices: [], collectionComplete: false },
  });
});

it("rejects untrusted projects, repeated source and caller-supplied collection claims", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { current: request.baseline })).resolves.toBeNull();
  await expect(prepare(read, { current: { ...request.current, collectionComplete: true } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects unsupported topic coverage and a reversed snapshot sequence", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce(current.snapshot);
  await expect(prepare(read, { scope: { ...request.scope, topics: ["reports", "uncovered"] } })).resolves.toBeNull();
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

it("rejects a submission without synthetic authority and accepts a matching server-selected scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce(current.snapshot);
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

it("dispatches the exact immutable script and skips storage when current snapshot access is revoked", async () => {
  const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
  const pinned = pinnedCandidate();
  const run = { id: "trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(request) };
  const sandbox = vi.fn(async (_input: unknown) => ({
    exitCode: 0, stdout: "draft", stderr: "", files: [{ name: "regulatory-snapshot-diff.json", contentBase64: "e30=", sizeBytes: 2 }],
    timedOut: false, durationMs: 1,
  }));
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce(current.snapshot)
    .mockResolvedValueOnce(baseline.snapshot).mockRejectedValueOnce(new Error("revoked"));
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
  expect(readCurrentBytes).toHaveBeenCalledTimes(4);
  expect(sandbox).toHaveBeenCalledTimes(1);
  expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining("scripts/compare.cjs") }));
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(putOnce).not.toHaveBeenCalled();
  expect(succeed).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});
