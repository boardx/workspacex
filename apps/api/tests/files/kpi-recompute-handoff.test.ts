import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { DataValidationRecomputeOutput } from "@repo/contracts/data-validation-recompute";
import { KpiDesignCandidateOutput } from "@repo/contracts/kpi-design-candidate";
import { addOrgMember, addProjectMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { addChatThread } from "../support/chat-db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";
import { AGENT_RUN_STORE, type AgentRunStore, type ModelCallPort } from "../../src/application/agent-run/ports";
import { OBJECT_STORE, type ObjectStore } from "../../src/application/artifact/ports";
import { CHAT_REPOSITORY, type ChatRepository } from "../../src/application/chat/ports";
import { CHAT_ATTACHMENT_COMMAND_REPOSITORY, type AttachmentCommandRepository } from "../../src/application/chat/upload-attachment";
import { DECISION_ID_FACTORY, IDENTITY_REPOSITORY, type DecisionIdFactory, type IdentityRepository } from "../../src/application/identity/ports";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import { executeQueuedTrialRuns } from "../../src/application/skill/execute-trial-run";
import { planKpiVerification } from "../../src/application/work-content/plan-kpi-verification";
import { prepareKpiRecompute } from "../../src/application/work-content/prepare-kpi-recompute";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const org = "kpi-handoff-" + randomUUID();
const project = "p-" + org;
const thread = "t-" + org;
const orgId = toOrgId(org);
const root = resolve(process.cwd(), "../..");
const member = { orgId, userId: "member" };
const principal = (actor = "member") => ({ "x-kernel-test-principal": `${actor}:${org}` });
const hash = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");

let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
let designVersion: string;
let recomputeVersion: string;

beforeAll(async () => {
  await ensureDatabase();
  await migrateOnce();
  await seedOrg({ orgId: org, projectId: project });
  await addOrgMember(org, "member", "consultant", null);
  await addOrgMember(org, "other", "consultant", null);
  await addOrgMember(org, "admin", "admin", null);
  await addProjectMember(org, project, "member", "facilitator", null);
  await addChatThread({ orgId: org, id: thread, projectId: project, visibilityScope: "plenary", createdBy: "member" });
  Object.assign(process.env, {
    KERNEL_ALLOW_TEST_PRINCIPAL: "1", KERNEL_QUIET: "1", KERNEL_AGENT_RUN_AUTOSTART: "0",
    KERNEL_SKILL_TRIALRUN_AUTOSTART: "0", SKILL_STARTER_PACK_ROOT: resolve(root, "skills/starter-packs"),
  });
  app = await (await import("../../src/main")).createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  designVersion = (await importWorkPack(base, `admin:${org}`, "work-kpi-design", "0.1.0")).versionIds[0]!;
  recomputeVersion = (await importWorkPack(base, `admin:${org}`, "work-data-validation", "0.2.0")).versionIds[0]!;
}, 180_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(org);
});

async function upload(name: string, object: unknown) {
  const bytes = JSON.stringify(object);
  const body = new FormData();
  body.set("file", new Blob([bytes], { type: "text/plain" }), name);
  const response = await fetch(`${base}/chat/threads/${thread}/attachments`, {
    method: "POST", headers: principal(), body,
  });
  expect(response.status, await response.clone().text()).toBe(201);
  return { attachmentId: (await response.json()).id as string, sha256: hash(bytes) };
}

async function runSkill(versionId: string, method: "design" | "recompute", name: string, input: unknown) {
  const response = await fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: { ...principal(), "content-type": "application/json" },
    body: JSON.stringify({ versionId, sampleInput: JSON.stringify(input) }),
  });
  expect(response.status, await response.clone().text()).toBe(201);
  const { asyncTaskId } = await response.json();
  const script = [
    "const fs = require('node:fs'), path = require('node:path');",
    `const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/${method}.cjs'));`,
    `const result = method.${method}(${JSON.stringify(input)});`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, ${JSON.stringify(name)}), JSON.stringify(result));`,
  ].join("\n");
  const model = { complete: async () => ({ text: "```run_script\n" + script + "\n```", tokens: 0 }) } as ModelCallPort;
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  await executeQueuedTrialRuns({
    store, objects, runs: app.get<AgentRunStore>(AGENT_RUN_STORE), model,
    sandbox: { run: executeScript }, modelProvider: "controlled-test-generator", modelId: "synthetic-no-charge",
    log: () => undefined,
  }, { orgId });
  const row = await store.findForActor({ orgId, actorId: "member", id: asyncTaskId });
  expect(row?.status, row?.failureStderr ?? "").toBe("succeeded");
  expect(row?.versionId).toBe(versionId);
  expect(row?.artifacts).toHaveLength(1);
  const bytes = await objects.get(row!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  return { runId: row!.id, versionId, sha256: hash(bytes!), output: JSON.parse(Buffer.from(bytes!).toString()) };
}

it("recomputes 18 and rejects a claim of 19 using persisted S162 and ACL-checked frozen inputs", async () => {
  const node = (kpiId: string) => ({ kpiId, name: kpiId, unit: "items", grain: "week", intent: "Count accepted items" });
  const context = {
    authorizedVersionIds: [designVersion, recomputeVersion],
    designVersionId: designVersion,
    recomputeVersionId: recomputeVersion,
  };
  const newDesignPlan = planKpiVerification(context, "design-and-verify");
  expect(newDesignPlan.steps.map(step => step.skill)).toEqual(["S162", "S158"]);
  const design = await runSkill(newDesignPlan.steps[0]!.versionId, "design", "kpi-design.json", {
    syntheticOnly: true, mode: "design-new", objective: "Review weekly count", reviewCadence: "weekly",
    parent: node("total"), children: [node("north"), node("south")], tolerance: 0,
  });
  const output = KpiDesignCandidateOutput.parse(design.output);
  const window = ["2026-01-01T00:00:00Z", "2026-01-08T00:00:00Z"];
  const definition = await upload("definition.txt", {
    kind: "synthetic-kpi-definition", ref: "fixture-definition@1", metricId: "total", groups: ["north", "south"], unit: "items", window,
  });
  const observations = await upload("observations.txt", {
    kind: "synthetic-kpi-observations", ref: "fixture-observations@1", definitionRef: "fixture-definition@1",
    unit: "items", window, rows: [["north", 7], ["south", 11]],
  });
  const objectStore = app.get<ObjectStore>(OBJECT_STORE);
  const deps = {
    attachments: {
      chat: app.get<ChatRepository>(CHAT_REPOSITORY), repo: app.get<IdentityRepository>(IDENTITY_REPOSITORY),
      ids: app.get<DecisionIdFactory>(DECISION_ID_FACTORY), store: objectStore,
      attachments: app.get<AttachmentCommandRepository>(CHAT_ATTACHMENT_COMMAND_REPOSITORY),
    },
    trials: app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE), objects: objectStore, designVersionId: designVersion,
  };
  const request = {
    designRunId: design.runId, designSha256: design.sha256, checkId: output.decompositionChecks[0]!.checkId,
    threadId: thread, definition, observations, claimedValue: 18,
  };
  const results = [];
  for (const claimedValue of [18, 19]) {
    const prepared = await prepareKpiRecompute(deps, member, { ...request, claimedValue });
    const plan = claimedValue === 18 ? newDesignPlan : planKpiVerification(
      { ...context, authorizedVersionIds: [recomputeVersion] }, "verify-existing",
    );
    if (claimedValue === 19) expect(plan.steps.map(step => step.skill)).toEqual(["S158"]);
    const recomputed = await runSkill(plan.steps.at(-1)!.versionId, "recompute", "recompute.json", prepared.input);
    expect(DataValidationRecomputeOutput.parse(recomputed.output)).toMatchObject({
      status: claimedValue === 18 ? "match" : "mismatch", recomputedValue: 18, difference: claimedValue - 18,
    });
    results.push({ plan, sources: prepared.sources, checkId: prepared.checkId, recomputed });
  }
  const denied = await fetch(`${base}/chat/threads/${thread}/attachments/${observations.attachmentId}/content`, { headers: principal("other") });
  expect(denied.status).toBe(404);
  await expect(prepareKpiRecompute(deps, { orgId, userId: "other" }, request)).rejects.toThrow("KPI_INPUT_UNAVAILABLE");
  await expect(prepareKpiRecompute(deps, member, { ...request, observations: { ...observations, sha256: "0".repeat(64) } }))
    .rejects.toThrow("KPI_INPUT_UNAVAILABLE");
  await expect(prepareKpiRecompute({ ...deps, designVersionId: recomputeVersion }, member, request))
    .rejects.toThrow("KPI_INPUT_UNAVAILABLE");
  const evidence = process.env.WORK_STACK_R60_EVIDENCE;
  if (evidence) {
    mkdirSync(evidence, { recursive: true });
    writeFileSync(resolve(evidence, "handoff.json"), JSON.stringify({ design, results, otherMemberAttachmentStatus: denied.status }, null, 2) + "\n");
  }
}, 60_000);
