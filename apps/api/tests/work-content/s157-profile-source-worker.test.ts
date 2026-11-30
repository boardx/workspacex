import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { dataProfileTrialScript, prepareDataProfileTrial, readDataProfileDraft } from "../../src/application/skill/prepare-data-profile-trial";
import type { SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("synthetic-s157"), userId: "member-a" };
const project = "fixture-project";
const baseline = {
  syntheticOnly: true, mode: "profile", basis: "full", rowCount: 10,
  grainKeys: Array.from({ length: 10 }, (_, i) => i),
  metrics: [{ name: "units", values: Array.from({ length: 10 }, (_, i) => i + 1) }],
};

function fixture(document: unknown = baseline) {
  const bytes = Buffer.from(JSON.stringify(document));
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  const metadata = { artifactId: "metric-fixture", versionId: "fixture-v1", contentHash: sha256, sizeBytes: bytes.byteLength };
  const request = { compatibility: "S157-project-profile-v1", versionId: metadata.versionId, sha256 };
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (orgId, userId, projectId, locator) => {
    expect([orgId, userId, projectId, locator]).toEqual([
      actor.orgId, actor.userId, project, { versionId: metadata.versionId, expectedSha256: sha256 },
    ]);
    return { metadata, bytes };
  });
  const policy = { resolveProject: vi.fn().mockResolvedValue(project) };
  return { request, metadata, readCurrentBytes, policy, prepare: (raw: unknown = request) =>
    prepareDataProfileTrial(policy, { readCurrentBytes }, actor, raw) };
}

function archivedSkill() {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-data-profile/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-data-profile", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("Expected S157 archive");
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(skillContentDigest(skill)).toBe("15c53f49438b3eaa9ed4fe8f1ea42ca9bf931fa01657f0fba216450077668cc1");
  return skill;
}

it("executes the exact S157 worker on current synthetic data with traceable aggregate results", async () => {
  const archive = archivedSkill();
  const cases = [
    { fixture: baseline, grain: "verified", column: "profiled" },
    { fixture: { ...baseline, basis: "sample" }, grain: "unverified", column: "profiled" },
    { fixture: { ...baseline, grainKeys: [0, 0, ...baseline.grainKeys.slice(2)],
      metrics: [{ name: "units", values: [null, ...Array.from({ length: 9 }, () => 1)] }] },
      grain: "refuted", column: "suppressed-small-cell" },
  ];
  for (const scenario of cases) {
    const current = fixture(scenario.fixture);
    const input = await current.prepare();
    if (!input) throw new Error("Expected current fixture");
    const execution = await executeScript({
      script: dataProfileTrialScript(input), timeoutMs: 5000,
      inputFiles: archive.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const output = readDataProfileDraft(input, execution.files);
    expect(output).toMatchObject({
      source: { datasetId: current.metadata.artifactId, versionId: current.metadata.versionId, sha256: current.metadata.contentHash },
      grain: { status: scenario.grain }, columns: [{ status: scenario.column }], humanReviewRequired: true,
    });
    if (scenario.column === "profiled") expect(output?.columns[0]?.numeric).toMatchObject({ p50: 5, p99: 10 });
  }
});

it("refuses missing trusted scope, caller-defined source or bytes mismatching the artifact receipt", async () => {
  const current = fixture();
  expect(await current.prepare({ ...current.request, projectId: project })).toBeNull();
  current.policy.resolveProject.mockResolvedValueOnce(null);
  expect(await current.prepare()).toBeNull();
  expect(current.readCurrentBytes).not.toHaveBeenCalled();
  current.readCurrentBytes.mockResolvedValueOnce({
    metadata: current.metadata, bytes: Buffer.alloc(current.metadata.sizeBytes, 0x20),
  });
  expect(await current.prepare()).toBeNull();
  expect(await fixture({ ...baseline, source: { datasetId: "self-reported" } }).prepare()).toBeNull();
});

function pinnedProfile() {
  const skill = archivedSkill();
  const versionId = "profile-v1";
  return { versionId, stableName: skill.stableName, name: skill.name, content: "",
    package: { skillId: "s157", versionId, files: [...skill.files] } };
}

it("queues only the exact scoped profile through the existing submission controller", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const pinned = pinnedProfile();
  const current = fixture();
  const enqueue = vi.fn();
  const pinnedLookup = vi.fn().mockResolvedValue([pinned]);
  const controller = new SkillTrialRunController(
    { readPinnedSkills: pinnedLookup } as unknown as ConstructorParameters<typeof SkillTrialRunController>[0],
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[1],
    { enqueue } as unknown as ConstructorParameters<typeof SkillTrialRunController>[2], { kick: vi.fn(), tick: vi.fn() },
    {} as ConstructorParameters<typeof SkillTrialRunController>[4], { readCurrentBytes: current.readCurrentBytes },
    {} as ConstructorParameters<typeof SkillTrialRunController>[6], current.policy,
  );
  const send = () => controller.trialRun(actor, pinned.versionId, { versionId: pinned.versionId, sampleInput: JSON.stringify(current.request) });
  current.policy.resolveProject.mockResolvedValueOnce(null);
  await expect(send()).rejects.toMatchObject({ status: 404 });
  pinnedLookup.mockResolvedValueOnce([{ ...pinned, package: { ...pinned.package, files: [] } }]);
  await expect(send()).rejects.toMatchObject({ status: 404 });
  expect(enqueue).not.toHaveBeenCalled();
  await expect(send()).resolves.toHaveProperty("asyncTaskId");
  expect(enqueue).toHaveBeenCalledTimes(1);
});

it.each(["current", "revoked", "invalid-output", "changed-quantile"] as const)(
  "executes restricted S157 worker and persists only a current profile (%s)",
  async scenario => {
    const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
    const pinned = pinnedProfile();
    const current = fixture();
    if (scenario === "revoked") {
      const original = await current.readCurrentBytes(actor.orgId, actor.userId, project, {
        versionId: current.request.versionId, expectedSha256: current.request.sha256,
      });
      current.readCurrentBytes.mockClear().mockResolvedValueOnce(original)
        .mockRejectedValueOnce(new Error("fixture permission revoked"));
    }
    const sandbox = vi.fn(executeScript);
    if (scenario === "invalid-output" || scenario === "changed-quantile") {
      sandbox.mockImplementationOnce(async input => {
        const outcome = await executeScript(input);
        const file = outcome.files[0]!;
        const draft = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
        if (scenario === "invalid-output") draft.source.versionId = "changed";
        else draft.columns[0].numeric.p50 = 6;
        const bytes = Buffer.from(JSON.stringify(draft));
        return { ...outcome, files: [{ ...file, contentBase64: bytes.toString("base64"), sizeBytes: bytes.length }] };
      });
    }
    const putOnce = vi.fn();
    const succeed = vi.fn();
    const fail = vi.fn();
    const complete = vi.fn();
    const run = { id: "profile-trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(current.request) };
    await executeQueuedTrialRuns({
      store: { claimQueued: async () => [run], succeed, fail }, runs: { readPinnedSkills: async () => [pinned] },
      model: { complete }, sandbox: { run: sandbox }, objects: { putOnce },
      projectSources: { readCurrentBytes: current.readCurrentBytes }, syntheticTrialProject: current.policy,
      modelProvider: "test", modelId: "test", log: () => undefined,
    } as unknown as Parameters<typeof executeQueuedTrialRuns>[0], { orgId: actor.orgId });
    expect(complete).not.toHaveBeenCalled();
    expect(current.readCurrentBytes).toHaveBeenCalledTimes(2);
    expect(sandbox).toHaveBeenCalledTimes(1);
    if (scenario !== "current") {
      expect(succeed).not.toHaveBeenCalled();
      expect(putOnce).not.toHaveBeenCalled();
      expect(fail).toHaveBeenCalledWith(expect.objectContaining({
        code: scenario === "revoked" ? "DEPENDENCY_UNAVAILABLE" : "SCRIPT_FAILED_AFTER_RETRIES",
      }));
      return;
    }
    expect(fail).not.toHaveBeenCalled();
    expect(succeed).toHaveBeenCalledWith(expect.objectContaining({ tokens: 0 }));
    const [key, content] = putOnce.mock.calls[0]!;
    expect(key).toBe("skill-trial-runs/profile-trial/data-profile-draft.json");
    expect(JSON.parse(Buffer.from(content).toString("utf8"))).toMatchObject({
      source: { versionId: current.metadata.versionId, sha256: current.metadata.contentHash },
      grain: { status: "verified" }, columns: [{ numeric: { p50: 5 } }],
    });
    const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
    const terminal = succeed.mock.calls[0]![0];
    const row = { ...run, status: "succeeded" as const, output: terminal.output, artifacts: terminal.artifacts,
      durationMs: 10, tokens: 0, attempts: 1, failureCode: null, failureStderr: null };
    const findForActor = vi.fn<SkillTrialRunStore["findForActor"]>(async ({ actorId, orgId, id }) =>
      actorId === actor.userId && orgId === actor.orgId && id === run.id ? row : null);
    const get = vi.fn().mockResolvedValue(content);
    const controller = new SkillTrialRunController(
      { readPinnedSkills: vi.fn().mockResolvedValue([pinned]) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[0],
      {} as ConstructorParameters<typeof SkillTrialRunController>[1],
      { findForActor } as unknown as ConstructorParameters<typeof SkillTrialRunController>[2],
      { kick: vi.fn(), tick: vi.fn() }, {} as ConstructorParameters<typeof SkillTrialRunController>[4],
      { readCurrentBytes: current.readCurrentBytes }, { get } as unknown as ConstructorParameters<typeof SkillTrialRunController>[6], current.policy,
    );
    const readBack = await controller.getTrialRun(actor, run.id);
    expect(JSON.parse(readBack.trialRun?.output ?? "null")).toEqual(JSON.parse(Buffer.from(content).toString("utf8")));
    expect(get).toHaveBeenCalledWith(key);
    get.mockClear();
    await expect(controller.getTrialRun({ ...actor, userId: "other-member" }, run.id)).rejects.toMatchObject({ status: 404 });
    current.readCurrentBytes.mockRejectedValueOnce(new Error("profile source revoked"));
    await expect(controller.getTrialRun(actor, run.id)).rejects.toMatchObject({ status: 404 });
    expect(get).not.toHaveBeenCalled();
    get.mockResolvedValueOnce(Buffer.from(Buffer.from(content).toString("utf8").replace('"fixture-v1"', '"fixture-v2"')));
    await expect(controller.getTrialRun(actor, run.id)).rejects.toMatchObject({ status: 404 });
    get.mockResolvedValueOnce(Buffer.from(Buffer.from(content).toString("utf8").replace('"p50":5', '"p50":6')));
    await expect(controller.getTrialRun(actor, run.id)).rejects.toMatchObject({ status: 404 });
  },
);
