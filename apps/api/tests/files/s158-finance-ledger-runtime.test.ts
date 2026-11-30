import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { FinanceLedgerOutput } from "@repo/contracts/data-validation-finance";
import { ARTIFACT_REPOSITORY, OBJECT_STORE, type ArtifactRepository, type ObjectStore } from "../../src/application/artifact/ports";
import { materializeArtifact } from "../../src/application/artifact/materialize-artifact";
import { AGENT_RUN_STORE, type AgentRunStore } from "../../src/application/agent-run/ports";
import { PROJECT_SOURCE_BYTES } from "../../src/application/skill/prepare-evidence-review-trial";
import { isExactFinanceLedgerCandidate, prepareFinanceLedgerTrial } from "../../src/application/skill/prepare-data-validation-finance-trial";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import { executeQueuedTrialRuns } from "../../src/application/skill/execute-trial-run";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { addOrgMember, addProjectMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";

const orgId = toOrgId("r106-ledger-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, userId: "member" };
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;

beforeAll(async () => {
  await ensureDatabase();
  await migrateOnce();
  await seedOrg({ orgId, projectId });
  for (const user of [actor.userId, "outsider"]) await addOrgMember(orgId, user, "consultant", null);
  await addOrgMember(orgId, "admin", "admin", null);
  await addProjectMember(orgId, projectId, actor.userId, "member", null);
  Object.assign(process.env, {
    KERNEL_ALLOW_TEST_PRINCIPAL: "1", KERNEL_QUIET: "1", KERNEL_AGENT_RUN_AUTOSTART: "0",
    KERNEL_SKILL_TRIALRUN_AUTOSTART: "0", SKILL_STARTER_PACK_ROOT: resolve("../../skills/starter-packs"),
  });
  app = await (await import("../../src/main")).createApp();
  await app.listen(0, "127.0.0.1");
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

it("dispatches exact finance trial, persists the authorized artifact and discards stale output", async () => {
  const base = await app.getUrl();
  const principal = `admin:${orgId}`;
  const imported = await importWorkPack(base, principal, "work-data-validation", "0.3.0");
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const [skill] = await runs.readPinnedSkills(orgId, imported.versionIds);
  expect(skill && isExactFinanceLedgerCandidate(skill)).toBe(true);
  expect(skill?.package?.files).toBeDefined();
  const source = app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES);
  const files = {
    store: app.get<ObjectStore>(OBJECT_STORE),
    repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY),
    ids: { next: () => randomUUID() },
  };
  const upload = (data: unknown, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId, title: "Synthetic finance reconciliation",
    parts: { original: Buffer.from(JSON.stringify(data)) },
  });
  const row = (key: string, amountMinorUnits: string | null) => ({ key: [key, "unit-01"], amountMinorUnits });
  const scope = { syntheticOnly: true, currency: "USD", period: "2026-09" };
  const pbc = { ...scope, dataset: "pbc", rows: [row("a", "12"), row("b", "7")] };
  const ledger = { ...scope, dataset: "ledger", rows: [row("a", "10"), row("c", "5")] };
  const pbcFile = await upload(pbc);
  const ledgerFile = await upload(ledger);
  const ref = (file: Awaited<ReturnType<typeof upload>>) => ({ versionId: file.versionId, sha256: file.contentHash });
  const request = { compatibility: "S158-finance-reconciliation-v1", projectId, pbc: ref(pbcFile), ledger: ref(ledgerFile) };
  const prepare = (input: unknown, user = actor) => prepareFinanceLedgerTrial(source, user, JSON.stringify(input));
  const prepared = await prepare(request);
  expect(prepared).not.toBeNull();
  const versionId = skill!.versionId;
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const headers = (user: string) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${orgId}` });
  const submit = (input: unknown, user = actor.userId) => fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(input) }),
  });
  const queue = async (input: unknown) => {
    const response = await submit(input);
    expect(response.status, await response.clone().text()).toBe(201);
    return (await response.json()).asyncTaskId as string;
  };
  let sandboxCalls = 0;
  let modelCalls = 0;
  const tick = (afterSandbox?: () => Promise<unknown>) => executeQueuedTrialRuns({
    store, objects: files.store, runs, projectSources: source,
    model: { complete: async () => { modelCalls++; throw new Error("Unexpected model call"); } },
    sandbox: { run: async call => {
      sandboxCalls++;
      const result = await executeScript(call);
      await afterSandbox?.();
      return result;
    } },
    modelProvider: "unused", modelId: "", log: () => undefined,
  }, { orgId });
  const saved = (id: string) => store.findForActor({ orgId, actorId: actor.userId, id });
  const execute = async (input: unknown) => {
    const id = await queue(input);
    expect(await tick()).toBe(1);
    const row = await saved(id);
    expect(row, row?.failureStderr ?? "").toMatchObject({ status: "succeeded", artifacts: [{ name: "finance-ledger-draft.json" }] });
    const bytes = await files.store.get(row!.artifacts[0]!.objectKey);
    expect(bytes).not.toBeNull();
    return { id, output: FinanceLedgerOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8"))) };
  };
  const { id, output } = await execute(request);
  const open = (user: string) => fetch(`${base}/skill-trial-runs/${id}`, { headers: headers(user) });
  const read = await open(actor.userId);
  expect(read.status).toBe(200);
  expect(await (await open(actor.userId)).json()).toEqual(await read.json());
  expect((await open("outsider")).status).toBe(404);
  expect(output).toMatchObject({
    reconciliationStatus: "fail", gate: "block", snapshots: { pbc: 2, ledger: 2 },
    bridge: { pbcTotal: "19", pbcOnly: "7", ledgerOnly: "5", pairedDifference: "2", bridgedLedger: "15", ledgerTotal: "15" },
    counts: [
      { reason: "missing-pbc", count: 1 }, { reason: "missing-ledger", count: 1 }, { reason: "amount-mismatch", count: 1 },
      { reason: "missing-amount", count: 0 }, { reason: "duplicate-key", count: 0 },
    ],
  });
  expect(await prepare(request)).toEqual(prepared);
  const denied = {
    outsider: (await submit(request, "outsider")).status,
    digest: (await submit({ ...request, ledger: { ...request.ledger, sha256: "0".repeat(64) } })).status,
    swap: (await submit({ ...request, pbc: request.ledger, ledger: request.pbc })).status,
  };
  expect(denied).toEqual({ outsider: 404, digest: 404, swap: 404 });
  const staleId = await queue(request);
  let ambiguousFile: Awaited<ReturnType<typeof upload>> | undefined;
  expect(await tick(async () => {
    ambiguousFile = await upload({ ...pbc, rows: [row("a", "12"), row("a", "12"), row("b", null)] }, pbcFile.artifactId);
  })).toBe(1);
  const stale = await saved(staleId);
  expect(stale).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect(await files.store.get(`skill-trial-runs/${staleId}/finance-ledger-draft.json`)).toBeNull();
  expect((await submit(request)).status).toBe(404);
  const { output: ambiguous } = await execute({ ...request, pbc: ref(ambiguousFile!) });
  expect(ambiguous).toMatchObject({
    reconciliationStatus: "unverifiable", bridge: null,
    samples: [expect.objectContaining({ reason: "duplicate-key" }), expect.objectContaining({ reason: "missing-amount" }), expect.objectContaining({ reason: "missing-pbc" })],
  });

  const exactPbc = await upload({ ...pbc, rows: [row("a", "999999999999999999")] });
  const exactLedger = await upload({ ...ledger, rows: [row("a", "999999999999999999")] });
  const { output: exact } = await execute({ ...request, pbc: ref(exactPbc), ledger: ref(exactLedger) });
  expect(exact).toMatchObject({
    reconciliationStatus: "pass", gate: "block",
    bridge: { pbcTotal: "999999999999999999", ledgerTotal: "999999999999999999" },
  });
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 4, modelCalls: 0 });
  if (process.env.WORK_STACK_R106_FINANCE_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R106_FINANCE_EVIDENCE, JSON.stringify({ id, output, denied, stale: { id: staleId, status: stale?.status, code: stale?.failureCode, artifacts: stale?.artifacts }, ambiguous, exact, sandboxCalls, modelCalls }, null, 2) + "\n");
  }
}, 90_000);
