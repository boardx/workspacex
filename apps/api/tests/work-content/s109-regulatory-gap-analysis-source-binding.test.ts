import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunExecutorPort, SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { AgentRunStore, PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactRegulatoryGapAnalysisCandidate, prepareSyntheticRegulatoryGapAnalysisTrial } from "../../src/application/skill/prepare-regulatory-gap-analysis-trial";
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
const asOf = "2026-11-30";
const checklist = source("checklist", {
  syntheticOnly: true, kind: "regulatory-gap-checklist", jurisdiction: "US",
  requirements: [{ requirementId: "requirement", controlId: "retention", effectiveFrom: "2026-11-01" }],
});
const fields = { controlId: "retention", observedOn: "2026-11-29", state: "unknown", anchor: "R4" };
const observation = source("observation", { syntheticOnly: true, kind: "control-observation", ...fields });
const registerData = {
  syntheticOnly: true, kind: "control-register", asOf, checklist: checklist.ref,
  entries: [{ source: observation.ref, controlId: "retention", anchor: "R4" }],
};
const controlRegister = source("register", registerData);
const request = {
  syntheticOnly: true, intent: "compare-controls-to-supplied-requirements", compatibility: "S109-project-control-gap-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US", asOf },
  checklist: checklist.ref, controlRegister: controlRegister.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticRegulatoryGapAnalysisTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-regulatory-gap-analysis/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    stableName: "regulatory-gap-analysis", name: "Regulatory Gap Analysis", content: "", versionId: "local-s109",
    package: TrustedSkillPackage.parse({ skillId: "s109", versionId: "local-s109", files: pack.skills[0].files }),
  };
  return candidate;
};

it("matches only the installed exact candidate package and version", () => {
  const candidate = pinnedCandidate();
  expect(isExactRegulatoryGapAnalysisCandidate(candidate)).toBe(true);
  expect(isExactRegulatoryGapAnalysisCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("reads all artifacts as the same member and preserves source-owned unknown state", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(controlRegister.snapshot).mockResolvedValueOnce(observation.snapshot);
  const result = await prepare(read);
  expect(read.mock.calls).toEqual([checklist, controlRegister, observation].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(result?.controlRegister.observations).toEqual([{
    ...fields, source: { versionId: observation.ref.versionId, sha256: observation.ref.sha256 },
  }]);
});

it("fails before deriving observations from a caller-selected project, date or inline facts", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { controlRegister: { ...request.controlRegister, observations: [fields] } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(controlRegister.snapshot);
  await expect(prepare(read, { scope: { ...request.scope, asOf: "2026-12-01" } })).resolves.toBeNull();
  expect(read).toHaveBeenCalledTimes(2);
});

it("rejects a register bound to a different checklist, a duplicated source or an incorrect anchor", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  const unbound = source("unbound", { ...registerData, checklist: { ...checklist.ref, sha256: "0".repeat(64) } });
  read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(unbound.snapshot);
  await expect(prepare(read, { controlRegister: unbound.ref })).resolves.toBeNull();
  for (const entries of [[registerData.entries[0], registerData.entries[0]], [{ ...registerData.entries[0], anchor: "other" }]]) {
    const changed = source("changed", { ...registerData, entries });
    read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(changed.snapshot).mockResolvedValueOnce(observation.snapshot);
    await expect(prepare(read, { controlRegister: changed.ref })).resolves.toBeNull();
  }
});

it("rejects denied, stale and altered observation bytes", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new Error("denied"), new ProjectSourceVersionStale()]) {
    read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(controlRegister.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const changed = Buffer.from(observation.snapshot.bytes);
  changed[6] = (changed[6] ?? 0) + 1;
  read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(controlRegister.snapshot)
    .mockResolvedValueOnce({ ...observation.snapshot, bytes: changed });
  await expect(prepare(read)).resolves.toBeNull();
});

it("rejects a submission without synthetic authority and accepts a matching server-selected scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(controlRegister.snapshot).mockResolvedValueOnce(observation.snapshot);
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

it("dispatches the exact immutable script and skips storage when indexed control observation access is revoked", async () => {
  const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
  const pinned = pinnedCandidate();
  const run = { id: "trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(request) };
  const sandbox = vi.fn(async (_input: unknown) => ({
    exitCode: 0, stdout: "draft", stderr: "", files: [{ name: "regulatory-control-gap.json", contentBase64: "e30=", sizeBytes: 2 }],
    timedOut: false, durationMs: 1,
  }));
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(controlRegister.snapshot).mockResolvedValueOnce(observation.snapshot)
    .mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(controlRegister.snapshot).mockRejectedValueOnce(new Error("revoked"));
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
  expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining("scripts/compare.cjs") }));
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(putOnce).not.toHaveBeenCalled();
  expect(succeed).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});
