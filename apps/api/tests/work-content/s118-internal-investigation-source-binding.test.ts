import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { AgentRunStore, PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactInternalInvestigationCandidate, prepareSyntheticInternalInvestigationTrial } from "../../src/application/skill/prepare-internal-investigation-trial";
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
const plan = source("plan", {
  syntheticOnly: true, kind: "investigation-plan", jurisdiction: "US", investigationId: "matter",
  issues: [{ issueId: "review", label: "Synthetic review" }],
});
const fields = { issueId: "review", relation: "context", custody: "unverified", originRef: "synthetic-origin", anchor: "R4" };
const observation = source("statement", { syntheticOnly: true, kind: "investigation-evidence-statement", investigationId: "matter", ...fields });
const indexData = {
  syntheticOnly: true, kind: "investigation-evidence-index", plan: plan.ref,
  entries: [{ source: observation.ref, issueId: "review", anchor: "R4" }],
};
const evidence = source("evidence", indexData);
const request = {
  syntheticOnly: true, intent: "organize-investigation-evidence", compatibility: "S118-project-investigation-evidence-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US", investigationId: "matter" },
  plan: plan.ref, evidenceIndex: evidence.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticInternalInvestigationTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-internal-investigation/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    stableName: "internal-investigation", name: "Internal Investigation", content: "", versionId: "local-s118",
    package: TrustedSkillPackage.parse({ skillId: "s118", versionId: "local-s118", files: pack.skills[0].files }),
  };
  return candidate;
};

it("matches only the installed exact candidate package and version", () => {
  const candidate = pinnedCandidate();
  expect(isExactInternalInvestigationCandidate(candidate)).toBe(true);
  expect(isExactInternalInvestigationCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("reads all artifacts as the same member and preserves source-owned custody uncertainty", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(evidence.snapshot).mockResolvedValueOnce(observation.snapshot);
  const result = await prepare(read);
  expect(read.mock.calls).toEqual([plan, evidence, observation].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(result?.evidenceIndex.entries).toEqual([{
    ...fields, source: { versionId: observation.ref.versionId, sha256: observation.ref.sha256 },
  }]);
});

it("fails before deriving observations from a caller-selected project or inline facts", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { evidenceIndex: { ...request.evidenceIndex, entries: [fields] } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("rejects an index bound to a different investigation plan, a duplicated source or an incorrect anchor", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  const unbound = source("unbound", { ...indexData, plan: { ...plan.ref, sha256: "0".repeat(64) } });
  read.mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(unbound.snapshot);
  await expect(prepare(read, { evidenceIndex: unbound.ref })).resolves.toBeNull();
  for (const entries of [[indexData.entries[0], indexData.entries[0]], [{ ...indexData.entries[0], anchor: "other" }]]) {
    const changed = source("changed", { ...indexData, entries });
    read.mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(changed.snapshot).mockResolvedValueOnce(observation.snapshot);
    await expect(prepare(read, { evidenceIndex: changed.ref })).resolves.toBeNull();
  }
});

it("rejects denied, stale and altered evidence bytes", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new Error("denied"), new ProjectSourceVersionStale()]) {
    read.mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(evidence.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const changed = Buffer.from(observation.snapshot.bytes);
  changed[6] = (changed[6] ?? 0) + 1;
  read.mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(evidence.snapshot)
    .mockResolvedValueOnce({ ...observation.snapshot, bytes: changed });
  await expect(prepare(read)).resolves.toBeNull();
});

it("rejects a submission without synthetic authority and accepts a matching server-selected scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(plan.snapshot).mockResolvedValueOnce(evidence.snapshot).mockResolvedValueOnce(observation.snapshot);
  const enqueue = vi.fn();
  const kick = vi.fn();
  const resolveProject = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(actor.projectId);
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn().mockResolvedValue([pinned]) } as unknown as AgentRunStore,
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as IdentityRepository,
    { enqueue } as unknown as SkillTrialRunStore, { kick, tick: async () => 0 }, {} as LoggerPort,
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

it("dispatches the exact script, rechecks all sources, and never stores a conflicting output", async () => {
  const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
  const { executeScript } = await import("../../../skill-sandbox/src/execute-script");
  const pinned = pinnedCandidate();
  const run = { id: "trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(request) };
  let corrupt = false;
  const sandbox = vi.fn(async (call: Parameters<typeof executeScript>[0]) => {
    const result = await executeScript(call);
    if (!corrupt) return result;
    const file = result.files[0]!;
    const forged = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
    forged.matrix[0].originCounts.supporting = 1;
    const bytes = Buffer.from(JSON.stringify(forged));
    return { ...result, files: [{ name: file.name, sizeBytes: bytes.length, contentBase64: bytes.toString("base64") }] };
  });
  let revokeDuringRun = false;
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (_org, _user, _project, ref) => {
    const match = [plan, evidence, observation].find(item => item.ref.versionId === ref.versionId);
    if (!match || (revokeDuringRun && match === observation && sandbox.mock.calls.length > 0)) throw new Error("denied");
    return match.snapshot;
  });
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
  const syntheticTrialProject = { resolveProject: vi.fn().mockResolvedValue(actor.projectId) };
  await executeQueuedTrialRuns({ ...deps, syntheticTrialProject }, { orgId: actor.orgId });
  expect(readCurrentBytes).toHaveBeenCalledTimes(6);
  expect(sandbox).toHaveBeenCalledTimes(1);
  expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining("scripts/organize.cjs") }));
  expect(fail).not.toHaveBeenCalled();
  expect(putOnce).toHaveBeenCalledWith("skill-trial-runs/trial/investigation-evidence-draft.json", expect.any(Uint8Array), expect.any(String));
  expect(succeed).toHaveBeenCalledTimes(1);

  putOnce.mockClear();
  succeed.mockClear();
  corrupt = true;
  await executeQueuedTrialRuns({ ...deps, syntheticTrialProject }, { orgId: actor.orgId });
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "SCRIPT_FAILED_AFTER_RETRIES" }));
  expect(putOnce).not.toHaveBeenCalled();
  expect(succeed).not.toHaveBeenCalled();

  sandbox.mockClear();
  fail.mockClear();
  corrupt = false;
  revokeDuringRun = true;
  await executeQueuedTrialRuns({ ...deps, syntheticTrialProject }, { orgId: actor.orgId });
  expect(sandbox).toHaveBeenCalledTimes(1);
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(putOnce).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});
