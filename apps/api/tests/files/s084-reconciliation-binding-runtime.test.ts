import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { BoundMonthEndCloseOutput, JournalMonthEndCloseOutput } from "@repo/contracts/month-end-close-candidate";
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


import { SkillTrialRunController } from "../../src/interface/controllers/skill-trial-run.controller";

const orgId = toOrgId("r109-close-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, projectId, userId: "member" };
const headers = (user: string) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${orgId}` });
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
let financeVersionId: string;
let closeVersionId: string;
let journalVersionId: string;
const syntheticTrialProject = {
  resolveProject: async ({ orgId: org, userId }: Pick<typeof actor, "orgId" | "userId">) =>
    org === orgId && userId === actor.userId ? projectId : null,
};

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
  Object.assign(app.get(SkillTrialRunController), { syntheticTrialProject });
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  const principal = `admin:${orgId}`;
  const finance = await importWorkPack(base, principal, "work-data-validation", "0.3.0");
  const close = await importWorkPack(base, principal, "work-month-end-close", "0.2.0");
  expect(finance.versionIds).toHaveLength(1);
  expect(close.versionIds).toHaveLength(1);
  [financeVersionId] = finance.versionIds as [string];
  [closeVersionId] = close.versionIds as [string];
  const journal = await importWorkPack(base, principal, "work-month-end-close", "0.6.0");
  expect(journal.versionIds).toHaveLength(1);
  [journalVersionId] = journal.versionIds as [string];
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
  const [journal] = await runs.readPinnedSkills(orgId, [journalVersionId]);
  expect(journal?.content).toContain("version: 0.6.0");
  const journalMethod = journal?.package?.files.find(file => file.path === "scripts/prepare.cjs");
  expect(journalMethod).toBeDefined();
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
  const tick = (afterSandbox?: () => Promise<unknown>, expectedCloseMethod = closeMethod) => executeQueuedTrialRuns({
    store, objects, runs, projectSources: sources, syntheticTrialProject,
    model: { complete: async () => { modelCalls++; throw new Error("Unexpected model call"); } },
    sandbox: { run: async call => {
      const file = call.inputFiles?.find(item => item.name === "scripts/reconcile.cjs" || item.name === "scripts/prepare.cjs");
      expect(file).toBeDefined();
      expect(file?.contentBase64).toBe(file?.name === "scripts/reconcile.cjs" ? financeMethod?.contentBase64 : expectedCloseMethod?.contentBase64);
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

  const bankScope = { ...scope, projectId, accountId: "synthetic-account",
    adjustedBalanceMinor: "9007199254740993", unresolvedCount: 0 };
  const controlGroup = "synthetic-control";
  const subledgerScope = { ...scope, projectId, controlGroup,
    rows: [{ accountRef: "account", totalMinor: "9007199254740993", anchor: "source-L1" }] };
  const journalSource = { syntheticOnly: true, period: scope.period, projectId, kind: "monthly-journal-review-register",
    coverage: "complete-synthetic-sample", rows: [
      { entryId: "journal-entry", preparerRef: "p", anchor: "journal-L1",
        review: { reviewerRef: "r", result: "no-issue-recorded", anchor: "review-L1" } },
    ],
  };
  const [bank, cash, cutoff, sub, gen, journalRegister] = await Promise.all([
    upload({ ...bankScope, kind: "bank-closing-summary", anchor: "bank-L1" }),
    upload({ ...bankScope, kind: "ledger-cash-summary", anchor: "cash-L1" }),
    upload({ projectId, syntheticOnly: true, period: scope.period, kind: "monthly-cutoff-observations",
      coverage: "complete-synthetic-sample", rows: [
        { entryId: "cutoff-entry", serviceDate: "2026-10-31", postingPeriod: scope.period, anchor: "cutoff-L1" },
      ] }),
    upload({ ...subledgerScope, kind: "subledger-totals" }),
    upload({ ...subledgerScope, kind: "general-ledger-control-totals" }),
    upload(journalSource),
  ]);
  const fullRef = (file: typeof pbcFile) => ({ ...ref(file), artifactId: file.artifactId });
  const journalRequest = {
    ...request, compatibility: "S084-finance-with-journal-v1",
    bankControl: { accountId: bankScope.accountId, bank: fullRef(bank), ledger: fullRef(cash) },
    cutoff: fullRef(cutoff), subledgerControl: { controlGroup, subledger: fullRef(sub), generalLedger: fullRef(gen) },
    journal: fullRef(journalRegister),
  };
  const journalTrialId = await accept(journalVersionId, journalRequest);
  expect(await tick(undefined, journalMethod!)).toBe(1);
  const journalRow = await get(journalTrialId);
  expect(journalRow?.status, journalRow?.failureStderr ?? "").toBe("succeeded");
  const journalBytes = await objects.get(journalRow!.artifacts[0]!.objectKey);
  expect(journalBytes).toBeTruthy();
  const journalOutput = JournalMonthEndCloseOutput.parse(JSON.parse(Buffer.from(journalBytes!).toString("utf8")));
  expect(journalOutput).toMatchObject({
    validation: "ready-for-human-review", requiresHumanDecision: true,
    journalEvidence: { source: fullRef(journalRegister), findings: [{ reviewAnchor: "review-L1" }] },
  });
  expect(journalOutput.checks.map(check => check.state)).toEqual(Array(4).fill("evidence-ready"));
  const getJournal = async (user = actor.userId) => receipt(journalTrialId, user);
  const allowed = await getJournal();
  expect(allowed.status).toBe(200);
  const journalReadback = await allowed.json();
  expect(JSON.parse(journalReadback.trialRun.output)).toEqual(journalOutput);
  const otherActor = (await getJournal("other")).status;
  expect(otherActor).toBe(404);
  await asApp(orgId, async client => {
    const deleted = await client.query("DELETE FROM project_memberships WHERE org_id=$1 AND project_id=$2 AND user_id=$3",
      [orgId, projectId, actor.userId]);
    expect(deleted.rowCount).toBe(1);
  });
  const projectRevoked = (await getJournal()).status;
  expect(projectRevoked).toBe(404);
  await addProjectMember(orgId, projectId, actor.userId, "member", null);
  expect((await getJournal()).status).toBe(200);
  await upload({ ...journalSource, rows: [] }, journalRegister.artifactId);
  const journalRolled = (await getJournal()).status;
  expect(journalRolled).toBe(404);

  const staleId = await accept(closeVersionId, request);
  await tick(() => upload({ ...ledger, rows: [{ ...row, amountMinorUnits: "130" }] }, ledgerFile.artifactId));
  const stale = await get(staleId);
  expect(stale).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect((await send(closeVersionId, actor.userId, request)).status).toBe(404);
  expect(sandboxPaths).toEqual(["scripts/reconcile.cjs", "scripts/prepare.cjs", "scripts/prepare.cjs", "scripts/prepare.cjs"]);
  expect(modelCalls).toBe(0);

  if (process.env.WORK_STACK_S084_HTTP_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S084_HTTP_EVIDENCE, JSON.stringify({
      financeId, financeVersionId, id, closeVersionId, staleId, denied,
      sourceMethodDigest: financeMethod?.digest, closeMethodDigest: closeMethod?.digest,
      output, readback, artifactSha256: digest(bytes!), staleCode: stale?.failureCode, staleArtifacts: stale?.artifacts,
      journal: { journalTrialId, journalVersionId, output: journalOutput, artifactSha256: digest(journalBytes!),
        readback: journalReadback, otherActor, projectRevoked, journalRolled },
      sandboxPaths, modelCalls,
    }, null, 2) + "\n");
  }
}, 60_000);
