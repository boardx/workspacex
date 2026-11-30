import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { SopCompileOutput } from "@repo/contracts/sop-authoring-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { isExactSopAuthoringCandidate, prepareSopAuthoringTrial } from "../../src/application/skill/prepare-sop-authoring-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { sample } from "./support/sop-source-fixture";

const actor = { orgId: toOrgId("s019-source"), userId: "member" };
const projectId = "synthetic-sop-project";

function sampleSource() {
  const input = sample();
  const { ref: _ref, ...material } = input.materials[0]!;
  return {
    audience: input.audience,
    snapshot: {
      kind: "synthetic-sop-structured-source-v1",
      process: {
        ...material,
        steps: material.steps.map(({ evidence: _evidence, changeOrigin: _changeOrigin, ...step }) => step),
        exceptions: material.exceptions.map(({ evidence: _evidence, ...exception }) => exception),
      },
    },
  };
}

function fixture(snapshot: unknown = sampleSource().snapshot) {
  const bytes = Buffer.from(JSON.stringify(snapshot));
  const versionId = "source-v2";
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  const artifactId = "source-doc";
  const request = {
    compatibility: "S019-project-structured-sop-v1", audience: sampleSource().audience, source: { versionId, sha256 },
  };
  const resolved = { bytes, metadata: { versionId, artifactId, contentHash: sha256, sizeBytes: bytes.length } };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue(resolved);
  const prepare = (input: unknown = request) => prepareSopAuthoringTrial(
    { resolveProject }, { readCurrentBytes }, actor, JSON.stringify(input),
  );
  return { request, artifactId, resolved, resolveProject, readCurrentBytes, prepare };
}

function exactSop() {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-sop/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-sop", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S019 package");
  const pinned = {
    stableName: skill.stableName, name: skill.name, content: "", versionId: "skill-v1",
    package: { skillId: "s019", versionId: "skill-v1", files: [...skill.files] },
  };
  return { skill, pinned };
}

it("compiles the exactly bound S019 package with evidence derived from the current upload", async () => {
  const { skill, pinned } = exactSop();
  expect(skill.semanticVersion).toBe("0.1.0");
  expect(isExactSopAuthoringCandidate(pinned)).toBe(true);
  expect(isExactSopAuthoringCandidate({ ...pinned, versionId: "wrong-v1" })).toBe(false);

  const { artifactId, request, readCurrentBytes, prepare } = fixture();
  const prepared = await prepare();
  if (!prepared) throw new Error("authorized source not prepared");
  expect(readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, projectId, {
    versionId: request.source.versionId, expectedSha256: request.source.sha256,
  });
  const ref = { kind: "artifact", id: artifactId, version: request.source.versionId };
  expect(prepared.source).toMatchObject({ ...ref, sha256: request.source.sha256 });
  expect(prepared.input.sources).toEqual([ref]);

  const payload = Buffer.from(JSON.stringify(prepared.input)).toString("base64");
  const execution = await executeScript({
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { compile } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compile.cjs'));",
      `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'draft.json'), JSON.stringify(compile(input)));",
    ].join("\n"),
    timeoutMs: 5_000,
  });
  expect(execution.exitCode, execution.stderr).toBe(0);
  const stored = execution.files.find(file => file.name === "draft.json");
  if (!stored) throw new Error("missing draft");
  const draft = SopCompileOutput.parse(JSON.parse(Buffer.from(stored.contentBase64, "base64").toString("utf8")));
  expect(draft.status).toBe("draft");
  expect(draft.provenance).toEqual([ref]);
  for (const step of draft.steps) expect(step.evidence).toEqual([ref]);
  for (const exception of draft.exceptions) expect(exception.evidence).toEqual([ref]);
  expect(Object.values(draft.approvalBlock).every(slot => slot.signedBy === null && slot.signedAt === null)).toBe(true);
});

it("refuses caller-supplied bodies, missing scope, stale bytes and authority claims in the upload", async () => {
  const scoped = fixture();
  expect(await scoped.prepare({ ...scoped.request, projectId: "other", materials: [] })).toBeNull();
  scoped.resolveProject.mockResolvedValueOnce(null);
  expect(await scoped.prepare()).toBeNull();
  expect(scoped.readCurrentBytes).not.toHaveBeenCalled();

  scoped.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await scoped.prepare()).toBeNull();
  scoped.readCurrentBytes.mockResolvedValueOnce({
    ...scoped.resolved, bytes: Buffer.alloc(scoped.resolved.bytes.length, 0x41),
  });
  expect(await scoped.prepare()).toBeNull();

  const source = sampleSource().snapshot;
  const augmented = fixture({ ...source, process: { ...source.process, steps: [
    { ...source.process.steps[0], evidence: [{ kind: "artifact", id: "foreign", version: "foreign-v1" }] },
  ] } });
  expect(await augmented.prepare()).toBeNull();
});

it("preserves existing supplied-material submissions and requires trusted scope for the new locator", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const { pinned } = exactSop();
  const { request, resolveProject, readCurrentBytes } = fixture();
  const enqueue = vi.fn();
  const kick = vi.fn();
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn().mockResolvedValue([pinned]) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[0],
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[1],
    { enqueue } as unknown as ConstructorParameters<typeof SkillTrialRunController>[2], { kick, tick: vi.fn() },
    {} as ConstructorParameters<typeof SkillTrialRunController>[4],
    { readCurrentBytes }, {} as ConstructorParameters<typeof SkillTrialRunController>[6], { resolveProject },
  );
  const submit = (input: unknown) => controller.trialRun(actor, pinned.versionId, {
    versionId: pinned.versionId, sampleInput: JSON.stringify(input),
  });

  resolveProject.mockResolvedValueOnce(null);
  await expect(submit(request)).rejects.toMatchObject({ status: 404 });
  await expect(submit({ ...sample(), compatibility: request.compatibility })).rejects.toMatchObject({ status: 404 });
  expect(readCurrentBytes).not.toHaveBeenCalled();
  expect(enqueue).not.toHaveBeenCalled();
  const policyChecks = resolveProject.mock.calls.length;
  await expect(submit(sample())).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(resolveProject.mock.calls).toHaveLength(policyChecks);
  expect(readCurrentBytes).not.toHaveBeenCalled();

  await expect(submit(request)).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(readCurrentBytes).toHaveBeenCalledTimes(1);
  expect(enqueue).toHaveBeenCalledTimes(2);
  expect(kick).toHaveBeenCalledWith(actor.orgId);
});

it.each(["allowed", "no-scope", "source-revoked", "signed-output", "legacy-supplied"] as const)(
  "keeps S019 locator-based output unsigned and source-bound (%s)", async scenario => {
    const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
    const { pinned } = exactSop();
    const { artifactId, request, resolved, resolveProject, readCurrentBytes } = fixture();
    const run = {
      id: "sop-trial", actorId: actor.userId, versionId: pinned.versionId,
      sampleInput: JSON.stringify(scenario === "legacy-supplied" ? sample() : request),
    };
    if (scenario === "source-revoked") {
      readCurrentBytes.mockResolvedValueOnce(resolved).mockRejectedValueOnce(new ProjectSourceVersionStale());
    }
    const sandbox = vi.fn(async (input: Parameters<typeof executeScript>[0]) => {
      const answer = await executeScript(input);
      if (scenario !== "signed-output") return answer;
      const file = answer.files[0]!;
      const parsed = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
      parsed.draft.approvalBlock.approver.signedBy = "not-authorized";
      const bytes = Buffer.from(JSON.stringify(parsed));
      return { ...answer, files: [{ ...file, contentBase64: bytes.toString("base64"), sizeBytes: bytes.length }] };
    });
    const putOnce = vi.fn();
    const legacyPayload = Buffer.from(JSON.stringify(sample())).toString("base64");
    const complete = vi.fn().mockResolvedValue({ text: [
      "```run_script",
      "const fs = require('node:fs'), path = require('node:path');",
      "const { compile } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compile.cjs'));",
      `const input = JSON.parse(Buffer.from('${legacyPayload}', 'base64').toString('utf8'));`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'sop-draft.json'), JSON.stringify(compile(input)));",
      "console.log('Legacy supplied input received');",
      "```",
    ].join("\n"), tokens: 0 });
    const succeed = vi.fn();
    const fail = vi.fn();

    await executeQueuedTrialRuns({
      store: { claimQueued: async () => [run], succeed, fail },
      runs: { readPinnedSkills: async () => [pinned] }, model: { complete }, sandbox: { run: sandbox },
      objects: { putOnce }, projectSources: { readCurrentBytes },
      syntheticTrialProject: scenario === "no-scope" ? undefined : { resolveProject },
      modelProvider: "test", modelId: "test", log: () => undefined,
    } as unknown as Parameters<typeof executeQueuedTrialRuns>[0], { orgId: actor.orgId });

    if (scenario === "legacy-supplied") {
      expect(readCurrentBytes).not.toHaveBeenCalled();
      expect(complete).toHaveBeenCalledTimes(1);
      expect(fail).not.toHaveBeenCalled();
      expect(succeed).toHaveBeenCalledWith(expect.objectContaining({ output: expect.stringContaining("Legacy supplied input received") }));
      expect(putOnce).toHaveBeenCalledWith("skill-trial-runs/sop-trial/sop-draft.json", expect.any(Uint8Array), expect.any(String));
      return;
    }
    expect(complete).not.toHaveBeenCalled();
    if (scenario === "no-scope") {
      expect(readCurrentBytes).not.toHaveBeenCalled();
      expect(sandbox).not.toHaveBeenCalled();
    } else {
      expect(sandbox).toHaveBeenCalledTimes(1);
      expect(readCurrentBytes).toHaveBeenCalledTimes(2);
    }
    if (scenario !== "allowed") {
      expect(fail).toHaveBeenCalledWith(expect.objectContaining({
        code: scenario === "signed-output" ? "SCRIPT_FAILED_AFTER_RETRIES" : "DEPENDENCY_UNAVAILABLE",
      }));
      expect(putOnce).not.toHaveBeenCalled();
      expect(succeed).not.toHaveBeenCalled();
      return;
    }
    expect(fail).not.toHaveBeenCalled();
    expect(succeed).toHaveBeenCalledWith(expect.objectContaining({ tokens: 0 }));
    expect(putOnce).toHaveBeenCalledTimes(1);
    const [key, bytes] = putOnce.mock.calls[0]!;
    expect(key).toBe("skill-trial-runs/sop-trial/sop-source-draft.json");
    const stored = JSON.parse(Buffer.from(bytes).toString("utf8"));
    expect(stored.source).toEqual({
      kind: "artifact", id: artifactId, version: request.source.versionId, sha256: request.source.sha256,
    });
    const output = SopCompileOutput.parse(stored.draft);
    expect(output.status).toBe("draft");
    expect(Object.values(output.approvalBlock).every(slot => slot.signedBy === null && slot.signedAt === null)).toBe(true);
  },
);
