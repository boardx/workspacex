import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { ProjectSourceVersionStale } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { readW030CarryoverPressure } from "../../src/application/work-content/read-w030-carryover-pressure";
import { toOrgId } from "../../src/domain/org-id";

const orgId = toOrgId("test-org");
const actorId = "test-actor";
const projectId = "test-project";
const versionId = "installed-test";
const candidate = {
  packId: "work-sprint-capacity", stableName: "sprint-planning", method: "scripts/capacity.cjs",
  file: "sprint-carryover-source-draft.json", input: {
    syntheticOnly: true, market: "US", startDate: "2026-11-30", endDate: "2026-12-04", ceremonyHours: 0,
    members: [{ principalId: "member", allocation: 1, ptoDates: [], onCallDates: [], recurringMeetingHoursPerWeek: 0 }],
    mustItems: [{ candidateId: "awaiting-estimate", estimateSource: "missing" }],
    carryover: [{ candidateId: "existing", tier: "must", remainingPersonDays: 4,
      estimateSource: "carryover-remaining", carryReason: "underestimated", carryCount: 2 }],
  },
};

function setup(inline = false) {
  const pack = JSON.parse(readFileSync(new URL(`../../../../skills/starter-packs/${candidate.packId}/0.2.0.json`, import.meta.url), "utf8"));
  const skill = { versionId, stableName: candidate.stableName, content: "offline candidate",
    package: { skillId: "synth-skill", versionId, files: pack.skills[0].files } };
  const bytes = Buffer.from(JSON.stringify(candidate.input));
  const reference = { artifactId: "input", versionId: "input-version", sha256: versionContentHash([computeContentHash(bytes)]) };
  const metadata = { artifactId: reference.artifactId, versionId: reference.versionId,
    contentHash: reference.sha256, sizeBytes: bytes.length };
  const start = { id: "trial", actorId, versionId, sampleInput: JSON.stringify(inline ? candidate.input : { compatibility: "S070-project-carryover-capacity-v1", source: reference }) };
  const readCurrentBytes = vi.fn(async () => ({ metadata, bytes }));
  const succeed = vi.fn();
  const fail = vi.fn();
  const complete = vi.fn(async () => ({ text: [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/capacity.cjs'));",
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'inline-capacity.json'), JSON.stringify(method.preflight(${JSON.stringify(candidate.input)})));`,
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
  return { deps, readCurrentBytes, succeed, fail, complete, sandbox, putOnce, start, skill };
}

it("executes exact S070 method and persists a source-bound carryover draft", async () => {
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
    mode: "capacity-carryover-preflight",
    carryover: { remainingLoad: 4, status: "carryover-alone-exceeds-limit",
      chronicCarryover: [{ candidateId: "existing", kind: "chronic-carryover" }] },
  });
});

it("withholds the S070 draft when authorized source becomes stale during the run", async () => {
  const test = setup();
  const read = test.readCurrentBytes.getMockImplementation()!;
  test.readCurrentBytes.mockImplementationOnce(read).mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(test.succeed).not.toHaveBeenCalled();
  expect(test.putOnce).not.toHaveBeenCalled();
  expect(test.complete).not.toHaveBeenCalled();
});

it("withholds a structurally untrusted worker output with erased carryover risks", async () => {
  const test = setup();
  test.sandbox.mockImplementationOnce(async call => {
    const result = await executeScript(call);
    const artifact = result.files[0]!;
    const value = JSON.parse(Buffer.from(artifact.contentBase64, "base64").toString("utf8"));
    const bytes = Buffer.from(JSON.stringify({ ...value, carryover: { ...value.carryover, chronicCarryover: [] } }));
    return { ...result, files: [{ name: candidate.file, contentBase64: bytes.toString("base64"), sizeBytes: bytes.length }] };
  });
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.fail).toHaveBeenCalledWith(expect.objectContaining({ code: "SCRIPT_FAILED_AFTER_RETRIES" }));
  expect(test.putOnce).not.toHaveBeenCalled();
});

it("leaves existing inline carryover runs on normal script generation", async () => {
  const test = setup(true);
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.readCurrentBytes).not.toHaveBeenCalled();
  expect(test.complete).toHaveBeenCalledTimes(1);
  expect(test.succeed).toHaveBeenCalledTimes(1);
  expect(test.putOnce.mock.calls[0]?.[0]).toBe("skill-trial-runs/trial/inline-capacity.json");
});


it("reopens only exact actor-owned current carryover evidence for W030 intake", async () => {
  const test = setup();
  await executeQueuedTrialRuns(test.deps, { orgId });
  const [key, bytes] = test.putOnce.mock.calls[0]!;
  const reader = readW030CarryoverPressure;
  const candidateRow = { id: test.start.id, actorId, versionId, sampleInput: test.start.sampleInput,
    status: "succeeded" as const, output: null, durationMs: null, tokens: null, failureCode: null, failureStderr: null, attempts: 1,
    artifacts: [{ name: candidate.file, objectKey: key, mime: "application/octet-stream", sizeBytes: bytes.byteLength }] };
  const findForActor = vi.fn(async () => candidateRow);
  const get = vi.fn(async () => bytes);
  const context = { orgId, userId: actorId, projectId };
  const deps = { policy: { resolveProject: async () => projectId }, sources: { readCurrentBytes: test.readCurrentBytes },
    trials: { findForActor }, runs: test.deps.runs, objects: { get } };
  const ref = { trialRunId: test.start.id, versionId, expectedSha256: createHash("sha256").update(bytes).digest("hex") };
  await expect(reader(deps, context, ref)).resolves.toMatchObject({
    basis: "SYNTHETIC_CARRYOVER_ONLY", status: "carryover-alone-exceeds-limit",
    receipt: { trialRunId: ref.trialRunId, versionId, sha256: ref.expectedSha256 },
    remainingPersonDays: 4, committedLoadLimitPersonDays: 3, chronicCarryoverIds: ["existing"],
    source: { projectId, versionId: "input-version" },
  });
  expect(findForActor).toHaveBeenCalledWith({ orgId, actorId, id: ref.trialRunId });
  findForActor.mockClear();
  get.mockClear();
  await expect(reader(deps, { ...context, projectId: "wrong-project" }, ref)).resolves.toBeNull();
  expect(findForActor).not.toHaveBeenCalled();
  await expect(reader(deps, { ...context, userId: "other" }, ref)).resolves.toBeNull();
  expect(get).not.toHaveBeenCalled();
  await expect(reader(deps, context, { ...ref, expectedSha256: "0".repeat(64) })).resolves.toBeNull();
  await expect(reader(deps, context, { ...ref, versionId: "old" })).resolves.toBeNull();
  const tampered = JSON.parse(Buffer.from(bytes).toString("utf8"));
  tampered.carryover.chronicCarryover = [];
  const fakeBytes = Buffer.from(JSON.stringify(tampered));
  findForActor.mockResolvedValueOnce({ ...candidateRow, artifacts: [{ ...candidateRow.artifacts[0]!, sizeBytes: fakeBytes.length }] });
  get.mockResolvedValueOnce(fakeBytes);
  await expect(reader(deps, context, { ...ref, expectedSha256: createHash("sha256").update(fakeBytes).digest("hex") })).resolves.toBeNull();
  test.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  get.mockClear();
  await expect(reader(deps, context, ref)).resolves.toBeNull();
  expect(get).not.toHaveBeenCalled();
});
