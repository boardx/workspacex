import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { ProjectSourceVersionStale } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const orgId = toOrgId("test-org");
const actorId = "test-actor";
const projectId = "test-project";
const versionId = "installed-test";
const candidate = {
  packId: "work-design-traceability", stableName: "design-handoff", method: "scripts/trace.cjs",
  file: "handoff-scope-source-draft.json", input: {
    syntheticOnly: true, prototypeVersionId: "prototype-v1", requirementIds: ["R1", "R2"],
    requirementPriorities: [{ requirementId: "R2", priority: "must" }],
    screens: [{ screenIndex: 0, nodes: [{ nodeId: "N1", requirementIds: ["R1"] }] }],
    criteria: [{ criterionId: "C1", requirementId: "R1", screenIndex: 0, nodeIds: ["N1"] }],
    draftSlices: [{ draftId: "D1", kind: "vertical-slice", title: "Intake", criterionIds: ["C1"] }],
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
  const start = { id: "trial", actorId, versionId, sampleInput: JSON.stringify(inline ? candidate.input : { compatibility: "S076-project-handoff-scope-v1", source: reference }) };
  const readCurrentBytes = vi.fn(async () => ({ metadata, bytes }));
  const succeed = vi.fn();
  const fail = vi.fn();
  const complete = vi.fn(async () => ({ text: [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/trace.cjs'));",
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'inline-handoff.json'), JSON.stringify(method.trace(${JSON.stringify(candidate.input)})));`,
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
  return { deps, readCurrentBytes, succeed, fail, complete, sandbox, putOnce };
}

it("executes exact S076 method and persists a source-bound design scope draft", async () => {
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
    mode: "synthetic-draft-scope-check", scopeState: "blocked",
    uncoveredMust: ["R2"], gapsAcceptedBy: null,
    workItemDrafts: [{ draftId: "D1", nodeIds: ["N1"], requirementIds: ["R1"] }],
  });
});

it("withholds the S076 draft when authorized source becomes stale during the run", async () => {
  const test = setup();
  const read = test.readCurrentBytes.getMockImplementation()!;
  test.readCurrentBytes.mockImplementationOnce(read).mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(test.succeed).not.toHaveBeenCalled();
  expect(test.putOnce).not.toHaveBeenCalled();
  expect(test.complete).not.toHaveBeenCalled();
});

it("withholds a structurally untrusted worker output with erased must gaps", async () => {
  const test = setup();
  test.sandbox.mockImplementationOnce(async call => {
    const result = await executeScript(call);
    const artifact = result.files[0]!;
    const value = JSON.parse(Buffer.from(artifact.contentBase64, "base64").toString("utf8"));
    const bytes = Buffer.from(JSON.stringify({ ...value, uncoveredMust: [], scopeState: "clear" }));
    return { ...result, files: [{ name: candidate.file, contentBase64: bytes.toString("base64"), sizeBytes: bytes.length }] };
  });
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.fail).toHaveBeenCalledWith(expect.objectContaining({ code: "SCRIPT_FAILED_AFTER_RETRIES" }));
  expect(test.putOnce).not.toHaveBeenCalled();
});

it("leaves existing inline design handoff runs on normal script generation", async () => {
  const test = setup(true);
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.readCurrentBytes).not.toHaveBeenCalled();
  expect(test.complete).toHaveBeenCalledTimes(1);
  expect(test.succeed).toHaveBeenCalledTimes(1);
  expect(test.putOnce.mock.calls[0]?.[0]).toBe("skill-trial-runs/trial/inline-handoff.json");
});
