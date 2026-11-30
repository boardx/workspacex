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
const metric = { kpiId: "resolved", name: "Resolved cases", unit: "cases", grain: "week", intent: "Count completed cases" };
const candidate = {
  packId: "work-kpi-design", stableName: "kpi-design", method: "scripts/design.cjs", file: "kpi-design-source-draft.json",
  input: {
    syntheticOnly: true, mode: "design-new", objective: "Understand weekly case completion", reviewCadence: "weekly",
    parent: metric, children: [{ ...metric, kpiId: "a", name: "Segment A" }, { ...metric, kpiId: "b", name: "Segment B" }],
    tolerance: 0,
  },
};

function setup(inline = false) {
  const pack = JSON.parse(readFileSync(new URL(`../../../../skills/starter-packs/${candidate.packId}/0.1.0.json`, import.meta.url), "utf8"));
  const skill = { versionId, stableName: candidate.stableName, content: "offline candidate",
    package: { skillId: "synth-skill", versionId, files: pack.skills[0].files } };
  const bytes = Buffer.from(JSON.stringify(candidate.input));
  const reference = { artifactId: "input", versionId: "input-version", sha256: versionContentHash([computeContentHash(bytes)]) };
  const metadata = { artifactId: reference.artifactId, versionId: reference.versionId,
    contentHash: reference.sha256, sizeBytes: bytes.length };
  const start = { id: "trial", actorId, versionId, sampleInput: JSON.stringify(inline ? candidate.input : { compatibility: "S162-project-kpi-design-v1", source: reference }) };
  const readCurrentBytes = vi.fn(async () => ({ metadata, bytes }));
  const succeed = vi.fn();
  const fail = vi.fn();
  const complete = vi.fn(async () => ({ text: [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/design.cjs'));",
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'kpi-design.json'), JSON.stringify(method.design(${JSON.stringify(candidate.input)})));`,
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

it("executes exact S162 method and persists a source-bound KPI design draft", async () => {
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
    objective: candidate.input.objective, handoff: "definitions-and-observations-required",
    decompositionChecks: [{ parent: "resolved", children: ["a", "b"], relation: "sum", tolerance: 0 }],
  });
});

it("withholds the S162 draft when authorized source becomes stale during the run", async () => {
  const test = setup();
  const read = test.readCurrentBytes.getMockImplementation()!;
  test.readCurrentBytes.mockImplementationOnce(read).mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(test.succeed).not.toHaveBeenCalled();
  expect(test.putOnce).not.toHaveBeenCalled();
  expect(test.complete).not.toHaveBeenCalled();
});

it("withholds a structurally untrusted worker output with a different objective", async () => {
  const test = setup();
  test.sandbox.mockImplementationOnce(async call => {
    const result = await executeScript(call);
    const artifact = result.files[0]!;
    const value = JSON.parse(Buffer.from(artifact.contentBase64, "base64").toString("utf8"));
    const bytes = Buffer.from(JSON.stringify({ ...value, objective: "different objective" }));
    return { ...result, files: [{ name: candidate.file, contentBase64: bytes.toString("base64"), sizeBytes: bytes.length }] };
  });
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.fail).toHaveBeenCalledWith(expect.objectContaining({ code: "SCRIPT_FAILED_AFTER_RETRIES" }));
  expect(test.putOnce).not.toHaveBeenCalled();
});

it("leaves existing internal inline KPI composition on normal script generation", async () => {
  const test = setup(true);
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.readCurrentBytes).not.toHaveBeenCalled();
  expect(test.complete).toHaveBeenCalledTimes(1);
  expect(test.succeed).toHaveBeenCalledTimes(1);
  expect(test.putOnce.mock.calls[0]?.[0]).toBe("skill-trial-runs/trial/kpi-design.json");
});
