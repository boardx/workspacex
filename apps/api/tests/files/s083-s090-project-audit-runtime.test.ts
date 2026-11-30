import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { BoundReconciliationOutput, BoundModelAuditOutput } from "@repo/contracts/audit-checks-candidate";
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


const orgId = toOrgId("r102-audit-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, projectId, userId: "member" };
const headers = (user: string) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${orgId}` });
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
const versions = new Map<string, string>();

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
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-audit-checks", "0.2.0");
  expect(imported.versionIds).toHaveLength(2);
  for (const skill of await app.get<AgentRunStore>(AGENT_RUN_STORE).readPinnedSkills(orgId, imported.versionIds)) {
    versions.set(skill.stableName, skill.versionId);
  }
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});



it.each(["reconciliation", "model-audit"])("executes %s from authorized exact sources", async name => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const upload = (data: unknown, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId, title: "Synthetic financial check",
    parts: { original: Buffer.from(JSON.stringify(data)) },
  });
  const locator = (file: Awaited<ReturnType<typeof upload>>) => ({ versionId: file.versionId, sha256: file.contentHash });
  const model = { syntheticOnly: true, inputs: [{ cellId: "x", value: 8, evidenceRef: "sheet-x" }],
    checks: [{ cellId: "y", terms: ["x"], reported: 10, evidenceRef: "sheet-y" }] };
  const ledger = { syntheticOnly: true, currency: "USD", rows: [{ key: "a", minorUnits: 12, evidenceRef: "ledger-a" }] };
  const statement = { syntheticOnly: true, currency: "USD", rows: [{ key: "a", minorUnits: 10, evidenceRef: "statement-a" }] };
  const reconciliation = name === "reconciliation";
  const main = await upload(reconciliation ? ledger : model);
  const counterpart = reconciliation ? await upload(statement) : null;
  const sourceKey = reconciliation ? "ledger" : "model";
  const request = {
    compatibility: reconciliation ? "S083-project-reconciliation-v1" : "S090-project-model-audit-v1",
    projectId, [sourceKey]: locator(main), ...(counterpart ? { statement: locator(counterpart) } : {}),
  };
  const versionId = versions.get(name)!;
  const submit = (input: unknown, user = actor.userId) => fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(input) }),
  });
  const denied = {
    outsider: (await submit(request, "other")).status,
    project: (await submit({ ...request, projectId: "different-project" })).status,
    digest: (await submit({ ...request, [sourceKey]: { ...locator(main), sha256: "0".repeat(64) } })).status,
  };
  expect(Object.values(denied)).toEqual([404, 404, 404]);
  const queue = async () => {
    const response = await submit(request);
    expect(response.status, await response.clone().text()).toBe(201);
    return (await response.json()).asyncTaskId as string;
  };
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
  const trialId = await queue();
  expect(await tick()).toBe(1);
  const saved = (id: string) => store.findForActor({ orgId, actorId: actor.userId, id });
  const row = await saved(trialId);
  const filename = `${name}-draft.json`;
  expect(row, row?.failureStderr ?? "").toMatchObject({ status: "succeeded", artifacts: [{ name: filename }] });
  const bytes = await objects.get(row!.artifacts[0]!.objectKey);
  expect(bytes).not.toBeNull();
  const raw = JSON.parse(Buffer.from(bytes!).toString("utf8"));
  const output = reconciliation ? BoundReconciliationOutput.parse(raw) : BoundModelAuditOutput.parse(raw);
  expect(output.sources).toMatchObject({ projectId, [sourceKey]: { ...locator(main), artifactId: main.artifactId } });
  if (output.scope === "exact-key-reconciliation") {
    expect(output.sources.statement).toEqual({ ...locator(counterpart!), artifactId: counterpart!.artifactId });
    expect(output.rows).toEqual([{ key: "a", status: "mismatch", deltaMinorUnits: 2, ledgerEvidence: "ledger-a", statementEvidence: "statement-a" }]);
  } else {
    expect(output.checks).toEqual([{ cellId: "y", status: "formula-mismatch", expected: 8, reported: 10,
      formulaEvidence: "sheet-y", inputEvidence: ["sheet-x"], unknownTerms: [] }]);
  }
  expect(output.requiresReview).toBe(true);
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${trialId}`, { headers: headers(user) });
  const response = await read(actor.userId);
  expect(response.status).toBe(200);
  const readback = await response.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  expect((await read("other")).status).toBe(404);

  const staleId = await queue();
  expect(await tick(() => upload(reconciliation ? { ...ledger, rows: [] } : { ...model, inputs: [] }, main.artifactId))).toBe(1);
  const stale = await saved(staleId);
  expect(stale).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect(await objects.get(`skill-trial-runs/${staleId}/${filename}`)).toBeNull();
  expect((await submit(request)).status).toBe(404);
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 2, modelCalls: 0 });
  if (process.env.WORK_STACK_R102_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_R102_EVIDENCE}-${name}.json`, JSON.stringify({
      versionId, trialId, output, denied, sha256: createHash("sha256").update(bytes!).digest("hex"),
      stale: { id: staleId, status: stale?.status, code: stale?.failureCode, artifacts: stale?.artifacts },
      sandboxCalls, modelCalls,
    }, null, 2) + "\n");
  }
}, 90_000);
