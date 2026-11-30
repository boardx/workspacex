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
import { isExactAiImpactAssessmentCandidate, prepareAiImpactAssessmentTrial, prepareSyntheticAiImpactAssessmentTrial } from "../../src/application/skill/prepare-ai-impact-assessment-trial";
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
const scope = { projectId: actor.projectId, jurisdiction: "US", systemId: "assessment-a" };
const metadata = { syntheticOnly: true, jurisdiction: scope.jurisdiction };
const traits = { automatedDecision: true, affectsPeople: true, usesPersonalData: null };
const observations = [{ check: "human-review", finding: "documented", anchor: "review-L1" }];
const inventoryData = { ...metadata, kind: "ai-system-inventory", systemId: scope.systemId, traits, observations };
const inventory = source("inventory", inventoryData);
const rules = [{ check: "human-review", when: ["automatedDecision", "affectsPeople"], anchor: "rule-L1" }];
const checklistData = { ...metadata, kind: "ai-impact-checklist", rules };
const checklist = source("checklist", checklistData);
const request = {
  syntheticOnly: true, intent: "review-ai-impact-evidence", compatibility: "S125-project-ai-impact-v1",
  scope, inventory: inventory.ref, checklist: checklist.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], updates = {}) =>
  prepareSyntheticAiImpactAssessmentTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...updates }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-ai-impact-assessment/0.1.0.json", import.meta.url), "utf8"));
  const pinned: PinnedSkillContent = {
    stableName: "ai-impact-assessment", name: "AI Impact Assessment", content: "", versionId: "local-s125",
    package: TrustedSkillPackage.parse({ skillId: "s125", versionId: "local-s125", files: pack.skills[0].files }),
  };
  return pinned;
};

it("matches the exact candidate content and owning version", () => {
  const pinned = pinnedCandidate();
  expect(isExactAiImpactAssessmentCandidate(pinned)).toBe(true);
  expect(isExactAiImpactAssessmentCandidate({ ...pinned, versionId: "other" })).toBe(false);
});

it("loads exact current inventory and impact checklist under one authorized member", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(inventory.snapshot).mockResolvedValueOnce(checklist.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([inventory, checklist].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(prepared).toMatchObject({
    scope, inventory: { systemId: scope.systemId, traits, observations,
      source: { versionId: inventory.ref.versionId, sha256: inventory.ref.sha256 } },
    checklist: { rules, source: { versionId: checklist.ref.versionId, sha256: checklist.ref.sha256 } },
  });
});

it("blocks cross-project, repeated artifacts, and caller-selected observations or rules", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { checklist: inventory.ref })).resolves.toBeNull();
  await expect(prepare(read, { inventory: { ...inventory.ref, observations } })).resolves.toBeNull();
  await expect(prepare(read, { checklist: { ...checklist.ref, rules } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("binds system identity and jurisdiction to the source and retains wrong-table overlay for the candidate hold", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const mismatchedScope of [{ ...scope, systemId: "other" }, { ...scope, jurisdiction: "CN" }]) {
    read.mockResolvedValueOnce(inventory.snapshot).mockResolvedValueOnce(checklist.snapshot);
    await expect(prepare(read, { scope: mismatchedScope })).resolves.toBeNull();
  }
  const other = source("other-table", { ...checklistData, jurisdiction: "CN" });
  read.mockResolvedValueOnce(inventory.snapshot).mockResolvedValueOnce(other.snapshot);
  await expect(prepare(read, { checklist: other.ref })).resolves.toMatchObject({
    scope, checklist: { jurisdiction: "CN" },
  });
});

it("refuses stale, denied and altered impact checklist bytes", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new Error("denied"), new ProjectSourceVersionStale()]) {
    read.mockResolvedValueOnce(inventory.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const bytes = Buffer.from(checklist.snapshot.bytes);
  bytes[6] = (bytes[6] ?? 0) + 1;
  read.mockResolvedValueOnce(inventory.snapshot).mockResolvedValueOnce({ ...checklist.snapshot, bytes });
  await expect(prepare(read)).resolves.toBeNull();
});

it("requires trusted synthetic context before performing any project reads", async () => {
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  const input = JSON.stringify(request);
  await expect(prepareAiImpactAssessmentTrial(undefined, { readCurrentBytes }, actor, input)).resolves.toBeNull();
  await expect(prepareAiImpactAssessmentTrial({ resolveProject: async () => "other" }, { readCurrentBytes }, actor, input)).resolves.toBeNull();
  expect(readCurrentBytes).not.toHaveBeenCalled();
  readCurrentBytes.mockResolvedValueOnce(inventory.snapshot).mockResolvedValueOnce(checklist.snapshot);
  await expect(prepareAiImpactAssessmentTrial({ resolveProject: async () => actor.projectId }, { readCurrentBytes }, actor, input)).resolves.toMatchObject({ scope });
});

it("refuses a different source artifact even when the returned version and bytes match", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(inventory.snapshot)
    .mockResolvedValueOnce({ ...checklist.snapshot, metadata: { ...checklist.snapshot.metadata, artifactId: "other-table" } });
  await expect(prepare(read)).resolves.toBeNull();
});

it("rejects a submission without synthetic authority and accepts a matching server-selected scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(inventory.snapshot).mockResolvedValueOnce(checklist.snapshot);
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
    forged.matrix[0].status = "documented-gap";
    forged.riskFlags = ["human-review"];
    forged.recommendedActions = ["review-documented-gaps"];
    const bytes = Buffer.from(JSON.stringify(forged));
    return { ...result, files: [{ name: file.name, sizeBytes: bytes.length, contentBase64: bytes.toString("base64") }] };
  });
  let revokeDuringRun = false;
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (_org, _user, _project, ref) => {
    const match = [inventory, checklist].find(item => item.ref.versionId === ref.versionId);
    if (!match || (revokeDuringRun && match === checklist && sandbox.mock.calls.length > 0)) throw new Error("denied");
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
  expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining("scripts/assess.cjs") }));
  expect(fail).not.toHaveBeenCalled();
  expect(putOnce).toHaveBeenCalledWith("skill-trial-runs/trial/ai-impact-draft.json", expect.any(Uint8Array), expect.any(String));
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
