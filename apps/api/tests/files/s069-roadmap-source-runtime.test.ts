import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Global, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { readW032RoadmapDependenciesDraft } from "../../src/application/work-content/read-w032-roadmap-dependencies-draft";
import { SYNTHETIC_TRIAL_PROJECT } from "../../src/application/skill/synthetic-trial-project";
import { traceMiddleware } from "../../src/interface/middleware/trace";
import { addOrgMember, addProjectMember, asApp, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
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


const orgId = toOrgId("s069-roadmap-" + randomUUID());
const otherOrgId = toOrgId("s069-other-" + randomUUID());
const projectId = randomUUID();
const otherProjectId = randomUUID();
const actor = { orgId, projectId, userId: "member" };
const headers = (user: string, org = orgId) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${org}` });
const policy = {
  resolveProject: async (principal: { orgId: string; userId: string }) =>
    principal.orgId === orgId && ["member", "other"].includes(principal.userId) ? projectId : null,
};
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
let versionId: string;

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
  @Module({
    providers: [{ provide: SYNTHETIC_TRIAL_PROJECT, useValue: policy }],
    exports: [SYNTHETIC_TRIAL_PROJECT],
  })
  class ScopedTestPolicyModule {}
  @Module({ imports: [ScopedTestPolicyModule, KernelModule] })
  class IsolatedTrialModule {}
  app = await NestFactory.create(IsolatedTrialModule, { logger: false, abortOnError: false });
  app.use(traceMiddleware);
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-roadmap-dependencies", "0.1.0");
  const installed = await app.get<AgentRunStore>(AGENT_RUN_STORE).readPinnedSkills(orgId, imported.versionIds);
  const pinned = installed.filter(skill => skill.stableName === "roadmap-planning");
  expect(pinned).toHaveLength(1);
  versionId = pinned[0]!.versionId;
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId, otherOrgId);
});


it("persists the current authorized 1.0.1 roadmap and denies stale, cross-member and cross-org readback", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const sources = app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const input = { syntheticOnly: true, outcomeIds: ["reduces-rework"], items: [
    { itemId: "feature", requestedHorizon: "now", outcomeId: "reduces-rework",
      dependencies: [{ itemId: "data", type: "technical", acknowledged: false }] },
    { itemId: "data", requestedHorizon: "next", outcomeId: "reduces-rework", dependencies: [] },
  ] };
  const upload = (data: unknown, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId,
    title: "Synthetic roadmap snapshot", parts: { original: Buffer.from(JSON.stringify(data)) },
  });
  const sourceFile = await upload(input);
  const outside = await materializeArtifact(files, {
    orgId: otherOrgId, projectId: otherProjectId, actorId: actor.userId, source: "upload",
    title: "Other organization's roadmap snapshot", parts: { original: Buffer.from(JSON.stringify(input)) },
  });
  const request = {
    compatibility: "S069-project-roadmap-dependencies-v1",
    source: { artifactId: sourceFile.artifactId, versionId: sourceFile.versionId, sha256: sourceFile.contentHash },
  };
  const post = (user: string, sample: unknown = request) => fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(sample) }),
  });
  const get = (id: string, user = actor.userId, org = orgId) => fetch(`${base}/skill-trial-runs/${id}`, { headers: headers(user, org) });
  const deniedSubmit = {
    memberWithoutProject: (await post("other")).status,
    wrongProject: (await post(actor.userId, { ...request, source: { artifactId: outside.artifactId, versionId: outside.versionId, sha256: outside.contentHash } })).status,
    wrongDigest: (await post(actor.userId, { ...request, source: { ...request.source, sha256: "0".repeat(64) } })).status,
    selfReported: (await post(actor.userId, { ...request, input })).status,
  };
  expect(deniedSubmit).toEqual({ memberWithoutProject: 404, wrongProject: 404, wrongDigest: 404, selfReported: 404 });
  const accept = async () => {
    const response = await post(actor.userId);
    expect(response.status, await response.clone().text()).toBe(201);
    return (await response.json()).asyncTaskId as string;
  };
  const [skill] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(skill?.content).toContain("version: 1.0.1");
  const script = skill?.package?.files.find(file => file.path === "scripts/preflight.cjs");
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
  expect(draft).toMatchObject({
    mode: "synthetic-roadmap-dependency-preflight", planStatus: "not-committed",
    placements: [{ itemId: "feature", effectiveHorizon: "next" }, { itemId: "data", effectiveHorizon: "next" }],
    adjustments: [{ itemId: "feature", reason: "dependency-later", dependencyIds: ["data"] }],
  });
  const expectedSha256 = createHash("sha256").update(bytes!).digest("hex");
  const locator = { trialRunId: id, versionId, expectedSha256 };
  const readCurrent = (principal = actor, ref = locator) => readW032RoadmapDependenciesDraft({
    policy, trials: store, runs, objects, sources,
  }, principal, ref);
  expect(await readCurrent()).toMatchObject({ basis: "SYNTHETIC_ROADMAP_PREFLIGHT_ONLY", draft });
  expect(await readCurrent({ ...actor, userId: "other" })).toBeNull();
  expect(await readCurrent(actor, { ...locator, expectedSha256: "0".repeat(64) })).toBeNull();
  const response = await get(id);
  expect(response.status).toBe(200);
  const readback = await response.json();
  expect(readback).toMatchObject({ status: "succeeded", trialRun: { versionId, artifacts: row?.artifacts } });
  expect(JSON.parse(readback.trialRun.output)).toMatchObject({
    basis: "W032_SYNTHETIC_DEPENDENCY_REVIEW_ONLY",
    receipt: { trialRunId: id, versionId, sha256: expectedSha256 },
    dependencyMoves: [{ itemId: "feature", reason: "dependency-later", dependencyIds: ["data"] }],
    planStatus: "not-committed",
  });
  await asApp(orgId, db => db.query("DELETE FROM project_memberships WHERE org_id=$1 AND project_id=$2 AND user_id=$3",
    [orgId, projectId, actor.userId]));
  expect((await get(id)).status).toBe(404);
  await addProjectMember(orgId, projectId, actor.userId, "member", null);
  expect(await (await get(id)).json()).toEqual(readback);
  expect((await get(id, "other")).status).toBe(404);
  expect((await get(id, actor.userId, otherOrgId)).status).toBe(404);

  const staleId = await accept();
  expect(await tick(() => upload({ ...input, items: [input.items[0], { ...input.items[1], requestedHorizon: "later" }] }, sourceFile.artifactId))).toBe(1);
  const stale = await find(staleId);
  expect(stale).toMatchObject({ status: "failed", artifacts: [], failureCode: "DEPENDENCY_UNAVAILABLE" });
  expect(await objects.get(`skill-trial-runs/${staleId}/roadmap-dependencies-source-draft.json`)).toBeNull();
  expect(await readCurrent()).toBeNull();
  expect((await get(id)).status).toBe(404);
  expect((await post(actor.userId)).status).toBe(404);
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 2, modelCalls: 0 });
  const path = process.env.WORK_STACK_S069_HTTP_EVIDENCE;
  if (path) await writeFile(path, JSON.stringify({ id, staleId, versionId, methodDigest: script?.digest, deniedSubmit, source: request.source, draft,
    persistedSha256: expectedSha256, artifactReadback: "authorized-w032-domain-reader-and-http-projection", readbackStatus: response.status,
    deniedReadback: { otherMember: 404, otherOrg: 404, stalePriorSource: "unavailable", revokedHttpGet: 404, staleHttpGet: 404 },
    staleStatus: stale?.status, staleArtifacts: stale?.artifacts.length, sandboxCalls, modelCalls,
  }, null, 2) + "\n");
}, 60_000);
