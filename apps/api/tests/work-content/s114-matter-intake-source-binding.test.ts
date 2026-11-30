import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunExecutorPort, SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { AgentRunStore, PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactMatterIntakeCandidate, prepareSyntheticMatterIntakeTrial } from "../../src/application/skill/prepare-matter-intake-trial";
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
const scope = { intakeKey: "key-1", asOf: "2026-11-30", jurisdiction: "US" };
const material = source("draft", { syntheticOnly: true, kind: "matter-material", type: "contract-draft", anchors: ["start"] });
const intakeData = {
  syntheticOnly: true, kind: "matter-request", scope, lane: "contract-review", requestedReviewBy: null,
  materials: [{ type: "contract-draft", source: material.ref, anchor: "start" }],
};
const intake = source("request", intakeData);
const checklist = source("checklist", {
  syntheticOnly: true, kind: "matter-checklist", jurisdiction: "US",
  lanes: [{ lane: "contract-review", requiredSlots: ["contract-draft"], requireRequestedReviewDate: false }],
});
const request = {
  syntheticOnly: true,
  intent: "prepare-matter-intake",
  compatibility: "S114-project-matter-intake-v1",
  scope: { ...scope, projectId: actor.projectId },
  request: intake.ref,
  checklist: checklist.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticMatterIntakeTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-matter-intake/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    stableName: "matter-intake", name: "Matter Intake", content: "", versionId: "local-s114",
    package: TrustedSkillPackage.parse({ skillId: "s114", versionId: "local-s114", files: pack.skills[0].files }),
  };
  return candidate;
};

it("recognizes the installed exact package only", () => {
  const candidate = pinnedCandidate();
  expect(isExactMatterIntakeCandidate(candidate)).toBe(true);
  expect(isExactMatterIntakeCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("reads and pins the intake, checklist and each indexed material under one project", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(intake.snapshot).mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(material.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([intake, checklist, material].map(item =>
    [actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 }]));
  expect(prepared).toMatchObject({
    scope: request.scope,
    request: { requestedReviewBy: null, lane: "contract-review", materials: [
      { type: "contract-draft", source: { versionId: material.ref.versionId, sha256: material.ref.sha256 }, anchor: "start" },
    ] },
  });
});

it("rejects caller-supplied material, foreign projects and scope date replacement", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { request: { ...request.request, materials: intakeData.materials } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce(intake.snapshot).mockResolvedValueOnce(checklist.snapshot);
  await expect(prepare(read, { scope: { ...request.scope, asOf: "2026-12-01" } })).resolves.toBeNull();
  expect(read).toHaveBeenCalledTimes(2);
});

it("does not treat stale, revoked or byte-altered material as present", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  read.mockResolvedValueOnce(intake.snapshot).mockResolvedValueOnce(checklist.snapshot).mockRejectedValueOnce(new ProjectSourceVersionStale());
  await expect(prepare(read)).resolves.toBeNull();
  read.mockResolvedValueOnce(intake.snapshot).mockResolvedValueOnce(checklist.snapshot).mockRejectedValueOnce(new Error("revoked"));
  await expect(prepare(read)).resolves.toBeNull();
  const changedBytes = Buffer.from(material.snapshot.bytes);
  changedBytes[5] = (changedBytes[5] ?? 0) + 1;
  read.mockResolvedValueOnce(intake.snapshot).mockResolvedValueOnce(checklist.snapshot)
    .mockResolvedValueOnce({ ...material.snapshot, bytes: changedBytes });
  await expect(prepare(read)).resolves.toBeNull();
});

it("checks stated anchors against the actual material record", async () => {
  const altered = source("request-other", { ...intakeData, materials: [{ ...intakeData.materials[0], anchor: "missing" }] });
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(altered.snapshot).mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(material.snapshot);
  await expect(prepare(read, { request: altered.ref })).resolves.toBeNull();
});

it("rejects a submission without synthetic authority and accepts a matching server-selected scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(intake.snapshot).mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(material.snapshot);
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

it("dispatches the exact immutable script and skips storage when indexed material access is revoked", async () => {
  const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
  const pinned = pinnedCandidate();
  const run = { id: "trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(request) };
  const sandbox = vi.fn(async (_input: unknown) => ({
    exitCode: 0, stdout: "draft", stderr: "", files: [{ name: "matter-intake-draft.json", contentBase64: "e30=", sizeBytes: 2 }],
    timedOut: false, durationMs: 1,
  }));
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(intake.snapshot).mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(material.snapshot)
    .mockResolvedValueOnce(intake.snapshot).mockResolvedValueOnce(checklist.snapshot).mockRejectedValueOnce(new Error("revoked"));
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
  expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining("scripts/intake.cjs") }));
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(putOnce).not.toHaveBeenCalled();
  expect(succeed).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});
