import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import { isExactDataPackBuilderCandidate, prepareSyntheticDataPackBuilderTrial } from "../../src/application/skill/prepare-data-pack-builder-trial";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunExecutorPort, SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { AgentRunStore, PinnedSkillContent } from "../../src/application/agent-run/ports";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const actor = { orgId: toOrgId("synthetic-o"), userId: "member", projectId: "synthetic-p" };
const bytes = Buffer.from("synthetic ledger body");
const sha256 = computeContentHash(bytes);
const versionSha256 = versionContentHash([sha256]);
const exact = { artifactId: "ledger", versionId: "v2", sha256, versionSha256, sizeBytes: bytes.length, required: true };
const current = { bytes, metadata: { artifactId: exact.artifactId, versionId: exact.versionId, sizeBytes: exact.sizeBytes, contentHash: versionSha256 } };
const request = {
  syntheticOnly: true,
  compatibility: "S102-project-data-pack-v1",
  intent: "build-data-pack-manifest",
  scope: { projectId: actor.projectId, packId: "candidate" },
  budgetBytes: 100,
  requested: [exact],
};
const prepare = (source: CurrentProjectSourceBytes, changes = {}) =>
  prepareSyntheticDataPackBuilderTrial(source, actor, JSON.stringify({ ...request, ...changes }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-data-pack-builder/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    stableName: "data-pack-builder", name: "Data Pack Builder", content: "", versionId: "local",
    package: TrustedSkillPackage.parse({ skillId: "s102", versionId: "local", files: pack.skills[0].files }),
  };
  return candidate;
};

it("pins the exact installed candidate profile only", () => {
  const candidate = pinnedCandidate();
  expect(isExactDataPackBuilderCandidate(candidate)).toBe(true);
  expect(isExactDataPackBuilderCandidate({ ...candidate, versionId: "other" })).toBe(false);
  expect(isExactDataPackBuilderCandidate({ ...candidate, stableName: "other" })).toBe(false);
});

it("uses the authorized project reader and verifies both native and raw content digests", async () => {
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue(current);
  const prepared = await prepare({ readCurrentBytes });
  expect(readCurrentBytes).toHaveBeenCalledTimes(1);
  expect(readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, actor.projectId, {
    versionId: exact.versionId, expectedSha256: versionSha256,
  });
  expect(prepared).toMatchObject({
    scope: request.scope,
    requested: [{ artifactId: exact.artifactId, versionId: exact.versionId, sha256 }],
    supplied: [{ artifactId: exact.artifactId, versionId: exact.versionId, contentBase64: bytes.toString("base64") }],
  });
  expect(prepared?.requested[0]).not.toHaveProperty("versionSha256");
});

it("rejects context substitution, caller bytes and duplicate refs before reading", async () => {
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue(current);
  const source = { readCurrentBytes };
  await expect(prepare(source, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(source, { supplied: [{ ...exact, contentBase64: "" }] })).resolves.toBeNull();
  await expect(prepare(source, { requested: [exact, exact] })).resolves.toBeNull();
  expect(readCurrentBytes).not.toHaveBeenCalled();
});

it("withholds denied required sources and omits unavailable optional sources", async () => {
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockRejectedValue(new Error("simulated denial"));
  await expect(prepare({ readCurrentBytes })).resolves.toBeNull();
  const optional = { ...exact, artifactId: "optional", versionId: "optional-v2", required: false };
  readCurrentBytes.mockResolvedValueOnce(current);
  await expect(prepare({ readCurrentBytes }, { requested: [exact, optional] })).resolves.toMatchObject({
    requested: [{ artifactId: exact.artifactId }, { artifactId: optional.artifactId }],
    supplied: [{ artifactId: exact.artifactId }],
  });
});

it("rejects incorrect identity, byte length, raw digest and version digest", async () => {
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  const source = { readCurrentBytes };
  readCurrentBytes.mockResolvedValue({ ...current, metadata: { ...current.metadata, artifactId: "other" } });
  await expect(prepare(source)).resolves.toBeNull();
  readCurrentBytes.mockResolvedValue({ ...current, metadata: { ...current.metadata, sizeBytes: 0 } });
  await expect(prepare(source)).resolves.toBeNull();
  readCurrentBytes.mockResolvedValue(current);
  await expect(prepare(source, { requested: [{ ...exact, sha256: "0".repeat(64) }] })).resolves.toBeNull();
  const incorrectNative = "1".repeat(64);
  readCurrentBytes.mockResolvedValue({ ...current, metadata: { ...current.metadata, contentHash: incorrectNative } });
  await expect(prepare(source, { requested: [{ ...exact, versionSha256: incorrectNative }] })).resolves.toBeNull();
});

it("lets the ordinary trial controller enqueue only from trusted synthetic scope", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedCandidate();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue(current);
  const enqueue = vi.fn();
  const kick = vi.fn();
  let project: string | null = null;
  const policy = { resolveProject: vi.fn(async () => project) };
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn().mockResolvedValue([pinned]) } as unknown as AgentRunStore,
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as IdentityRepository,
    { enqueue } as unknown as SkillTrialRunStore,
    { kick } as SkillTrialRunExecutorPort, {} as LoggerPort, { readCurrentBytes }, {} as ObjectStore, policy,
  );
  const submit = () => controller.trialRun(actor, pinned.versionId, {
    versionId: pinned.versionId, sampleInput: JSON.stringify(request),
  });
  await expect(submit()).rejects.toMatchObject({ status: 404 });
  project = "unrelated-project";
  await expect(submit()).rejects.toMatchObject({ status: 404 });
  expect(readCurrentBytes).not.toHaveBeenCalled();
  expect(enqueue).not.toHaveBeenCalled();
  project = actor.projectId;
  await expect(submit()).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(policy.resolveProject).toHaveBeenLastCalledWith({ orgId: actor.orgId, userId: actor.userId });
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(kick).toHaveBeenCalledWith(actor.orgId);
});

it("rechecks trusted context in the queued worker and discards revoked results before writing", async () => {
  const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
  const pinned = pinnedCandidate();
  const run = { id: "trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(request) };
  const sandbox = vi.fn(async (_input: unknown) => ({
    exitCode: 0, stdout: "manifest", stderr: "", files: [{ name: "data-pack-manifest.json", contentBase64: "e30=", sizeBytes: 2 }],
    timedOut: false, durationMs: 1,
  }));
  const complete = vi.fn();
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue(current);
  const putOnce = vi.fn();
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
  expect(readCurrentBytes).not.toHaveBeenCalled();
  expect(sandbox).not.toHaveBeenCalled();

  fail.mockClear();
  const resolveProject = vi.fn().mockResolvedValueOnce(actor.projectId).mockResolvedValueOnce(null);
  await executeQueuedTrialRuns({ ...deps, syntheticDataPackProject: { resolveProject } }, { orgId: actor.orgId });
  expect(resolveProject).toHaveBeenCalledTimes(2);
  expect(sandbox).toHaveBeenCalledTimes(1);
  expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining("scripts/manifest.cjs") }));
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(putOnce).not.toHaveBeenCalled();
  expect(succeed).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});
