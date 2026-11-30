import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunExecutorPort, SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { AgentRunStore, PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactContractReviewCandidate, prepareSyntheticContractReviewTrial } from "../../src/application/skill/prepare-contract-review-trial";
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
const contractData = {
  syntheticOnly: true, kind: "contract", jurisdiction: "US",
  clauses: [{ topic: "notices", blockId: "L4", text: "Send notice to the named contact." }],
};
const playbookData = {
  syntheticOnly: true, kind: "playbook", jurisdiction: "US",
  criteria: [{ criterionId: "N1", topic: "notices", expectedExactText: "Send notice to the named contact.", priority: "required" }],
};
const contract = source("contract", contractData);
const playbook = source("playbook", playbookData);
const request = {
  syntheticOnly: true,
  intent: "compare-contract-playbook",
  compatibility: "S103-project-contract-review-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US" },
  contract: contract.ref,
  playbook: playbook.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticContractReviewTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-contract-review/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    versionId: "local-s103", name: "Contract Review", content: "", stableName: "contract-review",
    package: TrustedSkillPackage.parse({ skillId: "s103", versionId: "local-s103", files: pack.skills[0].files }),
  };
  return candidate;
};

it("selects only the exact installed candidate", () => {
  const candidate = pinnedCandidate();
  expect(isExactContractReviewCandidate(candidate)).toBe(true);
  expect(isExactContractReviewCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("reads both current sources under the same authorized actor and binds real clauses and criteria", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(contract.snapshot).mockResolvedValueOnce(playbook.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([
    [actor.orgId, actor.userId, actor.projectId, { versionId: contract.ref.versionId, expectedSha256: contract.ref.sha256 }],
    [actor.orgId, actor.userId, actor.projectId, { versionId: playbook.ref.versionId, expectedSha256: playbook.ref.sha256 }],
  ]);
  expect(prepared).toMatchObject({
    scope: request.scope,
    contract: { source: { versionId: contract.ref.versionId, sha256: contract.ref.sha256 }, clauses: contractData.clauses },
    playbook: { source: { versionId: playbook.ref.versionId, sha256: playbook.ref.sha256 }, criteria: playbookData.criteria },
  });
});

it("refuses a foreign project, a repeated source and self-provided clauses without reads", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { playbook: request.contract })).resolves.toBeNull();
  await expect(prepare(read, { contract: { ...request.contract, clauses: contractData.clauses } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("refuses missing access, stale evidence and incorrect bytes despite an unchanged claimed digest", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  read.mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce(playbook.snapshot);
  await expect(prepare(read)).resolves.toBeNull();
  read.mockResolvedValueOnce(contract.snapshot).mockRejectedValueOnce(new ProjectSourceVersionStale());
  await expect(prepare(read)).resolves.toBeNull();
  const changedBytes = Buffer.from(contract.snapshot.bytes);
  changedBytes[10] = (changedBytes[10] ?? 0) + 1;
  read.mockResolvedValueOnce({ ...contract.snapshot, bytes: changedBytes }).mockResolvedValueOnce(playbook.snapshot);
  await expect(prepare(read)).resolves.toBeNull();
});

it("derives the overlay from source and cannot substitute a different document jurisdiction", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  read.mockResolvedValueOnce(contract.snapshot).mockResolvedValueOnce(playbook.snapshot);
  await expect(prepare(read, { scope: { ...request.scope, jurisdiction: "CN" } })).resolves.toBeNull();
  const different = source("policy-cn", { ...playbookData, jurisdiction: "CN" });
  read.mockResolvedValueOnce(contract.snapshot).mockResolvedValueOnce(different.snapshot);
  await expect(prepare(read, { playbook: different.ref })).resolves.toMatchObject({ scope: { jurisdiction: "US" }, playbook: { jurisdiction: "CN" } });
});

it("rejects a submission without synthetic authority and accepts a matching server-selected scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(contract.snapshot).mockResolvedValueOnce(playbook.snapshot);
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

it("dispatches the exact immutable script and skips storage when playbook access is revoked", async () => {
  const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
  const pinned = pinnedCandidate();
  const run = { id: "trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(request) };
  const sandbox = vi.fn(async (_input: unknown) => ({
    exitCode: 0, stdout: "draft", stderr: "", files: [{ name: "contract-review-draft.json", contentBase64: "e30=", sizeBytes: 2 }],
    timedOut: false, durationMs: 1,
  }));
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(contract.snapshot).mockResolvedValueOnce(playbook.snapshot)
    .mockResolvedValueOnce(contract.snapshot).mockRejectedValueOnce(new Error("revoked"));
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
