import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { SyntheticDecisionScreenInput, BoundDecisionScreenOutput } from "@repo/contracts/decision-screen-candidate";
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


const orgId = toOrgId("r91-screen-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, projectId, userId: "member" };
const headers = (user: string) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${orgId}` });
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
let versionId: string;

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
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-decision-screen", "0.2.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});


it("screens the authorized budget file and discards the result if the source changes during execution", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const budgetFile = SyntheticDecisionScreenInput.parse({
    syntheticOnly: true, mode: "evidence-backed", baselineOptionId: "baseline",
    budget: { constraintId: "cap", source: "input", currency: "CNY", maxMinorUnits: 200_000_000 },
    options: [
      { optionId: "baseline", estimate: { currency: "CNY", minorUnits: 200_000_000, claimRef: "baseline-row" } },
      { optionId: "over", estimate: { currency: "CNY", minorUnits: 260_000_000, claimRef: "over-row" } },
      { optionId: "missing", estimate: null },
      { optionId: "fx", estimate: { currency: "USD", minorUnits: 1, claimRef: "fx-row" } },
    ],
  });
  const upload = (input: typeof budgetFile, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId,
    title: "Synthetic project budget", parts: { original: Buffer.from(JSON.stringify(input)) },
  });
  const file = await upload(budgetFile);
  const request = {
    compatibility: "S012-project-budget-v1", projectId,
    source: { versionId: file.versionId, sha256: file.contentHash },
  };
  const submit = (user: string, input: unknown = request) => fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(input) }),
  });
  const denied = {
    outsider: (await submit("other")).status,
    digest: (await submit(actor.userId, { ...request, source: { ...request.source, sha256: "0".repeat(64) } })).status,
    callerBudget: (await submit(actor.userId, { ...request, budget: { maxMinorUnits: 1 } })).status,
  };
  expect(denied).toEqual({ outsider: 404, digest: 404, callerBudget: 404 });
  const accepted = await submit(actor.userId);
  expect(accepted.status, await accepted.clone().text()).toBe(201);
  const { asyncTaskId } = await accepted.json();
  const [skill] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(skill?.content).toContain("version: 3.0.0");
  const method = skill?.package?.files.find(item => item.path === "scripts/screen.cjs");
  expect(method).toBeDefined();

  let sandboxCalls = 0;
  let modelCalls = 0;
  const tick = (afterSandbox?: () => Promise<unknown>) => executeQueuedTrialRuns({
    store, objects, runs, projectSources: app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES),
    model: { complete: async () => { modelCalls++; throw new Error("Unexpected model call"); } },
    sandbox: { run: async call => {
      sandboxCalls++;
      expect(call.inputFiles?.find(item => item.name === "scripts/screen.cjs")?.contentBase64).toBe(method!.contentBase64);
      const result = await executeScript(call);
      await afterSandbox?.();
      return result;
    } }, modelProvider: "unused", modelId: "", log: () => undefined,
  }, { orgId });

  expect(await tick()).toBe(1);
  const saved = await store.findForActor({ orgId, actorId: actor.userId, id: asyncTaskId });
  expect(saved).toMatchObject({ status: "succeeded", versionId, artifacts: [{ name: "budget-screen-draft.json" }] });
  const bytes = await objects.get(saved!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  const output = BoundDecisionScreenOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(output).toEqual({
    scope: "budget-screen-only", status: "needs-framing", budget: budgetFile.budget,
    source: { projectId, artifactId: file.artifactId, ...request.source },
    survivors: [
      { optionId: "baseline", constraintSatisfied: true, claimRef: "baseline-row" },
      { optionId: "missing", constraintSatisfied: "unknown", claimRef: null },
      { optionId: "fx", constraintSatisfied: "unknown", claimRef: "fx-row" },
    ],
    screenedOut: [{ optionId: "over", reason: "violates-constraint", constraintId: "cap", claimRef: "over-row", minorUnits: 260_000_000 }],
    openQuestions: ["Provide a CNY cost estimate for missing.", "Provide a CNY cost estimate for fx."],
    riskHandoff: { pending: true },
  });
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${asyncTaskId}`, { headers: headers(user) });
  const firstRead = await read(actor.userId);
  expect(firstRead.status).toBe(200);
  const readback = await firstRead.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  expect((await read("other")).status).toBe(404);

  const pending = await submit(actor.userId);
  expect(pending.status).toBe(201);
  const staleId = (await pending.json()).asyncTaskId;
  let revised: Awaited<ReturnType<typeof upload>> | undefined;
  expect(await tick(async () => { revised = await upload({
    ...budgetFile,
    options: budgetFile.options.slice(0, 3).map(option => option.optionId === "missing"
      ? { ...option, estimate: { currency: "CNY", minorUnits: 100_000_000, claimRef: "new-row" } }
      : option),
  }, file.artifactId); })).toBe(1);
  expect(revised?.versionId).not.toBe(file.versionId);
  const stale = await store.findForActor({ orgId, actorId: actor.userId, id: staleId });
  expect(stale).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect(await objects.get(`skill-trial-runs/${staleId}/budget-screen-draft.json`)).toBeNull();
  expect((await submit(actor.userId)).status).toBe(404);

  const corrected = await submit(actor.userId, {
    ...request, source: { versionId: revised!.versionId, sha256: revised!.contentHash },
  });
  expect(corrected.status).toBe(201);
  const correctedId = (await corrected.json()).asyncTaskId;
  expect(await tick()).toBe(1);
  const correctedRun = await store.findForActor({ orgId, actorId: actor.userId, id: correctedId });
  expect(correctedRun?.status).toBe("succeeded");
  const correctedBytes = await objects.get(correctedRun!.artifacts[0]!.objectKey);
  const correctedOutput = BoundDecisionScreenOutput.parse(JSON.parse(Buffer.from(correctedBytes!).toString("utf8")));
  expect(correctedOutput).toMatchObject({
    status: "provisional-pending-risk", openQuestions: [], riskHandoff: { pending: true },
    source: { versionId: revised!.versionId, sha256: revised!.contentHash },
    survivors: [
      { optionId: "baseline", constraintSatisfied: true },
      { optionId: "missing", constraintSatisfied: true, claimRef: "new-row" },
    ],
  });
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 3, modelCalls: 0 });

  if (process.env.WORK_STACK_R91_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R91_EVIDENCE, JSON.stringify({
      versionId, asyncTaskId, correctedId, staleId, methodDigest: method?.digest, output, correctedOutput, denied,
      sha256: createHash("sha256").update(bytes!).digest("hex"),
      correctedSha256: createHash("sha256").update(correctedBytes!).digest("hex"),
      stale: { status: stale?.status, code: stale?.failureCode, artifacts: stale?.artifacts },
      sandboxCalls, modelCalls,
    }, null, 2) + "\n");
  }
}, 90_000);
