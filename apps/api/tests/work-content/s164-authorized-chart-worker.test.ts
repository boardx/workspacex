import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { dashboardVisualizationTrialScript, prepareDashboardVisualizationTrial, readDashboardVisualizationDraft } from "../../src/application/skill/prepare-dashboard-visualization-trial";
import type { SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("synthetic-s164"), userId: "member" };
const projectId = "fixture-chart-project";
function dataset() {
  const raw = { datasetId: "aggregate-snapshot", timeWindow: { from: "2026-10-01", to: "2026-10-05" },
    timezone: "Asia/Shanghai", unit: "units", metric: "number", rows: [
      { x: "2026-10-03", y: "0", series: "fixture" },
      { x: "2026-10-02", y: null, series: "fixture" },
      { x: "2026-10-01", y: "18.00", series: "fixture" },
    ] };
  const keys = new Set<string>();
  JSON.stringify(raw, (key, value) => { if (key) keys.add(key); return value; });
  const sha256 = createHash("sha256").update(JSON.stringify(raw, [...keys].sort())).digest("hex");
  return { ...raw, sha256 };
}
const draftInput = { syntheticOnly: true, mode: "spec", intent: "trend", audience: "dashboard", question: "Fixture trend", locale: "en-US", dataset: dataset() };

function fixture(payload: unknown = draftInput) {
  const bytes = Buffer.from(JSON.stringify(payload));
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  const metadata = { artifactId: "aggregate-fixture", versionId: "fixture-version", contentHash: sha256, sizeBytes: bytes.length };
  const request = { compatibility: "S164-project-visualization-v1", versionId: metadata.versionId, sha256 };
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (...args) => {
    expect(args).toEqual([actor.orgId, actor.userId, projectId, { versionId: metadata.versionId, expectedSha256: sha256 }]);
    return { metadata, bytes };
  });
  const policy = { resolveProject: vi.fn().mockResolvedValue(projectId) };
  return { request, metadata, readCurrentBytes, policy, prepare: (raw: unknown = request) =>
    prepareDashboardVisualizationTrial(policy, { readCurrentBytes }, actor, raw) };
}

function archivedSkill() {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/data-workflows/1.1.0.json", import.meta.url,
  ), "utf8")), { packId: "data-workflows", packVersion: "1.1.0" });
  const skill = pack.skills.find(item => item.stableName === "data-visualization");
  if (!skill) throw new Error("Missing chart Skill");
  expect(skill.semanticVersion).toBe("1.1.0");
  expect(skillContentDigest(skill)).toBe("642b82f625bf638b599c25cb4ec9766794e15fd10d078a62b54be077fc23b59f");

  return skill;
}

it("plots exact authorized source points in the restricted S164 archive worker and validates physical output", async () => {
  const skill = archivedSkill();
  const current = fixture();
  const input = await current.prepare();
  if (!input) throw new Error("Expected current chart fixture");
  const outcome = await executeScript({ script: dashboardVisualizationTrialScript(input), timeoutMs: 5000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })) });
  expect(outcome.exitCode, outcome.stderr).toBe(0);
  expect(readDashboardVisualizationDraft(input, outcome.files)).toMatchObject({
    source: { artifactId: current.metadata.artifactId, versionId: current.metadata.versionId, sha256: current.request.sha256 },
    draft: { status: "partial", charts: [{ dataTable: [{ y: "18.00" }, { y: null }, { y: "0" }],
      spec: { chartType: "line", missing: "gap" }, visualCheck: "not-performed" }] },
  });
  const file = outcome.files[0]!;
  const changed = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
  changed.draft.charts[0].dataTable[1].y = "0";
  expect(readDashboardVisualizationDraft(input, [{ ...file, contentBase64: Buffer.from(JSON.stringify(changed)).toString("base64") }])).toBeNull();
});

it("refuses caller scope, forged validation claims and stale source", async () => {
  const current = fixture();
  expect(await current.prepare({ ...current.request, projectId })).toBeNull();
  current.policy.resolveProject.mockResolvedValueOnce(null);
  expect(await current.prepare()).toBeNull();
  expect(current.readCurrentBytes).not.toHaveBeenCalled();
  current.readCurrentBytes.mockRejectedValueOnce(new Error("version is no longer current"));
  expect(await current.prepare()).toBeNull();
  expect(await fixture({ ...draftInput, validationGate: { gate: "pass" } }).prepare()).toBeNull();
});

function pinnedChart() {
  const skill = archivedSkill();
  const versionId = "chart-v1";
  return { versionId, stableName: skill.stableName, name: skill.name, content: "",
    package: { skillId: "s164", versionId, files: [...skill.files] } };
}

it("queues only an authorized exact S164 chart package through the normal trial submission", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedChart();
  const current = fixture();
  const enqueue = vi.fn();
  const lookup = vi.fn().mockResolvedValue([pinned]);
  const controller = new SkillTrialRunController(
    { readPinnedSkills: lookup } as unknown as ConstructorParameters<typeof SkillTrialRunController>[0],
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[1],
    { enqueue } as unknown as ConstructorParameters<typeof SkillTrialRunController>[2], { kick: vi.fn(), tick: vi.fn() },
    {} as ConstructorParameters<typeof SkillTrialRunController>[4], { readCurrentBytes: current.readCurrentBytes },
    {} as ConstructorParameters<typeof SkillTrialRunController>[6], current.policy,
  );
  const send = () => controller.trialRun(actor, pinned.versionId, { versionId: pinned.versionId, sampleInput: JSON.stringify(current.request) });
  current.policy.resolveProject.mockResolvedValueOnce(null);
  await expect(send()).rejects.toMatchObject({ status: 404 });
  lookup.mockResolvedValueOnce([{ ...pinned, package: { ...pinned.package, files: [] } }]);
  await expect(send()).rejects.toMatchObject({ status: 404 });
  expect(enqueue).not.toHaveBeenCalled();
  await expect(send()).resolves.toHaveProperty("asyncTaskId");
  expect(enqueue).toHaveBeenCalledTimes(1);
});

it.each(["current", "revoked", "changed-point"] as const)("runs the exact S164 worker and verifies before save (%s)", async scenario => {
  const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
  const pinned = pinnedChart();
  const current = fixture();
  if (scenario === "revoked") {
    const original = await current.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: current.request.versionId, expectedSha256: current.request.sha256,
    });
    current.readCurrentBytes.mockClear().mockResolvedValueOnce(original).mockRejectedValueOnce(new Error("source revoked"));
  }
  const sandbox = vi.fn(executeScript);
  if (scenario === "changed-point") {
    sandbox.mockImplementationOnce(async args => {
      const result = await executeScript(args);
      const file = result.files[0]!;
      const output = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
      output.draft.charts[0].dataTable[1].y = "0";
      const bytes = Buffer.from(JSON.stringify(output));
      return { ...result, files: [{ ...file, sizeBytes: bytes.length, contentBase64: bytes.toString("base64") }] };
    });
  }
  const putOnce = vi.fn();
  const succeed = vi.fn();
  const fail = vi.fn();
  const complete = vi.fn();
  const run = { id: "s164-trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(current.request) };
  await executeQueuedTrialRuns({
    store: { claimQueued: async () => [run], succeed, fail },
    runs: { readPinnedSkills: async () => [pinned] },
    model: { complete }, sandbox: { run: sandbox }, objects: { putOnce },
    projectSources: { readCurrentBytes: current.readCurrentBytes }, syntheticTrialProject: current.policy,
    modelProvider: "test", modelId: "test", log: () => undefined,
  } as unknown as Parameters<typeof executeQueuedTrialRuns>[0], { orgId: actor.orgId });
  expect(complete).not.toHaveBeenCalled();
  expect(current.readCurrentBytes).toHaveBeenCalledTimes(2);
  expect(sandbox).toHaveBeenCalledTimes(1);
  if (scenario !== "current") {
    expect(putOnce).not.toHaveBeenCalled();
    expect(succeed).not.toHaveBeenCalled();
    expect(fail).toHaveBeenCalledWith(expect.objectContaining({
      code: scenario === "revoked" ? "DEPENDENCY_UNAVAILABLE" : "SCRIPT_FAILED_AFTER_RETRIES",
    }));
    return;
  }
  expect(fail).not.toHaveBeenCalled();
  expect(succeed).toHaveBeenCalledWith(expect.objectContaining({ tokens: 0 }));
  const [key, bytes] = putOnce.mock.calls[0]!;
  expect(key).toBe("skill-trial-runs/s164-trial/chart-spec.json");
  expect(JSON.parse(Buffer.from(bytes).toString("utf8"))).toMatchObject({
    source: { artifactId: current.metadata.artifactId, sha256: current.request.sha256 },
    draft: { status: "partial", charts: [{ dataTable: [{ y: "18.00" }, { y: null }, { y: "0" }] }] },
  });

  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const terminal = succeed.mock.calls[0]![0];
  const row = { ...run, status: "succeeded" as const, output: terminal.output, artifacts: terminal.artifacts,
    durationMs: 10, tokens: 0, attempts: 1, failureCode: null, failureStderr: null };
  const findForActor = vi.fn<SkillTrialRunStore["findForActor"]>(async ({ actorId, orgId, id }) =>
    actorId === actor.userId && orgId === actor.orgId && id === run.id ? row : null);
  const get = vi.fn().mockResolvedValue(bytes);
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn().mockResolvedValue([pinned]) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[0],
    {} as ConstructorParameters<typeof SkillTrialRunController>[1],
    { findForActor } as unknown as ConstructorParameters<typeof SkillTrialRunController>[2],
    { kick: vi.fn(), tick: vi.fn() }, {} as ConstructorParameters<typeof SkillTrialRunController>[4],
    { readCurrentBytes: current.readCurrentBytes }, { get } as unknown as ConstructorParameters<typeof SkillTrialRunController>[6], current.policy,
  );
  const readBack = await controller.getTrialRun(actor, run.id);
  expect(JSON.parse(readBack.trialRun?.output ?? "null")).toEqual(JSON.parse(Buffer.from(bytes).toString("utf8")));
  expect(get).toHaveBeenCalledWith(key);
  get.mockClear();
  await expect(controller.getTrialRun({ ...actor, userId: "other-member" }, run.id)).rejects.toMatchObject({ status: 404 });
  current.readCurrentBytes.mockRejectedValueOnce(new Error("project source revoked"));
  await expect(controller.getTrialRun(actor, run.id)).rejects.toMatchObject({ status: 404 });
  expect(get).not.toHaveBeenCalled();
  get.mockResolvedValueOnce(Buffer.from(Buffer.from(bytes).toString("utf8").replace('"y":"18.00"', '"y":"19.00"')));
  await expect(controller.getTrialRun(actor, run.id)).rejects.toMatchObject({ status: 404 });
});
