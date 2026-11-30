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
  file: "business-model-canvas-draft.json",
  input: {
    compatibility: "S199-synthetic-canvas-v1", syntheticOnly: true, mode: "decompose",
    subject: { name: "Synthetic venture", kind: "proposed-venture" },
    sources: [{ kind: "document", ref: "sample-doc", asOf: "2026-11-10" }],
    statements: [{ element: "customer-segments", statement: "Independent studios", sourceRef: "sample-doc" }],
  },
};

function setup({ legacy = false, locator = true } = {}) {
  const packPath = legacy ? "work-executive/1.0.0.json" : "work-business-model/0.1.0.json";
  const pack = JSON.parse(readFileSync(new URL(`../../../../skills/starter-packs/${packPath}`, import.meta.url), "utf8"));
  const entry = pack.skills.find((item: { stableName: string }) => item.stableName === "business-model-analysis");
  if (!entry) throw new Error("missing packaged business-model-analysis");
  const skill = { versionId, stableName: "business-model-analysis", content: "offline candidate",
    package: { skillId: "synth-skill", versionId, files: entry.files } };
  const bytes = Buffer.from(JSON.stringify(candidate.input));
  const reference = { artifactId: "input", versionId: "input-version", sha256: versionContentHash([computeContentHash(bytes)]) };
  const metadata = { artifactId: reference.artifactId, versionId: reference.versionId,
    contentHash: reference.sha256, sizeBytes: bytes.length };
  const start = { id: "trial", actorId, versionId, sampleInput: JSON.stringify(locator ? { compatibility: "S199-project-business-model-v1", source: { versionId: reference.versionId, sha256: reference.sha256 } } : candidate.input) };
  const readCurrentBytes = vi.fn(async () => ({ metadata, bytes }));
  const succeed = vi.fn();
  const fail = vi.fn();
  const complete = vi.fn(async () => ({ text: [
    "```run_script",
    "require('node:fs').writeFileSync(require('node:path').join(process.env.SKILL_SANDBOX_OUT_DIR, 'legacy.json'), '{}');",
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


it("saves only the verified bounded canvas from the exact S199 trial", async () => {
  const test = setup();
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.fail).not.toHaveBeenCalled();
  expect(test.complete).not.toHaveBeenCalled();
  expect(test.readCurrentBytes).toHaveBeenCalledTimes(2);
  expect(test.sandbox.mock.calls[0]?.[0].script).toContain("scripts/decompose.cjs");
  expect(test.succeed).toHaveBeenCalledTimes(1);
  expect(test.putOnce).toHaveBeenCalledTimes(1);
  const [key, bytes] = test.putOnce.mock.calls[0]!;
  expect(key).toBe(`skill-trial-runs/trial/${candidate.file}`);
  expect(JSON.parse(Buffer.from(bytes).toString("utf8"))).toMatchObject({
    source: { versionId: "input-version", artifactId: "input" },
    canvas: { status: "provisional", sensitivity: "exec-confidential", canvas: expect.arrayContaining([
      { element: "customer-segments", entries: [{ evidenceState: "stated", statement: "Independent studios", sourceRef: "sample-doc" }] },
      { element: "cost-structure", entries: [{ evidenceState: "missing", statement: null }] },
    ]) },
  });
});

it("rechecks the source after execution and cannot write when it is stale", async () => {
  const test = setup();
  const read = test.readCurrentBytes.getMockImplementation()!;
  test.readCurrentBytes.mockImplementationOnce(read).mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.sandbox).toHaveBeenCalledTimes(1);
  expect(test.fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(test.putOnce).not.toHaveBeenCalled();
});

it("rejects an altered canvas before storage", async () => {
  const test = setup();
  test.sandbox.mockImplementationOnce(async call => {
    const result = await executeScript(call);
    const artifact = result.files[0]!;
    const output = JSON.parse(Buffer.from(artifact.contentBase64, "base64").toString("utf8"));
    output.canvas.canvas[0].entries[0].statement = "Invented";
    const bytes = Buffer.from(JSON.stringify(output));
    return { ...result, files: [{ name: candidate.file, contentBase64: bytes.toString("base64"), sizeBytes: bytes.length }] };
  });
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.fail).toHaveBeenCalledWith(expect.objectContaining({ code: "SCRIPT_FAILED_AFTER_RETRIES" }));
  expect(test.putOnce).not.toHaveBeenCalled();
});

it("rejects a source locator on the wrong package and inline input on the exact candidate", async () => {
  for (const test of [setup({ legacy: true }), setup({ locator: false })]) {
    expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
    expect(test.fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
    expect(test.readCurrentBytes).not.toHaveBeenCalled();
    expect(test.complete).not.toHaveBeenCalled();
    expect(test.sandbox).not.toHaveBeenCalled();
  }
});

it("keeps older inline runs on their ordinary model path", async () => {
  const test = setup({ legacy: true, locator: false });
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.complete).toHaveBeenCalledTimes(1);
  expect(test.succeed).toHaveBeenCalledTimes(1);
  expect(test.readCurrentBytes).not.toHaveBeenCalled();
});
