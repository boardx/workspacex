import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { BoundMonthEndCloseOutput } from "@repo/contracts/month-end-close-candidate";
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


const orgId = toOrgId("r109-close-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, projectId, userId: "member" };
const headers = (user: string) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${orgId}` });
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
let financeVersionId: string;
let closeVersionId: string;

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
  const principal = `admin:${orgId}`;
  const finance = await importWorkPack(base, principal, "work-data-validation", "0.3.0");
  const close = await importWorkPack(base, principal, "work-month-end-close", "0.2.0");
  expect(finance.versionIds).toHaveLength(1);
  expect(close.versionIds).toHaveLength(1);
  [financeVersionId] = finance.versionIds as [string];
  [closeVersionId] = close.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});


it("uses a stored current reconciliation and withholds S084 output if it becomes stale while running", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const sources = app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const [finance] = await runs.readPinnedSkills(orgId, [financeVersionId]);
  const [close] = await runs.readPinnedSkills(orgId, [closeVersionId]);
  expect(finance?.content).toContain("version: 3.0.0");
  expect(close?.content).toContain("version: 0.2.0");
  const financeMethod = finance?.package?.files.find(file => file.path === "scripts/reconcile.cjs");
  const closeMethod = close?.package?.files.find(file => file.path === "scripts/prepare.cjs");
  expect(financeMethod).toBeDefined();
  expect(closeMethod).toBeDefined();
  const receipt = (id: string, userId = actor.userId) => fetch(`${base}/skill-trial-runs/${id}`, { headers: headers(userId) });
  const scope = { syntheticOnly: true, currency: "USD", period: "2026-10" };
  const row = { key: ["company-A", "unit-01"], amountMinorUnits: "125" };
  const pbc = { ...scope, dataset: "pbc", rows: [row] };
  const ledger = { ...scope, dataset: "ledger", rows: [row] };
  const upload = (input: unknown, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId,
    title: "Synthetic month-end source", parts: { original: Buffer.from(JSON.stringify(input)) },
  });
  const [pbcFile, ledgerFile] = await Promise.all([upload(pbc), upload(ledger)]);
  const ref = (file: typeof pbcFile) => ({ versionId: file.versionId, sha256: file.contentHash });
  const send = (versionId: string, userId: string, body: unknown) => fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(userId), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(body) }),
  });
  const accept = async (versionId: string, body: unknown) => {
    const response = await send(versionId, actor.userId, body);
    expect(response.status, await response.clone().text()).toBe(201);
    return (await response.json()).asyncTaskId as string;
  };
  const sandboxPaths: string[] = [];
  let modelCalls = 0;
  const tick = (afterSandbox?: () => Promise<unknown>) => executeQueuedTrialRuns({
    store, objects, runs, projectSources: sources,
    model: { complete: async () => { modelCalls++; throw new Error("Unexpected model call"); } },
    sandbox: { run: async call => {
      const file = call.inputFiles?.find(item => item.name === "scripts/reconcile.cjs" || item.name === "scripts/prepare.cjs");
      expect(file).toBeDefined();
      expect(file?.contentBase64).toBe(file?.name === "scripts/reconcile.cjs" ? financeMethod?.contentBase64 : closeMethod?.contentBase64);
      sandboxPaths.push(file!.name);
      const result = await executeScript(call);
      await afterSandbox?.();
      return result;
    } }, modelProvider: "none", modelId: "", log: () => undefined,
  }, { orgId });
  const get = (id: string) => store.findForActor({ orgId, actorId: actor.userId, id });
  const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const financeId = await accept(financeVersionId, {
    compatibility: "S158-finance-reconciliation-v1", projectId, pbc: ref(pbcFile), ledger: ref(ledgerFile),
  });
  await tick();
  const persistedFinance = await get(financeId);
  expect(persistedFinance?.status, persistedFinance?.failureStderr ?? "").toBe("succeeded");
  expect(persistedFinance?.artifacts).toHaveLength(1);
  const financeBytes = await objects.get(persistedFinance!.artifacts[0]!.objectKey);
  expect(financeBytes).toBeTruthy();
  const request = {
    compatibility: "S084-finance-reconciliation-v1", projectId,
    reconciliation: { trialRunId: financeId, versionId: financeVersionId, sha256: digest(financeBytes!) },
  };
  const denied = {
    actor: (await send(closeVersionId, "other", request)).status,
    project: (await send(closeVersionId, actor.userId, { ...request, projectId: "another-project" })).status,
    hash: (await send(closeVersionId, actor.userId, { ...request, reconciliation: { ...request.reconciliation, sha256: "0".repeat(64) } })).status,
    period: (await send(closeVersionId, actor.userId, { ...request, period: "2026-11" })).status,
  };
  expect(denied).toEqual({ actor: 404, project: 404, hash: 404, period: 404 });

  const id = await accept(closeVersionId, request);
  await tick();
  const persisted = await get(id);
  expect(persisted?.status, persisted?.failureStderr ?? "").toBe("succeeded");
  expect(persisted?.artifacts).toHaveLength(1);
  const bytes = await objects.get(persisted!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  const output = BoundMonthEndCloseOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(output).toMatchObject({
    period: scope.period, validation: "needs-evidence-or-resolution", requiresHumanDecision: true,
    financeEvidence: { reconciliationStatus: "pass", exceptionCount: 0, receipt: request.reconciliation,
      underlyingSources: { pbc: { ...ref(pbcFile), artifactId: pbcFile.artifactId }, ledger: { ...ref(ledgerFile), artifactId: ledgerFile.artifactId } } },
  });
  expect(output.checks.map(check => check.state)).toEqual(["missing", "missing", "missing", "missing"]);
  const response = await receipt(id);
  expect(response.status).toBe(200);
  const readback = await response.json();
  expect(await (await receipt(id)).json()).toEqual(readback);
  expect((await receipt(id, "other")).status).toBe(404);

  const staleId = await accept(closeVersionId, request);
  await tick(() => upload({ ...ledger, rows: [{ ...row, amountMinorUnits: "130" }] }, ledgerFile.artifactId));
  const stale = await get(staleId);
  expect(stale).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect((await send(closeVersionId, actor.userId, request)).status).toBe(404);
  expect(sandboxPaths).toEqual(["scripts/reconcile.cjs", "scripts/prepare.cjs", "scripts/prepare.cjs"]);
  expect(modelCalls).toBe(0);

  if (process.env.WORK_STACK_S084_HTTP_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S084_HTTP_EVIDENCE, JSON.stringify({
      financeId, financeVersionId, id, closeVersionId, staleId, denied,
      sourceMethodDigest: financeMethod?.digest, closeMethodDigest: closeMethod?.digest,
      output, readback, artifactSha256: digest(bytes!), staleCode: stale?.failureCode, staleArtifacts: stale?.artifacts,
      sandboxPaths, modelCalls,
    }, null, 2) + "\n");
  }
}, 60_000);
