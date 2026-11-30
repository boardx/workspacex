import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Global, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { WorkItemDeadlineCandidateOutput } from "@repo/contracts/work-item-proposals-candidate";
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


const orgId = toOrgId("s142-deadline-" + randomUUID());
const otherOrgId = toOrgId("s142-other-" + randomUUID());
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
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-item-proposals", "0.2.0");
  const installed = await app.get<AgentRunStore>(AGENT_RUN_STORE).readPinnedSkills(orgId, imported.versionIds);
  const pinned = installed.filter(skill => skill.stableName === "work-item-management");
  expect(pinned).toHaveLength(1);
  versionId = pinned[0]!.versionId;
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId, otherOrgId);
});


it("persists exact authorized deadline proposals without applying a task, and denies stale and foreign readback", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const sources = app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const input = {
    syntheticOnly: true, projectId, reviewContextId: "deadline-fixture", locale: "zh-CN",
    timeZone: "Asia/Shanghai", anchorAt: "2026-09-25T12:30:00Z", declaredMemberIds: [actor.userId],
    candidates: [{ candidateId: "A", title: "核对合成测试报告", ownerHint: { principalId: actor.userId, side: "us" },
      sourceRefs: [{ kind: "s141-request", id: "fixture-proposal" }], dueAsStated: "1个工作日内" }],
    existingItems: [],
  };
  const calendar = { ref: "synthetic-calendar-v1", entries: [{ date: "2026-09-26", working: true }] };
  const upload = (data: unknown, artifactId?: string, organization = orgId, project = projectId) =>
    materializeArtifact(files, { orgId: organization, projectId: project, actorId: actor.userId, source: "upload", artifactId,
      title: "Synthetic deadline input", parts: { original: Buffer.from(JSON.stringify(data)) } });
  const proposalFile = await upload(input);
  const calendarFile = await upload(calendar);
  const outside = await upload(calendar, undefined, otherOrgId, otherProjectId);
  const locator = (file: typeof proposalFile) => ({ versionId: file.versionId, sha256: file.contentHash });
  const request = { compatibility: "S142-project-deadlines-v1",
    proposalFixture: locator(proposalFile), calendarFixture: locator(calendarFile) };
  const post = (user: string, sample: unknown = request) => fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(sample) }),
  });
  const get = (id: string, user = actor.userId, org = orgId) =>
    fetch(`${base}/skill-trial-runs/${id}`, { headers: headers(user, org) });
  const deniedSubmit = {
    memberWithoutProject: (await post("other")).status,
    outsideCalendar: (await post(actor.userId, { ...request, calendarFixture: locator(outside) })).status,
    wrongDigest: (await post(actor.userId, { ...request, calendarFixture: { ...request.calendarFixture, sha256: "0".repeat(64) } })).status,
    selfReported: (await post(actor.userId, { ...request, input })).status,
  };
  expect(deniedSubmit).toEqual({ memberWithoutProject: 404, outsideCalendar: 404, wrongDigest: 404, selfReported: 404 });

  const [skill] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(skill?.content).toContain("version: 1.1.0");
  const script = skill?.package?.files.find(file => file.path === "scripts/propose.cjs");
  expect(script).toBeDefined();
  let sandboxCalls = 0;
  let modelCalls = 0;
  const tick = (afterSandbox?: () => Promise<unknown>) => executeQueuedTrialRuns({
    store, objects, runs, projectSources: sources, syntheticTrialProject: policy,
    model: { complete: async () => { modelCalls++; throw Error("Unexpected model"); } },
    sandbox: { run: async call => {
      expect(call.inputFiles?.find(file => file.name === script!.path)?.contentBase64).toBe(script!.contentBase64);
      sandboxCalls++;
      const result = await executeScript(call);
      await afterSandbox?.();
      return result;
    } }, modelProvider: "none", modelId: "", log: () => undefined,
  }, { orgId });
  const taskCount = () => asApp(orgId, async db => (await db.query<{ count: string }>(
    "SELECT count(*) FROM tasks WHERE org_id = $1 AND project_id = $2", [orgId, projectId],
  )).rows[0]?.count);
  const initialTasks = await taskCount();
  const accept = async () => {
    const response = await post(actor.userId);
    expect(response.status, await response.clone().text()).toBe(201);
    return (await response.json()).asyncTaskId as string;
  };
  const find = (id: string) => store.findForActor({ orgId, actorId: actor.userId, id });
  const id = await accept();
  expect(await tick()).toBe(1);
  const row = await find(id);
  expect(row?.status, row?.failureStderr ?? "").toBe("succeeded");
  expect(row?.artifacts).toHaveLength(1);
  const bytes = await objects.get(row!.artifacts[0]!.objectKey);
  expect(bytes).not.toBeNull();
  const output = JSON.parse(Buffer.from(bytes!).toString("utf8"));
  expect(output).toMatchObject({ scope: "synthetic-deadline-review-only",
    sources: { proposal: { versionId: proposalFile.versionId }, calendar: { versionId: calendarFile.versionId } },
  });
  const draft = WorkItemDeadlineCandidateOutput.parse(output.draft);
  expect(draft).toMatchObject({ effectState: "proposed-not-applied", humanReviewRequired: true,
    proposals: [{ kind: "draft-create", dueAt: "2026-09-26T23:59:59+08:00",
      dueDerivation: { calendar: "synthetic-calendar-v1", stated: "1个工作日内" } }],
  });
  const response = await get(id);
  expect(response.status).toBe(200);
  const readback = await response.json();
  expect(readback).toMatchObject({ status: "succeeded", trialRun: { versionId, artifacts: row?.artifacts } });
  expect(JSON.parse(readback.trialRun.output)).toEqual(output);
  expect((await get(id, "other")).status).toBe(404);
  expect((await get(id, actor.userId, otherOrgId)).status).toBe(404);

  const staleId = await accept();
  expect(await tick(() => upload({ ...calendar, entries: [{ date: "2026-09-26", working: false }] }, calendarFile.artifactId))).toBe(1);
  const stale = await find(staleId);
  expect(stale).toMatchObject({ status: "failed", artifacts: [], failureCode: "DEPENDENCY_UNAVAILABLE" });
  expect(await objects.get(`skill-trial-runs/${staleId}/work-item-deadline-draft.json`)).toBeNull();
  expect((await get(id)).status).toBe(404);
  expect((await post(actor.userId)).status).toBe(404);
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 2, modelCalls: 0 });
  const finalTasks = await taskCount();
  expect(finalTasks).toBe(initialTasks);
  const path = process.env.WORK_STACK_S142_HTTP_EVIDENCE;
  if (path) await writeFile(path, JSON.stringify({ id, staleId, versionId, deniedSubmit, draft,
    persistedSha256: createHash("sha256").update(bytes!).digest("hex"), readbackStatus: response.status,
    deniedReadback: { otherMember: 404, otherOrg: 404, stalePriorRun: 404 },
    staleStatus: stale?.status, staleArtifacts: stale?.artifacts.length,
    tasksBefore: initialTasks, tasksAfter: finalTasks, sandboxCalls, modelCalls,
  }, null, 2) + "\n");
}, 60_000);
