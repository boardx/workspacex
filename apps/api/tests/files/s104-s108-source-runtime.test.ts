import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Global, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { prepareNdaReviewTrial } from "../../src/application/skill/prepare-nda-review-trial";
import { prepareRegulatoryMonitoringTrial } from "../../src/application/skill/prepare-regulatory-monitoring-trial";
import { SYNTHETIC_TRIAL_PROJECT } from "../../src/application/skill/synthetic-trial-project";
import { traceMiddleware } from "../../src/interface/middleware/trace";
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


const orgId = toOrgId("s104-s108-" + randomUUID());
const otherOrgId = toOrgId("s104-other-" + randomUUID());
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
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId, otherOrgId);
});


type Source = { artifactId: string; versionId: string; sha256: string };
const notice = { noticeId: "report", topic: "reports", phase: "draft", statedEffectiveDate: null,
  textSha256: "a".repeat(64), anchor: "row" };
const snapshot = { syntheticOnly: true, kind: "regulatory-notice-snapshot", jurisdiction: "US",
  coveredTopics: ["reports"], collectionComplete: true };
const cases = [
  { id: "S104", pack: "work-nda-review", stableName: "nda-review", version: "0.1.0",
    method: "scripts/triage.cjs", filename: "nda-review-draft.json", prepare: prepareNdaReviewTrial,
    input: { syntheticOnly: true, kind: "nda", jurisdiction: "US", partyIds: ["alpha", "beta"],
      obligations: [{ receivingPartyId: "alpha", term: { kind: "fixed-days", days: 365 }, anchor: { blockId: "L4", quote: "Alpha: 365 days." } }] },
    auxiliary: { syntheticOnly: true, kind: "checklist", jurisdiction: "US", requireBothDirections: true, maxFixedDays: 365 },
    buildRequest: (nda: Source, checklist: Source) => ({ syntheticOnly: true, intent: "triage-nda-obligations",
      compatibility: "S104-project-nda-review-v1", scope: { projectId, jurisdiction: "US" }, nda, checklist }),
    expected: { obligationMatrix: [{ status: "within-limit" }, { status: "missing" }],
      validation: { requiredDirectionsEvidenced: false }, humanDecisionRequired: true },
    changes: { obligations: [] },
  },
  { id: "S108", pack: "work-regulatory-monitoring", stableName: "regulatory-monitoring", version: "0.1.0",
    method: "scripts/compare.cjs", filename: "regulatory-snapshot-diff.json", prepare: prepareRegulatoryMonitoringTrial,
    input: { ...snapshot, observedOn: "2026-11-30", collectionComplete: false, notices: [] },
    auxiliary: { ...snapshot, observedOn: "2026-11-01", notices: [notice] },
    buildRequest: (current: Source, baseline: Source) => ({ syntheticOnly: true, intent: "compare-regulatory-notice-snapshots",
      compatibility: "S108-project-notice-snapshots-v1", scope: { projectId, jurisdiction: "US", topics: ["reports"] }, baseline, current }),
    expected: { changes: [{ noticeId: "report", status: "presence-unknown" }],
      validation: { completeCollections: false }, humanDecisionRequired: true },
    changes: { collectionComplete: true },
  },
];
it.each(cases)("executes, saves and reads the exact isolated $id draft", async candidate => {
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
  const auxiliary = await upload(candidate.auxiliary);
  const ref = (file: typeof sourceFile): Source => ({ artifactId: file.artifactId, versionId: file.versionId, sha256: file.contentHash });
  const requestFor = (source: Source) => candidate.buildRequest(source, ref(auxiliary));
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
  const accept = async () => {
    const response = await post(actor.userId);
    expect(response.status, await response.clone().text()).toBe(201);
    return (await response.json()).asyncTaskId as string;
  };
  const [skill] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(skill?.content).toContain(`version: ${candidate.version}`);
  expect(skill?.stableName).toBe(candidate.stableName);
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
  expect(draft).toMatchObject(candidate.expected);
  const expectedSha256 = createHash("sha256").update(bytes!).digest("hex");
  const readCurrent = (principal = actor) => candidate.prepare(policy, sources, principal, JSON.stringify(request));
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
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 2, modelCalls: 0 });
  const path = process.env[`WORK_STACK_${candidate.id}_HTTP_EVIDENCE`];
  if (path) await writeFile(path, JSON.stringify({ id, staleId, versionId, methodDigest: script?.digest, deniedSubmit, source: request, draft,
    persistedSha256: expectedSha256, artifactReadback: "object-store-and-current-source-validation", readbackStatus: response.status,
    deniedReadback: { otherMember: 404, otherOrg: 404, stalePriorSource: "unavailable" },
    staleStatus: stale?.status, staleArtifacts: stale?.artifacts.length, sandboxCalls, modelCalls,
  }, null, 2) + "\n");
}, 60_000);
