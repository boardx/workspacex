import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { DataValidationRecomputeOutput } from "@repo/contracts/data-validation-recompute";
import { addOrgMember, addProjectMember, asApp, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { addChatThread } from "../support/chat-db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";
import { AGENT_RUN_STORE, type AgentRunStore, type ModelCallPort } from "../../src/application/agent-run/ports";
import { OBJECT_STORE, type ObjectStore } from "../../src/application/artifact/ports";
import { CHAT_REPOSITORY, type ChatRepository } from "../../src/application/chat/ports";
import { CHAT_ATTACHMENT_COMMAND_REPOSITORY, type AttachmentCommandRepository } from "../../src/application/chat/upload-attachment";
import { DECISION_ID_FACTORY, IDENTITY_REPOSITORY, type DecisionIdFactory, type IdentityRepository } from "../../src/application/identity/ports";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import { executeQueuedTrialRuns } from "../../src/application/skill/execute-trial-run";
import { runKpiVerificationCandidate } from "../../src/application/work-content/run-kpi-verification-candidate";
import { prepareKpiRecompute } from "../../src/application/work-content/prepare-kpi-recompute";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const org = "kpi-handoff-" + randomUUID();
const project = "p-" + org;
const thread = "t-" + org;
const orgId = toOrgId(org);
const root = resolve(process.cwd(), "../..");
const member = { orgId, userId: "member", threadId: thread };
const principal = (actor = "member") => ({ "x-kernel-test-principal": `${actor}:${org}` });
const hash = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");

let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
let designVersion: string;
let recomputeVersion: string;
let candidateSkillIds: string[];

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
  const design = await importWorkPack(base, `admin:${org}`, "work-kpi-design", "0.1.0");
  const recompute = await importWorkPack(base, `admin:${org}`, "work-data-validation", "0.2.0");
  designVersion = design.versionIds[0]!;
  recomputeVersion = recompute.versionIds[0]!;
  candidateSkillIds = [design.skillIds[0]!, recompute.skillIds[0]!];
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
  const designInput = {
    syntheticOnly: true, mode: "design-new", objective: "Review weekly count", reviewCadence: "weekly",
    parent: node("total"), children: [node("north"), node("south")], tolerance: 0,
  };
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
    trials: app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE), objects: objectStore,
    designVersionId: designVersion, recomputeVersionId: recomputeVersion,
    executeTrial: async (actor: typeof member, invocation: { versionId: string; input: unknown }) => {
      expect(actor).toEqual(member);
      if (invocation.versionId === designVersion) return runSkill(designVersion, "design", "kpi-design.json", invocation.input);
      expect(invocation.versionId).toBe(recomputeVersion);
      return runSkill(recomputeVersion, "recompute", "recompute.json", invocation.input);
    },
  };
  const designed = await runKpiVerificationCandidate(deps, member, [designVersion, recomputeVersion], {
    intent: "design-and-verify", designInput, definition, observations, claimedValue: 18,
  });
  expect(designed.plan.steps.map(step => step.skill)).toEqual(["S162", "S158"]);
  const request = {
    designRunId: designed.sources.designRunId, designSha256: designed.sources.designSha256, checkId: designed.checkId,
    definition, observations, claimedValue: 18,
  };
  await expect(prepareKpiRecompute(deps, member, { ...request, threadId: thread }))
    .rejects.toThrow("KPI_INPUT_UNAVAILABLE");
  const otherThread = `other-${thread}`;
  await addChatThread({ orgId: org, id: otherThread, projectId: project, visibilityScope: "plenary", createdBy: "member" });
  await expect(prepareKpiRecompute(deps, { ...member, threadId: otherThread }, request))
    .rejects.toThrow("KPI_INPUT_UNAVAILABLE");
  const designTrial = await deps.trials.findForActor({ orgId, actorId: member.userId, id: request.designRunId });
  const designBytes = await objectStore.get(designTrial!.artifacts[0]!.objectKey);
  const designAttachment = await upload("same-chat-design.txt", JSON.parse(Buffer.from(designBytes!).toString("utf8")));
  expect(designAttachment.sha256).toBe(request.designSha256);
  const verified = await runKpiVerificationCandidate(deps, member, [recomputeVersion], {
    ...request, designAttachment, intent: "verify-existing", claimedValue: 19,
  });
  expect(verified.plan.steps.map(step => step.skill)).toEqual(["S158"]);
  expect(verified.sources.designAttachment).toEqual(designAttachment);
  const results = [designed, verified];
  for (const [index, result] of results.entries()) {
    expect(result.sources.threadId).toBe(thread);
    expect(DataValidationRecomputeOutput.parse(result.output)).toMatchObject({
      status: index === 0 ? "match" : "mismatch", recomputedValue: 18, difference: index,
    });
  }
  const denied = await fetch(`${base}/chat/threads/${thread}/attachments/${observations.attachmentId}/content`, { headers: principal("other") });
  expect(denied.status).toBe(404);
  await expect(prepareKpiRecompute(deps, { ...member, userId: "other" }, request)).rejects.toThrow("KPI_INPUT_UNAVAILABLE");
  await expect(prepareKpiRecompute(deps, member, { ...request, observations: { ...observations, sha256: "0".repeat(64) } }))
    .rejects.toThrow("KPI_INPUT_UNAVAILABLE");
  await expect(prepareKpiRecompute({ ...deps, designVersionId: recomputeVersion }, member, request))
    .rejects.toThrow("KPI_INPUT_UNAVAILABLE");
  const evidence = process.env.WORK_STACK_R60_EVIDENCE;
  if (evidence) {
    mkdirSync(evidence, { recursive: true });
    writeFileSync(resolve(evidence, "handoff.json"), JSON.stringify({ design: designed.sources, results, otherMemberAttachmentStatus: denied.status }, null, 2) + "\n");
  }
}, 60_000);


it("refuses promotion of both exact KPI candidates without their G5 records", async () => {
  const receipts = [];
  for (const [index, skillId] of candidateSkillIds.entries()) {
    const versionId = [designVersion, recomputeVersion][index]!;
    const response = await fetch(`${base}/admin/skills/catalog/${skillId}`, {
      method: "PATCH",
      headers: { ...principal("admin"), "content-type": "application/json" },
      body: JSON.stringify({ channel: "verified", expectedChannel: "candidate", idempotencyKey: randomUUID() }),
    });
    const body = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(409);
    expect(body.code).toBe("WORK_EVAL_G5_NOT_PASSED");
    const persisted = await asApp(org, async client => (await client.query(
      "SELECT e.channel, v.id AS version_id FROM skill_catalog_entries e JOIN skill_versions v ON v.org_id=e.org_id AND v.skill_id=e.skill_id WHERE e.org_id=$1 AND e.skill_id=$2 AND v.id=$3",
      [org, skillId, versionId],
    )).rows[0]);
    expect(persisted).toEqual({ channel: "candidate", version_id: versionId });
    receipts.push({ skillId, versionId, status: response.status, code: body.code, channel: persisted.channel });
  }
  const evidence = process.env.WORK_STACK_R61_EVIDENCE;
  if (evidence) {
    mkdirSync(evidence, { recursive: true });
    writeFileSync(resolve(evidence, "qualification-denials.json"), JSON.stringify(receipts, null, 2) + "\n");
  }
});
