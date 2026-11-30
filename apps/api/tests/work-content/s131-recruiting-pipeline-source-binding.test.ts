import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { AgentRunStore } from "../../src/application/agent-run/ports";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactRecruitingPipelineCandidate, prepareRecruitingPipelineTrial, prepareSyntheticRecruitingPipelineTrial } from "../../src/application/skill/prepare-recruiting-pipeline-trial";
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
const stages = [{ stage: "intake", opened: 2, entered: 1, exited: 2, closed: 1, medianCompletedDays: 3, anchor: "stage-L1" }];
const snapshotData = { ...metadata, projectId: scope.projectId, kind: "recruiting-aggregate-snapshot", periodId: scope.periodId, stages };
const snapshot = source("snapshot", snapshotData);
const targets = [{ stage: "intake", maxMedianCompletedDays: 2, anchor: "rule-L1" }];
const policyData = { ...metadata, projectId: scope.projectId, kind: "recruiting-operations-policy", targets };
const policy = source("policy", policyData);
const request = {
  syntheticOnly: true, intent: "inspect-aggregate-pipeline", compatibility: "S131-project-recruiting-pipeline-v1",
  scope, snapshot: snapshot.ref, policy: policy.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], updates = {}) =>
  prepareSyntheticRecruitingPipelineTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...updates }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-recruiting-pipeline/0.1.0.json", import.meta.url), "utf8"));
  const pinned: PinnedSkillContent = {
    stableName: "recruiting-pipeline", name: "Recruiting Pipeline", content: "", versionId: "local-s131",
    package: TrustedSkillPackage.parse({ skillId: "s131", versionId: "local-s131", files: pack.skills[0].files }),
  };
  return pinned;
};

it("matches the exact candidate content and owning version", () => {
  const pinned = pinnedCandidate();
  expect(isExactRecruitingPipelineCandidate(pinned)).toBe(true);
  expect(isExactRecruitingPipelineCandidate({ ...pinned, versionId: "other" })).toBe(false);
});

it("loads exact current snapshot and impact policy under one authorized member", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(snapshot.snapshot).mockResolvedValueOnce(policy.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([snapshot, policy].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(prepared).toMatchObject({
    scope, snapshot: { periodId: scope.periodId, stages,
      source: { versionId: snapshot.ref.versionId, sha256: snapshot.ref.sha256 } },
    policy: { targets, source: { versionId: policy.ref.versionId, sha256: policy.ref.sha256 } },
  });
});

it("blocks cross-project, repeated artifacts, and caller-selected stages or targets", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { policy: snapshot.ref })).resolves.toBeNull();
  await expect(prepare(read, { snapshot: { ...snapshot.ref, stages } })).resolves.toBeNull();
  await expect(prepare(read, { policy: { ...policy.ref, targets } })).resolves.toBeNull();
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
  await expect(prepareRecruitingPipelineTrial(undefined, { readCurrentBytes }, actor, input)).resolves.toBeNull();
  await expect(prepareRecruitingPipelineTrial({ resolveProject: async () => "other" }, { readCurrentBytes }, actor, input)).resolves.toBeNull();
  expect(readCurrentBytes).not.toHaveBeenCalled();
  readCurrentBytes.mockResolvedValueOnce(snapshot.snapshot).mockResolvedValueOnce(policy.snapshot);
  await expect(prepareRecruitingPipelineTrial({ resolveProject: async () => actor.projectId }, { readCurrentBytes }, actor, input)).resolves.toMatchObject({ scope });
});

it("refuses a different source artifact even when the returned version and bytes match", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(snapshot.snapshot)
    .mockResolvedValueOnce({ ...policy.snapshot, metadata: { ...policy.snapshot.metadata, artifactId: "other-policy" } });
  await expect(prepare(read)).resolves.toBeNull();
});

it("rejects a foreign project marker or individual applicant data in authorized files", async () => {
  for (const data of [{ ...snapshotData, projectId: "other" }, {
    ...snapshotData, stages: [{ ...stages[0], candidateId: "individual" }],
  }]) {
    const invalid = source("snapshot", data);
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
      .mockResolvedValueOnce(invalid.snapshot).mockResolvedValueOnce(policy.snapshot);
    await expect(prepare(read, { snapshot: invalid.ref })).resolves.toBeNull();
  }
});

it("rejects a submission without synthetic authority and accepts a matching server-selected scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(snapshot.snapshot).mockResolvedValueOnce(policy.snapshot);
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
    forged.stages[0].observedMedianDays = 0;
    forged.stages[0].status = "within-supplied-target";
    forged.riskFlags = [];
    forged.recommendedActions = [];
    const bytes = Buffer.from(JSON.stringify(forged));
    return { ...result, files: [{ name: file.name, sizeBytes: bytes.length, contentBase64: bytes.toString("base64") }] };
  });
  let revokeDuringRun = false;
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (_org, _user, _project, ref) => {
    const match = [snapshot, policy].find(item => item.ref.versionId === ref.versionId);
    if (!match || (revokeDuringRun && match === policy && sandbox.mock.calls.length > 0)) throw new Error("denied");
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
  expect(readCurrentBytes).toHaveBeenCalledTimes(4);
  expect(sandbox).toHaveBeenCalledTimes(1);
  expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining("scripts/inspect.cjs") }));
  expect(fail).not.toHaveBeenCalled();
  expect(putOnce).toHaveBeenCalledWith("skill-trial-runs/trial/recruiting-pipeline-draft.json", expect.any(Uint8Array), expect.any(String));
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
