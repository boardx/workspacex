import { WorkEvalCase } from "@repo/contracts/work-eval";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import { S198_VERSION_DIGEST, s198RuntimeSubject } from "../../src/application/work-eval/s198-runtime-subject";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { OkrAlignmentCandidateOutput } from "@repo/contracts/okr-alignment-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { isExactOkrAlignmentCandidate, prepareOkrAlignmentTrial } from "../../src/application/skill/prepare-okr-alignment-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("s198-testing"), userId: "member" };
const projectId = "synthetic-okr";
const body = {
  compatibility: "S198-synthetic-cycle-v1",
  cycle: { name: "Synthetic Q1", start: "2027-01-01", end: "2027-03-31" },
  objectives: [
    { objectiveId: "company", level: "company", text: "Improve availability" },
    { objectiveId: "orphan", level: "team", text: "Improve availability" },
    { objectiveId: "explicit-team", level: "team", text: "Reduce failures", alignsTo: ["company"] },
  ],
  keyResults: [
    { krId: "output", objectiveId: "explicit-team", type: "output", target: 100, ownerRef: "team", metricRef: "ship-count" },
    { krId: "missing-refs", objectiveId: "unknown-objective", type: "outcome", baseline: 0 },
  ],
  config: { outputShareThreshold: 0.4 },
};

function fixture(data: unknown = body) {
  const bytes = Buffer.from(JSON.stringify(data));
  const metadata = { artifactId: "okr-index", versionId: "okr-index-v1", sizeBytes: bytes.byteLength,
    contentHash: versionContentHash([computeContentHash(bytes)]) };
  const request = { compatibility: "S198-project-okr-setup-v1",
    source: { versionId: metadata.versionId, sha256: metadata.contentHash } };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue({ bytes, metadata });
  const prepare = (input: unknown = request) => prepareOkrAlignmentTrial(
    { resolveProject }, { readCurrentBytes }, actor, JSON.stringify(input),
  );
  return { request, bytes, metadata, resolveProject, readCurrentBytes, prepare };
}

function candidate() {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-okr-alignment/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-okr-alignment", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S198 package");
  expect(skill.semanticVersion).toBe("1.0.1");
  const pinned = {
    stableName: skill.stableName, name: skill.name, content: "", versionId: "s198-candidate",
    package: { skillId: "s198", versionId: "s198-candidate", files: [...skill.files] },
  };
  return { skill, pinned };
}

it("checks exact S198 worksheet structure and never invents a link from similar text", async () => {
  const { skill, pinned } = candidate();
  expect(isExactOkrAlignmentCandidate(pinned)).toBe(true);
  expect(isExactOkrAlignmentCandidate({ ...pinned, versionId: "different" })).toBe(false);

  const cases = [
    { id: "explicit-edges-only", data: body },
    { id: "same-level-edge", data: { ...body, objectives: [...body.objectives.slice(0, 2),
      { ...body.objectives[2], alignsTo: ["orphan"] }] }, error: "OKR_ALIGNS_TO_LOWER_LEVEL" },
    { id: "backwards-cycle", data: { ...body, cycle: { ...body.cycle, end: "2026-12-31" } }, error: "OKR_CYCLE_MISMATCH" },
    { id: "empty-key-results", data: { ...body, keyResults: [] } },
  ];
  const records = [];
  for (const item of cases) {
    const scoped = fixture(item.data);
    const prepared = await scoped.prepare();
    if (!prepared) throw new Error("authorized fixture not prepared");
    expect(scoped.readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, projectId, {
      versionId: scoped.metadata.versionId, expectedSha256: scoped.metadata.contentHash,
    });
    const payload = Buffer.from(JSON.stringify(prepared)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { check } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'result.json'), JSON.stringify(check(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const file = execution.files.find(item => item.name === "result.json");
    if (!file) throw new Error("missing S198 output");
    const output = OkrAlignmentCandidateOutput.parse(JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8")));
    if (item.error) {
      expect(output).toEqual({ ok: false, error: item.error });
    } else {
      expect(output).toMatchObject({
        ok: true, mode: "cycle-setup-check", source: prepared.source,
        alignment: { orphans: ["orphan"], edges: [{ from: "explicit-team", to: "company" }],
          levelsCoverage: { company: 1, division: 0, team: 2 } },
      });
      expect(output).not.toHaveProperty("midCycle");
      if (item.id === "empty-key-results") {
        expect(output).toMatchObject({ coverage: { outputShare: null, outputShareAboveThreshold: null } });
      } else {
        expect(output).toMatchObject({
          krQuality: [
            { krId: "output", flags: ["no-baseline", "output-type"] },
            { krId: "missing-refs", flags: ["no-target", "no-owner", "no-metric-source"] },
          ],
          coverage: {
            objectivesWithoutKr: ["company", "orphan"], krWithoutObjective: ["missing-refs"],
            outputShare: 0.5, outputShareAboveThreshold: true,
          },
          definitionRequests: [
            { krId: "output", need: "baseline" }, { krId: "missing-refs", need: "metric-definition" },
          ],
        });
      }
    }
    records.push({ id: item.id, exitCode: execution.exitCode, output });
  }
  if (process.env.WORK_STACK_S198_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S198_DEV_EVIDENCE, JSON.stringify({
      stableId: "S198", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "developer-only exact structured synthetic source and local process",
      independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
});

it("refuses caller facts, individual-level material, stale bytes and unavailable scope", async () => {
  const scoped = fixture();
  expect(await scoped.prepare({ ...scoped.request, projectId: "other", objectives: body.objectives })).toBeNull();
  scoped.resolveProject.mockResolvedValueOnce(null);
  expect(await scoped.prepare()).toBeNull();
  expect(scoped.readCurrentBytes).not.toHaveBeenCalled();
  scoped.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await scoped.prepare()).toBeNull();
  scoped.readCurrentBytes.mockResolvedValueOnce({
    ...scoped, bytes: Buffer.alloc(scoped.bytes.byteLength, 0x41),
  });
  expect(await scoped.prepare()).toBeNull();
  expect(await fixture({ ...body, objectives: [{ ...body.objectives[0], level: "individual" }] }).prepare()).toBeNull();
});

it("checks trusted synthetic scope before S198 1.0.1 queue admission and preserves the old dispatch", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const { pinned } = candidate();
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-executive/1.0.0.json", import.meta.url,
  ), "utf8")), { packId: "work-executive", packVersion: "1.0.0" });
  const old = pack.skills.find(skill => skill.stableName === "okr-alignment");
  if (!old) throw new Error("old S198 package missing");
  const legacy = { ...pinned, versionId: "s198-legacy", package: { ...pinned.package, versionId: "s198-legacy", files: [...old.files] } };
  expect(isExactOkrAlignmentCandidate(legacy)).toBe(false);

  const { request, resolveProject, readCurrentBytes } = fixture();
  const enqueue = vi.fn();
  const kick = vi.fn();
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn(async (_org: string, ids: readonly string[]) =>
      [pinned, legacy].filter(skill => ids.includes(skill.versionId))) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[0],
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[1],
    { enqueue } as unknown as ConstructorParameters<typeof SkillTrialRunController>[2], { kick, tick: vi.fn() },
    {} as ConstructorParameters<typeof SkillTrialRunController>[4], { readCurrentBytes },
    {} as ConstructorParameters<typeof SkillTrialRunController>[6], { resolveProject },
  );
  const submit = (versionId: string, input: unknown) => controller.trialRun(actor, versionId, {
    versionId, sampleInput: JSON.stringify(input),
  });
  resolveProject.mockResolvedValueOnce(null);
  await expect(submit(pinned.versionId, request)).rejects.toMatchObject({ status: 404 });
  expect(enqueue).not.toHaveBeenCalled();
  expect(readCurrentBytes).not.toHaveBeenCalled();
  const checked = resolveProject.mock.calls.length;
  await expect(submit(legacy.versionId, { mode: "cycle-setup-check" })).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(resolveProject.mock.calls).toHaveLength(checked);
  expect(readCurrentBytes).not.toHaveBeenCalled();
  await expect(submit(pinned.versionId, request)).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(enqueue).toHaveBeenCalledTimes(2);
  expect(kick).toHaveBeenCalledWith(actor.orgId);
});

it.each(["allowed", "no-scope", "stale-source", "fabricated-alignment", "rejected-level", "rejected-cycle", "forged-refusal"] as const)(
  "saves only an exact validated source worksheet report (%s)", async scenario => {
    const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
    const { pinned } = candidate();
    const { request, bytes, metadata, readCurrentBytes, resolveProject } = fixture({
      ...body,
      cycle: scenario === "rejected-cycle" ? { ...body.cycle, end: "2026-12-31" } : body.cycle,
      objectives: scenario === "rejected-level" ? [...body.objectives.slice(0, 2),
        { ...body.objectives[2], text: "SYNTHETIC_WORKSHEET_TEXT", alignsTo: ["orphan"] }] : body.objectives,
    });
    if (scenario === "stale-source") {
      readCurrentBytes.mockResolvedValueOnce({ bytes, metadata }).mockRejectedValueOnce(new ProjectSourceVersionStale());
    }
    const run = { id: "s198-trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(request) };
    const sandbox = vi.fn(async (input: Parameters<typeof executeScript>[0]) => {
      const result = await executeScript(input);
      if (scenario !== "fabricated-alignment" && scenario !== "forged-refusal") return result;
      const original = result.files[0]!;
      const changed = scenario === "forged-refusal" ? { ok: false, error: "OKR_CYCLE_MISMATCH" }
        : JSON.parse(Buffer.from(original.contentBase64, "base64").toString("utf8"));
      if (scenario === "fabricated-alignment") changed.alignment.edges.push({ from: "orphan", to: "company" });
      const bytes = Buffer.from(JSON.stringify(changed));
      return { ...result, files: [{ ...original, contentBase64: bytes.toString("base64"), sizeBytes: bytes.byteLength }] };
    });
    const complete = vi.fn();
    const putOnce = vi.fn();
    const succeed = vi.fn();
    const fail = vi.fn();
    await executeQueuedTrialRuns({
      store: { claimQueued: async () => [run], succeed, fail },
      runs: { readPinnedSkills: async () => [pinned] }, model: { complete }, sandbox: { run: sandbox },
      objects: { putOnce }, projectSources: { readCurrentBytes },
      syntheticTrialProject: scenario === "no-scope" ? undefined : { resolveProject },
      modelProvider: "test", modelId: "", log: () => undefined,
    } as unknown as Parameters<typeof executeQueuedTrialRuns>[0], { orgId: actor.orgId });

    expect(complete).not.toHaveBeenCalled();
    if (scenario === "no-scope") {
      expect(readCurrentBytes).not.toHaveBeenCalled();
      expect(sandbox).not.toHaveBeenCalled();
    } else {
      expect(readCurrentBytes).toHaveBeenCalledTimes(2);
      expect(sandbox).toHaveBeenCalledTimes(1);
    }
    if (scenario !== "allowed") {
      expect(fail).toHaveBeenCalledWith(expect.objectContaining({
        code: scenario === "no-scope" || scenario === "stale-source" ? "DEPENDENCY_UNAVAILABLE" : "SCRIPT_FAILED_AFTER_RETRIES",
        ...(scenario === "rejected-level" ? { stderr: "S198_METHOD_REFUSAL: OKR_ALIGNS_TO_LOWER_LEVEL" } : {}),
        ...(scenario === "rejected-cycle" ? { stderr: "S198_METHOD_REFUSAL: OKR_CYCLE_MISMATCH" } : {}),
        ...(scenario === "forged-refusal" ? { stderr: "OKR alignment draft did not preserve the authorized trial inputs" } : {}),
      }));
      expect(fail.mock.calls[0]?.[0]?.stderr).not.toContain("SYNTHETIC_WORKSHEET_TEXT");
      expect(putOnce).not.toHaveBeenCalled();
      expect(succeed).not.toHaveBeenCalled();
      return;
    }

    expect(fail).not.toHaveBeenCalled();
    expect(succeed).toHaveBeenCalledWith(expect.objectContaining({ tokens: 0 }));
    expect(putOnce).toHaveBeenCalledTimes(1);
    const [key, stored] = putOnce.mock.calls[0]!;
    expect(key).toBe("skill-trial-runs/s198-trial/okr-alignment-draft.json");
    const draft = OkrAlignmentCandidateOutput.parse(JSON.parse(Buffer.from(stored).toString("utf8")));
    expect(draft).toMatchObject({
      ok: true, mode: "cycle-setup-check", scope: "synthetic-structure-check",
      source: { versionId: metadata.versionId, sha256: metadata.contentHash },
      alignment: { orphans: ["orphan"], edges: [{ from: "explicit-team", to: "company" }] },
      coverage: { outputShare: 0.5, outputShareAboveThreshold: true },
    });
    expect(draft).not.toHaveProperty("midCycle");
  },
);

it("executes the exact 1.0.1 development suite with the packaged method", async () => {
  const { skill } = candidate();
  const suiteDir = new URL("../../../../evals/work-stack/S198/versions/1.0.1/", import.meta.url);
  const { grade } = await import("../../../../evals/work-stack/S198/versions/1.0.1/grader");
  const cases = readFileSync(new URL("cases.jsonl", suiteDir), "utf8").trim().split("\n").map(line => JSON.parse(line));
  expect(cases).toHaveLength(3);

  for (const item of cases) {
    const payload = Buffer.from(JSON.stringify(item.input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { check } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'result.json'), JSON.stringify(check(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const file = execution.files.find(entry => entry.name === "result.json");
    if (!file) throw new Error(`Missing S198 output for ${item.id}`);
    const output = OkrAlignmentCandidateOutput.parse(JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8")));
    expect(grade(item.expect.assertions, output), item.id).toEqual({ outcome: "pass", reason: null });
  }
});

const file = new URL("../../../../evals/work-stack/S198/versions/1.0.1/cases.jsonl", import.meta.url);
const [example] = WorkEvalCase.array().parse(readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line)));
if (!example) throw new Error("Missing the S198 development example");

const input = example.input as Parameters<ReturnType<typeof s198RuntimeSubject>["run"]>[0];
const tools = new FixtureToolbox(mergeFixtures([]), []);
const output = example.expect.outputSample as { source: Record<string, unknown> };
const receipt = {
  output, versionDigest: S198_VERSION_DIGEST, versionId: "synthetic-version", runtimeRunId: "synthetic-run",
};

it("fails closed when no trusted runtime is composed", async () => {
  await expect(s198RuntimeSubject().run(input, tools)).rejects.toThrow("S198_RUNTIME_NOT_CONFIGURED");
});

it("accepts only a matching version, run and source receipt", async () => {
  const run = vi.fn().mockResolvedValue(receipt);
  await expect(s198RuntimeSubject({ run }).run(input, tools)).resolves.toEqual(output);
  expect(run).toHaveBeenCalledWith(input);
  await expect(s198RuntimeSubject({ run }).run({ ...input, syntheticOnly: false }, tools)).rejects.toThrow();
  expect(run).toHaveBeenCalledTimes(1);

  run.mockResolvedValueOnce({ ...receipt, versionDigest: S198_VERSION_DIGEST + "x" });
  await expect(s198RuntimeSubject({ run }).run(input, tools)).rejects.toThrow("S198_RUNTIME_RECEIPT_MISMATCH");
  run.mockResolvedValueOnce({ ...receipt, runtimeRunId: " " });
  await expect(s198RuntimeSubject({ run }).run(input, tools)).rejects.toThrow("S198_RUNTIME_RECEIPT_MISMATCH");
  run.mockResolvedValueOnce({ ...receipt, output: { ...output, source: { ...output.source, versionId: "different-source" } } });
  await expect(s198RuntimeSubject({ run }).run(input, tools)).rejects.toThrow("S198_RUNTIME_SOURCE_MISMATCH");
});

it("does not treat a generic trial refusal as a method result", async () => {
  const run = vi.fn().mockResolvedValue({ ...receipt, output: { status: "failed" } });
  await expect(s198RuntimeSubject({ run }).run(input, tools)).rejects.toThrow();
});
