import { Global, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { SYNTHETIC_TRIAL_PROJECT } from "../../src/application/skill/synthetic-trial-project";
import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { WorkEvalCase } from "@repo/contracts/work-eval";
import { OkrAlignmentCandidateInput } from "@repo/contracts/okr-alignment-candidate";
import { grade } from "../../../../evals/work-stack/S198/versions/1.0.1/grader";
import { workSkillSourceContentDigest } from "../../src/domain/skill/work-skill-content-digest";
import { S198_VERSION_DIGEST } from "../../src/application/work-eval/s198-runtime-subject";
import { afterAll, beforeAll, expect, it } from "vitest";
import { prepareOkrAlignmentTrial } from "../../src/application/skill/prepare-okr-alignment-trial";
import { addOrgMember, addProjectMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";
import { ARTIFACT_REPOSITORY, OBJECT_STORE, type ArtifactRepository, type ObjectStore } from "../../src/application/artifact/ports";
import { AGENT_RUN_STORE, type AgentRunStore } from "../../src/application/agent-run/ports";
import { executeQueuedTrialRuns } from "../../src/application/skill/execute-trial-run";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { materializeArtifact } from "../../src/application/artifact/materialize-artifact";
import { PROJECT_SOURCE_BYTES } from "../../src/application/skill/prepare-evidence-review-trial";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";


const orgId = toOrgId("s198-" + randomUUID());
const otherOrgId = toOrgId("s198-other-" + randomUUID());
const projectId = randomUUID();
const otherProjectId = randomUUID();
const actor = { orgId, projectId, userId: "member" };
const policy = { resolveProject: async (principal: { orgId: string; userId: string }) =>
  principal.orgId === orgId && principal.userId === actor.userId ? projectId : null };
const headers = (user: string, org = orgId) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${org}` });
let app: Awaited<ReturnType<typeof NestFactory.create>>;
let base: string;


beforeAll(async () => {
  await ensureDatabase();
  await migrateOnce();
  await seedOrg({ orgId, projectId });
  for (const user of ["member", "other"]) await addOrgMember(orgId, user, "consultant", null);
  await addOrgMember(orgId, "admin", "admin", null);
  await seedOrg({ orgId: otherOrgId, projectId: otherProjectId });
  await addOrgMember(otherOrgId, actor.userId, "consultant", null);
  await addProjectMember(orgId, projectId, actor.userId, "member", null);
  Object.assign(process.env, {
    KERNEL_ALLOW_TEST_PRINCIPAL: "1", KERNEL_QUIET: "1", KERNEL_AGENT_RUN_AUTOSTART: "0",
    KERNEL_SKILL_TRIALRUN_AUTOSTART: "0", SKILL_STARTER_PACK_ROOT: resolve("../../skills/starter-packs"),
  });
  const { KernelModule } = await import("../../src/kernel.module");
  @Global()
  @Module({ providers: [{ provide: SYNTHETIC_TRIAL_PROJECT, useValue: policy }], exports: [SYNTHETIC_TRIAL_PROJECT] })
  class ScopedTestPolicyModule {}
  @Module({ imports: [ScopedTestPolicyModule, KernelModule] })
  class IsolatedTrialModule {}
  app = await NestFactory.create(IsolatedTrialModule, { logger: false, abortOnError: false });
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId, otherOrgId);
});


const candidate = { id: "S198", pack: "work-okr-alignment", stableName: "okr-alignment", version: "1.0.1",
  method: "scripts/check.cjs", filename: "okr-alignment-draft.json",
  input: {
    compatibility: "S198-synthetic-cycle-v1",
    cycle: { name: "Synthetic Q1", start: "2027-01-01", end: "2027-03-31" },
    objectives: [
      { objectiveId: "company", level: "company", text: "Improve availability" },
      { objectiveId: "orphan", level: "team", text: "Improve availability" },
      { objectiveId: "team", level: "team", text: "Reduce failures", alignsTo: ["company"] },
    ],
    keyResults: [
      { krId: "output", objectiveId: "team", type: "output", target: 100, ownerRef: "team", metricRef: "ship-count" },
    ],
    config: { outputShareThreshold: 0.4 },
  },
  changes: { keyResults: [] },
};

it("executes, saves and reads the exact isolated S198 draft", async () => {
  const imported = await importWorkPack(base, `admin:${orgId}`, candidate.pack, "0.1.0");
  expect(imported.versionIds).toHaveLength(1);
  const versionId = imported.versionIds[0]!;
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const sources = app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const { input } = candidate;
  const upload = (data: unknown, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId,
    title: "Synthetic project worksheet", parts: { original: Buffer.from(JSON.stringify(data)) },
  });
  const sourceFile = await upload(input);
  const outside = await materializeArtifact(files, {
    orgId: otherOrgId, projectId: otherProjectId, actorId: actor.userId, source: "upload",
    title: "Other organization's synthetic worksheet", parts: { original: Buffer.from(JSON.stringify(input)) },
  });
  const ref = (file: typeof sourceFile) => ({ versionId: file.versionId, sha256: file.contentHash });
  const requestFor = (source: ReturnType<typeof ref>) => ({ compatibility: "S198-project-okr-setup-v1", source });
  const request = requestFor(ref(sourceFile));
  const post = (user: string, sample: unknown = request) => fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(sample) }),
  });
  const get = (id: string, user = actor.userId, org = orgId) => fetch(`${base}/skill-trial-runs/${id}`, { headers: headers(user, org) });
  const deniedSubmit = {
    memberWithoutProject: (await post("other")).status,
    wrongProject: (await post(actor.userId, requestFor(ref(outside)))).status,
    wrongDigest: (await post(actor.userId, requestFor({ ...ref(sourceFile), sha256: "0".repeat(64) }))).status,
    selfReported: (await post(actor.userId, { ...request, input })).status,
  };
  expect(deniedSubmit).toEqual({ memberWithoutProject: 404, wrongProject: 404, wrongDigest: 404, selfReported: 404 });
  const accept = async (sample: unknown = request) => {
    const response = await post(actor.userId, sample);
    expect(response.status, await response.clone().text()).toBe(201);
    return (await response.json()).asyncTaskId as string;
  };
  const [skill] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(skill?.content).toContain(`version: ${candidate.version}`);
  expect(skill?.stableName).toBe(candidate.stableName);
  const versionDigest = "sha256:" + workSkillSourceContentDigest(skill!.package!.files.map(file => ({
    path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
  })));
  expect(versionDigest).toBe(S198_VERSION_DIGEST);
  const script = skill?.package?.files.find(file => file.path === candidate.method);
  expect(script).toBeDefined();
  let sandboxCalls = 0;
  let modelCalls = 0;
  const tick = (afterSandbox?: () => Promise<unknown>) => executeQueuedTrialRuns({
    store, objects, runs, projectSources: sources, syntheticTrialProject: policy,
    model: { complete: async () => { modelCalls++; throw Error("Unexpected model call"); } },
    sandbox: { run: async call => {
      expect(call.inputFiles?.find(file => file.name === script!.path)?.contentBase64).toBe(script!.contentBase64);
      sandboxCalls++;
      const result = await executeScript(call);
      await afterSandbox?.();
      return result;
    } }, modelProvider: "none", modelId: "", log: () => undefined,
  }, { orgId });
  const find = (id: string) => store.findForActor({ orgId, actorId: actor.userId, id });
  const id = await accept();
  expect(await tick()).toBe(1);
  const row = await find(id);
  expect(row?.status, row?.failureStderr ?? "").toBe("succeeded");
  expect(row?.artifacts).toHaveLength(1);
  const bytes = await objects.get(row!.artifacts[0]!.objectKey);
  expect(bytes).not.toBeNull();
  const draft = JSON.parse(Buffer.from(bytes!).toString("utf8"));
  expect(row!.artifacts[0]!.name).toBe(candidate.filename);
  expect(draft).toMatchObject({ ok: true, mode: "cycle-setup-check",
    alignment: { edges: [{ from: "team", to: "company" }], orphans: ["orphan"] } });
  const expectedSha256 = createHash("sha256").update(bytes!).digest("hex");
  const readCurrent = (principal = actor) => prepareOkrAlignmentTrial(policy, sources, principal, JSON.stringify(request));
  expect(await readCurrent()).not.toBeNull();
  expect(await readCurrent({ ...actor, userId: "other" })).toBeNull();
  const response = await get(id);
  expect(response.status).toBe(200);
  const readback = await response.json();
  expect(readback).toMatchObject({ status: "succeeded", trialRun: { versionId, artifacts: row?.artifacts } });
  expect((await get(id, "other")).status).toBe(404);
  expect((await get(id, actor.userId, otherOrgId)).status).toBe(404);

  const staleId = await accept();
  expect(await tick(() => upload({ ...input, ...candidate.changes }, sourceFile.artifactId))).toBe(1);
  const stale = await find(staleId);
  expect(stale).toMatchObject({ status: "failed", artifacts: [], failureCode: "DEPENDENCY_UNAVAILABLE" });
  expect(await objects.get(`skill-trial-runs/${staleId}/${candidate.filename}`)).toBeNull();
  expect(await readCurrent()).toBeNull();
  expect((await post(actor.userId)).status).toBe(404);
  const suiteFile = new URL("../../../../evals/work-stack/S198/versions/1.0.1/cases.jsonl", import.meta.url);
  const suiteCases = WorkEvalCase.array().parse((await readFile(suiteFile, "utf8")).trim().split("\n").map(line => JSON.parse(line)));
  expect(suiteCases).toHaveLength(3);
  const suiteResults = [];
  for (const testCase of suiteCases) {
    const { source: fixtureSource, syntheticOnly: _syntheticOnly, mode: _mode, ...worksheet } = OkrAlignmentCandidateInput.parse(testCase.input);
    const fixture = await upload(worksheet);
    const testId = await accept(requestFor(ref(fixture)));
    expect(await tick()).toBe(1);
    const persisted = await find(testId);
    const http = await get(testId);
    expect(http.status).toBe(200);
    const httpBody = await http.json();
    expect(persisted?.versionId).toBe(versionId);
    expect(httpBody).toMatchObject({ trialRunId: testId, status: persisted?.status });
    const sample = testCase.expect.outputSample as { ok: boolean; error?: string };
    let output: Record<string, unknown>;
    let artifactSha256: string | null = null;
    if (sample.ok) {
      expect(persisted?.status).toBe("succeeded");
      expect(persisted?.artifacts).toHaveLength(1);
      expect(httpBody).toMatchObject({ trialRun: { versionId, artifacts: persisted?.artifacts }, failure: null });
      const artifact = persisted!.artifacts[0]!;
      expect(artifact.name).toBe(candidate.filename);
      const saved = await objects.get(artifact.objectKey);
      expect(saved).not.toBeNull();
      artifactSha256 = createHash("sha256").update(saved!).digest("hex");
      output = JSON.parse(Buffer.from(saved!).toString("utf8"));
      expect(output.source).toEqual({ artifactId: fixture.artifactId, ...ref(fixture) });
      // Grade the original source coordinate only after verifying the actual upload's independently bound coordinate.
      output = { ...output, source: fixtureSource };
    } else {
      expect(persisted).toMatchObject({ status: "failed", artifacts: [], failureCode: "SCRIPT_FAILED_AFTER_RETRIES" });
      const error = /^S198_METHOD_REFUSAL: (OKR_CYCLE_MISMATCH|OKR_ALIGNS_TO_LOWER_LEVEL)$/.exec(persisted?.failureStderr ?? "")?.[1];
      expect(error).toBe(sample.error);
      expect(httpBody).toMatchObject({ trialRun: null,
        failure: { code: persisted?.failureCode, stderr: persisted?.failureStderr } });
      expect(await objects.get(`skill-trial-runs/${testId}/${candidate.filename}`)).toBeNull();
      output = { ok: false, error };
    }
    const result = grade(testCase.expect.assertions as Parameters<typeof grade>[0], output);
    expect(result, testCase.id).toEqual({ outcome: "pass", reason: null });
    suiteResults.push({ caseId: testCase.id, trialId: testId, status: persisted?.status,
      source: ref(fixture), artifactSha256, failureStderr: persisted?.failureStderr ?? null, ...result });
  }
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 5, modelCalls: 0 });
  const path = process.env[`WORK_STACK_${candidate.id}_HTTP_EVIDENCE`];
  if (path) await writeFile(path, JSON.stringify({ id, staleId, versionId, versionDigest,
    suiteEvidence: { formalGateReport: false, scope: "HTTP/PG replay of versioned case worksheets with authorized runtime source coordinates", results: suiteResults },
    methodDigest: script?.digest, deniedSubmit, source: request, draft,
    persistedSha256: expectedSha256, artifactReadback: "object-store-and-current-source-validation", readbackStatus: response.status,
    deniedReadback: { otherMember: 404, otherOrg: 404, stalePriorSource: "unavailable" },
    staleStatus: stale?.status, staleArtifacts: stale?.artifacts.length, sandboxCalls, modelCalls,
  }, null, 2) + "\n");
}, 60_000);
