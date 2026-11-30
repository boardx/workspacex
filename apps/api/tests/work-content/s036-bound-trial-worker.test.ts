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
  file: "proposal-quote-draft.json",
  input: {
    compatibility: "S036-synthetic-quote-v1", syntheticOnly: true, mode: "new-deal", currency: "USD",
    catalog: { sourceRef: "synthetic-catalog", lines: [{ sku: "plan", currency: "USD", taxBasis: "exclusive", listUnitMinor: 10_000 }] },
    discountPolicy: { sourceRef: "synthetic-policy", managerMaxBps: 500, dealDeskMaxBps: 1_000, financeExecMaxBps: 2_000 },
    requestedLines: [{ sku: "plan", quantity: 2, requestedNetUnitMinor: 9_500 }],
  },
};

function setup({ legacy = false, locator = true } = {}) {
  const packPath = legacy ? "work-sales/1.0.0.json" : "work-proposal-quote/0.1.0.json";
  const pack = JSON.parse(readFileSync(new URL(`../../../../skills/starter-packs/${packPath}`, import.meta.url), "utf8"));
  const entry = pack.skills.find((item: { stableName: string }) => item.stableName === "proposal-builder");
  if (!entry) throw new Error("missing packaged proposal-builder");
  const skill = { versionId, stableName: "proposal-builder", content: "offline candidate",
    package: { skillId: "synth-skill", versionId, files: entry.files } };
  const bytes = Buffer.from(JSON.stringify(candidate.input));
  const reference = { artifactId: "input", versionId: "input-version", sha256: versionContentHash([computeContentHash(bytes)]) };
  const metadata = { artifactId: reference.artifactId, versionId: reference.versionId,
    contentHash: reference.sha256, sizeBytes: bytes.length };
  const start = { id: "trial", actorId, versionId, sampleInput: JSON.stringify(locator ? { compatibility: "S036-project-proposal-quote-v1", source: { versionId: reference.versionId, sha256: reference.sha256 } } : candidate.input) };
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


it("saves only the verified internal quote from the exact S036 trial", async () => {
  const test = setup();
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.fail).not.toHaveBeenCalled();
  expect(test.complete).not.toHaveBeenCalled();
  expect(test.readCurrentBytes).toHaveBeenCalledTimes(2);
  expect(test.sandbox.mock.calls[0]?.[0].script).toContain("scripts/quote.cjs");
  expect(test.succeed).toHaveBeenCalledTimes(1);
  expect(test.putOnce).toHaveBeenCalledTimes(1);
  const [key, bytes] = test.putOnce.mock.calls[0]!;
  expect(key).toBe(`skill-trial-runs/trial/${candidate.file}`);
  expect(JSON.parse(Buffer.from(bytes).toString("utf8"))).toMatchObject({
    source: { versionId: "input-version", artifactId: "input" },
    quote: { status: "internal-draft", readiness: "human-review-required", subtotalExTaxMinor: 19_000,
      lines: [{ sku: "plan", requiredApproval: "manager" }], taxAmount: "not-computed" },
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

it("rejects an altered approval level before storage", async () => {
  const test = setup();
  test.sandbox.mockImplementationOnce(async call => {
    const result = await executeScript(call);
    const artifact = result.files[0]!;
    const output = JSON.parse(Buffer.from(artifact.contentBase64, "base64").toString("utf8"));
    output.quote.lines[0].requiredApproval = "none";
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
