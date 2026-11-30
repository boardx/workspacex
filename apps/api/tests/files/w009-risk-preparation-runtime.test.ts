import { W009RiskPreparationOutput } from "@repo/contracts/w009-risk-preparation";
import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { SyntheticDecisionScreenInput } from "@repo/contracts/decision-screen-candidate";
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


const orgId = toOrgId("r93-risk-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, projectId, userId: "member" };
const headers = (user: string) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${orgId}` });
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
let versionId: string;
let budgetVersionId: string;

beforeAll(async () => {
  await ensureDatabase();
  await migrateOnce();
  await seedOrg({ orgId, projectId });
  for (const user of ["member", "other"]) await addOrgMember(orgId, user, "consultant", null);
  await addOrgMember(orgId, "admin", "admin", null);
  await addProjectMember(orgId, projectId, actor.userId, "member", null);
  Object.assign(process.env, {
    KERNEL_ALLOW_TEST_PRINCIPAL: "1", KERNEL_QUIET: "1", KERNEL_AGENT_RUN_AUTOSTART: "0",
    KERNEL_SKILL_TRIALRUN_AUTOSTART: "0", SKILL_STARTER_PACK_ROOT: resolve("../../skills/starter-packs"),
  });
  app = await (await import("../../src/main")).createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  const budget = await importWorkPack(base, `admin:${orgId}`, "work-decision-screen", "0.2.0");
  [budgetVersionId] = budget.versionIds as [string];
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-w009-risk-preparation", "0.1.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});



it("prepares exact survivor risk evidence and keeps risk unknown without S171", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const upload = (input: unknown, title: string, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId, title,
    parts: { original: Buffer.from(JSON.stringify(input)) },
  });
  const budget = await upload(SyntheticDecisionScreenInput.parse({
    syntheticOnly: true, mode: "evidence-backed", baselineOptionId: "baseline",
    budget: { constraintId: "cap", source: "input", currency: "CNY", maxMinorUnits: 200 },
    options: [
      { optionId: "baseline", estimate: { currency: "CNY", minorUnits: 100, claimRef: "row-1" } },
      { optionId: "survivor", estimate: { currency: "CNY", minorUnits: 200, claimRef: "row-2" } },
      { optionId: "excluded", estimate: { currency: "CNY", minorUnits: 201, claimRef: "row-3" } },
    ],
  }), "Synthetic budget");
  const submit = (version: string, input: unknown, user = actor.userId) => fetch(`${base}/skill-versions/${version}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId: version, sampleInput: JSON.stringify(input) }),
  });
  let sandboxCalls = 0;
  let modelCalls = 0;
  const tick = (afterSandbox?: () => Promise<unknown>) => executeQueuedTrialRuns({
    store, objects, runs, projectSources: app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES),
    model: { complete: async () => { modelCalls++; throw new Error("Unexpected model call"); } },
    sandbox: { run: async call => {
      sandboxCalls++;
      const result = await executeScript(call);
      await afterSandbox?.();
      return result;
    } }, modelProvider: "unused", modelId: "", log: () => undefined,
  }, { orgId });
  const queue = async (version: string, input: unknown) => {
    const response = await submit(version, input);
    expect(response.status, await response.clone().text()).toBe(201);
    return (await response.json()).asyncTaskId as string;
  };
  const saved = (id: string) => store.findForActor({ orgId, actorId: actor.userId, id });
  const bytesOf = async (id: string, artifactName: string) => {
    const row = await saved(id);
    expect(row, row?.failureStderr ?? "").toMatchObject({ status: "succeeded", artifacts: [{ name: artifactName }] });
    const bytes = await objects.get(row!.artifacts[0]!.objectKey);
    expect(bytes).not.toBeNull();
    return bytes!;
  };
  const locator = (file: typeof budget) => ({ versionId: file.versionId, sha256: file.contentHash });
  const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const budgetId = await queue(budgetVersionId, {
    compatibility: "S012-project-budget-v1", projectId, source: locator(budget),
  });
  expect(await tick()).toBe(1);
  const budgetReceipt = {
    trialRunId: budgetId, versionId: budgetVersionId,
    expectedSha256: sha(await bytesOf(budgetId, "budget-screen-draft.json")),
  };
  const observation = { optionId: "baseline", observationId: "obs-1", event: "A synthetic supplier missed a milestone." };
  const evidence = { syntheticOnly: true, budgetArtifactSha256: budgetReceipt.expectedSha256, observations: [observation] };
  const risk = await upload(evidence, "Synthetic risk evidence");
  const excluded = await upload({ ...evidence, observations: [{ ...observation, optionId: "excluded" }] }, "Excluded eligibility");
  const wrongBudget = await upload({ ...evidence, budgetArtifactSha256: "0".repeat(64) }, "Wrong budget linkage");
  const request = { compatibility: "W009-risk-evidence-preparation-v1", projectId, budgetReceipt, riskSource: locator(risk) };
  const denied = {
    outsider: (await submit(versionId, request, "other")).status,
    excluded: (await submit(versionId, { ...request, riskSource: locator(excluded) })).status,
    wrongBudget: (await submit(versionId, { ...request, riskSource: locator(wrongBudget) })).status,
    selfDeclaredReview: (await submit(versionId, { ...request, evidenceReviewReport: {} })).status,
  };
  expect(Object.values(denied)).toEqual([404, 404, 404, 404]);

  const trialId = await queue(versionId, request);
  expect(await tick()).toBe(1);
  const bytes = await bytesOf(trialId, "risk-evidence-preparation.json");
  const output = W009RiskPreparationOutput.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
  expect(output).toEqual({
    projectId, budgetReceipt, budgetSource: { ...locator(budget), artifactId: budget.artifactId },
    riskSource: { ...locator(risk), artifactId: risk.artifactId },
    status: "pending-evidence-review", blocker: "s171-reviewed-report-required",
    options: [
      { optionId: "baseline", riskStatus: "unknown", evidenceStatus: "unreviewed", observations: [observation] },
      { optionId: "survivor", riskStatus: "unknown", evidenceStatus: "missing", observations: [] },
    ],
  });
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${trialId}`, { headers: headers(user) });
  const readable = await read(actor.userId);
  expect(readable.status).toBe(200);
  const readback = await readable.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  expect((await read("other")).status).toBe(404);

  const staleId = await queue(versionId, request);
  expect(await tick(() => upload({ ...evidence, observations: [] }, "Revised risk evidence", risk.artifactId))).toBe(1);
  const stale = await saved(staleId);
  expect(stale).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect(await objects.get(`skill-trial-runs/${staleId}/risk-evidence-preparation.json`)).toBeNull();
  expect((await submit(versionId, request)).status).toBe(404);
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 3, modelCalls: 0 });

  if (process.env.WORK_STACK_R93_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R93_EVIDENCE, JSON.stringify({
      versionId, budgetVersionId, trialId, staleId, sha256: sha(bytes), output, denied,
      stale: { status: stale?.status, code: stale?.failureCode, artifacts: stale?.artifacts },
      sandboxCalls, modelCalls,
    }, null, 2) + "\n");
  }
}, 90_000);
