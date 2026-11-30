import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunExecutorPort, SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { AgentRunStore, PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactPolicyDraftingCandidate, prepareSyntheticPolicyDraftingTrial } from "../../src/application/skill/prepare-policy-drafting-trial";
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
const section = { sectionId: "scope", text: "Baseline wording.", anchor: "L1" };
const scope = { projectId: actor.projectId, jurisdiction: "US", policyId: "policy-a" };
const metadata = { syntheticOnly: true, jurisdiction: scope.jurisdiction, policyId: scope.policyId };
const baseline = source("baseline", { ...metadata, kind: "policy-baseline", sections: [section] });
const changes = [{ sectionId: "scope", intent: "replace", proposedText: "Candidate wording.",
  expectedTextSha256: computeContentHash(Buffer.from(section.text)), anchor: "L3" }];
const briefData = { ...metadata, kind: "policy-change-brief", baseline: baseline.ref, changes };
const brief = source("brief", briefData);
const request = {
  syntheticOnly: true, intent: "assemble-policy-review-draft", compatibility: "S111-project-policy-draft-v1",
  scope, baseline: baseline.ref, changeBrief: brief.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], updates = {}) =>
  prepareSyntheticPolicyDraftingTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...updates }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-policy-drafting/0.1.0.json", import.meta.url), "utf8"));
  const pinned: PinnedSkillContent = {
    stableName: "policy-drafting", name: "Policy Drafting", content: "", versionId: "local-s111",
    package: TrustedSkillPackage.parse({ skillId: "s111", versionId: "local-s111", files: pack.skills[0].files }),
  };
  return pinned;
};

it("matches the exact candidate content and owning version", () => {
  const pinned = pinnedCandidate();
  expect(isExactPolicyDraftingCandidate(pinned)).toBe(true);
  expect(isExactPolicyDraftingCandidate({ ...pinned, versionId: "other" })).toBe(false);
});

it("loads both authorized current versions and retains only source-owned draft inputs", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce(brief.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([baseline, brief].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(prepared).toMatchObject({
    scope, baseline: { sections: [section], source: { versionId: baseline.ref.versionId, sha256: baseline.ref.sha256 } },
    changeBrief: { baselineVersionId: baseline.ref.versionId, changes, source: { versionId: brief.ref.versionId, sha256: brief.ref.sha256 } },
  });
});

it("blocks a mismatched project, repeated artifact or caller-supplied text before reading", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { changeBrief: baseline.ref })).resolves.toBeNull();
  await expect(prepare(read, { changeBrief: { ...brief.ref, changes } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("does not accept a brief targeting even a same-named baseline with a different digest", async () => {
  const wrong = source("wrong-brief", { ...briefData, baseline: { ...baseline.ref, sha256: "0".repeat(64) } });
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce(wrong.snapshot);
  await expect(prepare(read, { changeBrief: wrong.ref })).resolves.toBeNull();
});

it("refuses stale, denied and altered evidence", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new Error("denied"), new ProjectSourceVersionStale()]) {
    read.mockResolvedValueOnce(baseline.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const bytes = Buffer.from(brief.snapshot.bytes);
  bytes[6] = (bytes[6] ?? 0) + 1;
  read.mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce({ ...brief.snapshot, bytes });
  await expect(prepare(read)).resolves.toBeNull();
});

it("rejects a submission without synthetic authority and accepts a matching server-selected scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce(brief.snapshot);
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

it("dispatches the exact immutable script and skips storage when change brief access is revoked", async () => {
  const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
  const pinned = pinnedCandidate();
  const run = { id: "trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(request) };
  const sandbox = vi.fn(async (_input: unknown) => ({
    exitCode: 0, stdout: "draft", stderr: "", files: [{ name: "policy-review-draft.json", contentBase64: "e30=", sizeBytes: 2 }],
    timedOut: false, durationMs: 1,
  }));
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(baseline.snapshot).mockResolvedValueOnce(brief.snapshot)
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
  expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining("scripts/draft.cjs") }));
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(putOnce).not.toHaveBeenCalled();
  expect(succeed).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});
