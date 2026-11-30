import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { ProjectSourceVersionStale } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { prepareW032RoadmapReview } from "../../src/application/work-content/prepare-w032-roadmap-review";
import { readW032RoadmapDependenciesDraft } from "../../src/application/work-content/read-w032-roadmap-dependencies-draft";
import { SkillTrialRunController } from "../../src/interface/controllers/skill-trial-run.controller";
import { toOrgId } from "../../src/domain/org-id";

const orgId = toOrgId("test-org");
const actorId = "test-actor";
const projectId = "test-project";
const versionId = "installed-test";
const candidate = {
  packId: "work-roadmap-dependencies", stableName: "roadmap-planning", method: "scripts/preflight.cjs",
  file: "roadmap-dependencies-source-draft.json", input: {
    syntheticOnly: true, outcomeIds: ["reduces-rework"], items: [
      { itemId: "feature", requestedHorizon: "now", outcomeId: "reduces-rework",
        dependencies: [{ itemId: "data", type: "technical", acknowledged: false }] },
      { itemId: "data", requestedHorizon: "next", outcomeId: "reduces-rework", dependencies: [] },
    ],
  },
};

function setup(inline = false, input: unknown = candidate.input) {
  const pack = JSON.parse(readFileSync(new URL(`../../../../skills/starter-packs/${candidate.packId}/0.1.0.json`, import.meta.url), "utf8"));
  const skill = { versionId, stableName: candidate.stableName, content: "offline candidate",
    package: { skillId: "synth-skill", versionId, files: pack.skills[0].files } };
  const bytes = Buffer.from(JSON.stringify(input));
  const reference = { artifactId: "input", versionId: "input-version", sha256: versionContentHash([computeContentHash(bytes)]) };
  const metadata = { artifactId: reference.artifactId, versionId: reference.versionId,
    contentHash: reference.sha256, sizeBytes: bytes.length };
  const start = { id: "trial", actorId, versionId, sampleInput: JSON.stringify(inline ? input : { compatibility: "S069-project-roadmap-dependencies-v1", source: reference }) };
  const readCurrentBytes = vi.fn(async () => ({ metadata, bytes }));
  const succeed = vi.fn();
  const fail = vi.fn();
  const complete = vi.fn(async () => ({ text: [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/preflight.cjs'));",
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'roadmap-dependencies.json'), JSON.stringify(method.preflight(${JSON.stringify(candidate.input)})));`,
    "```",
  ].join("\n") }));
  const sandbox = vi.fn(executeScript);
  const putOnce = vi.fn<ExecuteTrialRunDeps["objects"]["putOnce"]>(async () => undefined);
  const deps = {
    store: { claimQueued: async () => [start], fail, succeed },
    runs: { readPinnedSkills: async () => [skill] }, model: { complete }, sandbox: { run: sandbox },
    objects: { putOnce }, syntheticTrialProject: { resolveProject: async () => projectId },
    projectSources: { readCurrentBytes }, modelProvider: "test", modelId: "controlled-inline", log: vi.fn(),
  } as unknown as ExecuteTrialRunDeps;
  return { deps, readCurrentBytes, succeed, fail, complete, sandbox, putOnce, start, reference };
}

it("executes exact S069 method and persists a source-bound roadmap dependency draft", async () => {
  const test = setup();
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.complete).not.toHaveBeenCalled();
  expect(test.fail).not.toHaveBeenCalled();
  expect(test.succeed).toHaveBeenCalledTimes(1);
  expect(test.readCurrentBytes).toHaveBeenCalledTimes(2);
  expect(test.sandbox.mock.calls[0]?.[0].script).toContain(candidate.method);
  expect(test.putOnce).toHaveBeenCalledTimes(1);
  const [key, bytes] = test.putOnce.mock.calls[0]!;
  expect(key).toBe(`skill-trial-runs/trial/${candidate.file}`);
  expect(JSON.parse(Buffer.from(bytes).toString("utf8"))).toMatchObject({
    mode: "synthetic-roadmap-dependency-preflight", planStatus: "not-committed",
    placements: [{ itemId: "feature", effectiveHorizon: "next" }, { itemId: "data", effectiveHorizon: "next" }],
    adjustments: [{ itemId: "feature", reason: "dependency-later", dependencyIds: ["data"] }],
  });
});

it("withholds the S069 draft when authorized source becomes stale during the run", async () => {
  const test = setup();
  const read = test.readCurrentBytes.getMockImplementation()!;
  test.readCurrentBytes.mockImplementationOnce(read).mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(test.succeed).not.toHaveBeenCalled();
  expect(test.putOnce).not.toHaveBeenCalled();
  expect(test.complete).not.toHaveBeenCalled();
});

it("withholds a structurally untrusted worker output with erased dependency adjustments", async () => {
  const test = setup();
  test.sandbox.mockImplementationOnce(async call => {
    const result = await executeScript(call);
    const artifact = result.files[0]!;
    const value = JSON.parse(Buffer.from(artifact.contentBase64, "base64").toString("utf8"));
    const bytes = Buffer.from(JSON.stringify({ ...value, adjustments: [] }));
    return { ...result, files: [{ name: candidate.file, contentBase64: bytes.toString("base64"), sizeBytes: bytes.length }] };
  });
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.fail).toHaveBeenCalledWith(expect.objectContaining({ code: "SCRIPT_FAILED_AFTER_RETRIES" }));
  expect(test.putOnce).not.toHaveBeenCalled();
});

it("leaves existing inline roadmap preflight runs on normal script generation", async () => {
  const test = setup(true);
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.readCurrentBytes).not.toHaveBeenCalled();
  expect(test.complete).toHaveBeenCalledTimes(1);
  expect(test.succeed).toHaveBeenCalledTimes(1);
  expect(test.putOnce.mock.calls[0]?.[0]).toBe("skill-trial-runs/trial/roadmap-dependencies.json");
});


it("reads exact saved S069 evidence for the same current authorized synthetic project", async () => {
  const test = setup();
  await executeQueuedTrialRuns(test.deps, { orgId });
  const [key, bytes] = test.putOnce.mock.calls[0]!;
  const row = { id: test.start.id, actorId, versionId, sampleInput: test.start.sampleInput,
    status: "succeeded" as const, output: null, durationMs: null, tokens: null, failureCode: null,
    failureStderr: null, attempts: 1,
    artifacts: [{ name: candidate.file, objectKey: key, mime: "application/octet-stream", sizeBytes: bytes.byteLength }] };
  const findForActor = vi.fn(async () => row);
  const get = vi.fn(async () => bytes);
  const context = { orgId, userId: actorId, projectId };
  const deps = { policy: { resolveProject: async () => projectId }, sources: { readCurrentBytes: test.readCurrentBytes },
    trials: { findForActor }, runs: test.deps.runs, objects: { get } };
  const ref = { trialRunId: test.start.id, versionId, expectedSha256: createHash("sha256").update(bytes).digest("hex") };
  const read = readW032RoadmapDependenciesDraft;
  await expect(read(deps, context, ref)).resolves.toMatchObject({
    basis: "SYNTHETIC_ROADMAP_PREFLIGHT_ONLY",
    receipt: { trialRunId: ref.trialRunId, versionId, sha256: ref.expectedSha256 },
    source: { ...test.reference, projectId },
    draft: { planStatus: "not-committed", adjustments: [{ itemId: "feature", reason: "dependency-later" }] },
  });
  expect(findForActor).toHaveBeenCalledWith({ orgId, actorId, id: ref.trialRunId });
  findForActor.mockClear();
  get.mockClear();
  await expect(read(deps, { ...context, projectId: "outside" }, ref)).resolves.toBeNull();
  expect(findForActor).not.toHaveBeenCalled();
  await expect(read(deps, { ...context, userId: "other" }, ref)).resolves.toBeNull();
  expect(get).not.toHaveBeenCalled();
  await expect(read(deps, context, { ...ref, versionId: "other-version" })).resolves.toBeNull();
  await expect(read(deps, context, { ...ref, expectedSha256: "0".repeat(64) })).resolves.toBeNull();

  const tampered = JSON.parse(Buffer.from(bytes).toString("utf8"));
  const fakeBytes = Buffer.from(JSON.stringify({ ...tampered, adjustments: [] }));
  findForActor.mockResolvedValueOnce({ ...row, artifacts: [{ ...row.artifacts[0]!, sizeBytes: fakeBytes.length }] });
  get.mockResolvedValueOnce(fakeBytes);
  await expect(read(deps, context, { ...ref, expectedSha256: createHash("sha256").update(fakeBytes).digest("hex") })).resolves.toBeNull();
  test.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  get.mockClear();
  await expect(read(deps, context, ref)).resolves.toBeNull();
  expect(get).not.toHaveBeenCalled();
});


it.each([
  [candidate.input, "dependency-changes-to-review", { dependencyMoves: [{ itemId: "feature" }], unresolvedPrerequisites: [] }],
  [{ syntheticOnly: true, outcomeIds: ["o"], items: [
    { itemId: "feature", requestedHorizon: "now", outcomeId: "o", dependencies: [{ itemId: "data", type: "external", acknowledged: false }] },
    { itemId: "data", requestedHorizon: "now", outcomeId: "o", dependencies: [] },
  ] }, "awaiting-dependency-acknowledgement", { dependencyMoves: [], unresolvedPrerequisites: [{ itemId: "feature", prerequisiteId: "data" }] }],
  [{ syntheticOnly: true, outcomeIds: ["o"], items: [{ itemId: "feature", requestedHorizon: "now", outcomeId: "o", dependencies: [] }] },
    "no-dependency-changes-detected", { dependencyMoves: [], unresolvedPrerequisites: [] }],
  [{ syntheticOnly: true, outcomeIds: ["o"], items: [{ itemId: "idea", requestedHorizon: "now", outcomeId: null, dependencies: [] }] },
    "dependency-changes-to-review", { dependencyMoves: [], unanchoredItemIds: ["idea"] }],
] as const)("triages persisted roadmap dependency output using real S069 bytes", async (input, status, expected) => {
  const test = setup(false, input);
  await executeQueuedTrialRuns(test.deps, { orgId });
  const [key, bytes] = test.putOnce.mock.calls[0]!;
  const row = { id: test.start.id, actorId, versionId, sampleInput: test.start.sampleInput, status: "succeeded" as const,
    output: null, durationMs: null, tokens: null, failureCode: null, failureStderr: null, attempts: 1,
    artifacts: [{ name: candidate.file, objectKey: key, mime: "application/octet-stream", sizeBytes: bytes.byteLength }] };
  const deps = {
    policy: { resolveProject: async () => projectId }, sources: { readCurrentBytes: test.readCurrentBytes },
    trials: { findForActor: async () => row }, runs: test.deps.runs, objects: { get: async () => bytes },
  };
  const actor = { orgId, userId: actorId, projectId };
  const receipt = { trialRunId: row.id, versionId, expectedSha256: createHash("sha256").update(bytes).digest("hex") };
  await expect(prepareW032RoadmapReview(deps, actor, receipt)).resolves.toMatchObject({
    basis: "W032_SYNTHETIC_DEPENDENCY_REVIEW_ONLY", status, ...expected, planStatus: "not-committed",
    reaffirmation: "NOT_EVALUATED_WITHOUT_APPROVED_BASE_AND_RANKING",
  });
  test.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  await expect(prepareW032RoadmapReview(deps, actor, receipt)).resolves.toBeNull();
});

it("opens a current roadmap review on the existing trial result product path", async () => {
  const test = setup();
  await executeQueuedTrialRuns(test.deps, { orgId });
  const [key, bytes] = test.putOnce.mock.calls[0]!;
  let row = { id: test.start.id, actorId, versionId, sampleInput: test.start.sampleInput,
    status: "succeeded" as "succeeded" | "running", output: "raw script is not the review", durationMs: null,
    tokens: null, failureCode: null, failureStderr: null, attempts: 1,
    artifacts: [{ name: candidate.file, objectKey: key, mime: "application/octet-stream", sizeBytes: bytes.byteLength }] };
  let currentPin = true;
  const get = vi.fn(async () => bytes);
  type Via = ConstructorParameters<typeof SkillTrialRunController>;
  const controller = new SkillTrialRunController(
    { readPinnedSkills: async () => currentPin ? test.deps.runs.readPinnedSkills(orgId, [versionId]) : [] } as unknown as Via[0],
    {} as Via[1],
    { findForActor: async (request: Parameters<Via[2]["findForActor"]>[0]) =>
      request.orgId === orgId && request.actorId === actorId && request.id === row.id ? row : null } as Via[2],
    {} as Via[3], {} as Via[4],
    { readCurrentBytes: test.readCurrentBytes }, { get } as unknown as Via[6], { resolveProject: async () => projectId },
  );
  const actor = { orgId, userId: actorId };
  const first = await controller.getTrialRun(actor, row.id);
  expect(JSON.parse(first.trialRun!.output)).toMatchObject({
    basis: "W032_SYNTHETIC_DEPENDENCY_REVIEW_ONLY", status: "dependency-changes-to-review",
    receipt: { trialRunId: row.id, versionId, sha256: createHash("sha256").update(bytes).digest("hex") },
    dependencyMoves: [{ itemId: "feature", from: "now", to: "next" }],
    planStatus: "not-committed", reaffirmation: "NOT_EVALUATED_WITHOUT_APPROVED_BASE_AND_RANKING",
  });
  expect(get).toHaveBeenCalledTimes(1);
  await expect(controller.getTrialRun({ ...actor, userId: "other" }, row.id)).rejects.toMatchObject({ status: 404 });
  expect(get).toHaveBeenCalledTimes(1);
  test.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  await expect(controller.getTrialRun(actor, row.id)).rejects.toMatchObject({ status: 404 });
  currentPin = false;
  await expect(controller.getTrialRun(actor, row.id)).rejects.toMatchObject({ status: 404 });
  row = { ...row, status: "running" };
  await expect(controller.getTrialRun(actor, row.id)).resolves.toMatchObject({ status: "running", trialRun: null });
});
