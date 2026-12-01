import { createHash, randomUUID } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { WorkEvalCase } from "@repo/contracts/work-eval";
import { grade } from "../../../../evals/work-stack/S086/versions/0.4.0/grader";
import { AuditExceptionIndexOutput } from "@repo/contracts/audit-exception-index-candidate";
import { AuditEvidenceWithFinanceInput, AuditEvidenceWithFinanceOutput } from "@repo/contracts/audit-evidence-candidate";
import { evalEvidenceDigests, runEvalCommand } from "../../src/infrastructure/work-eval/fs-eval-suite";
import { runWorkStackGates } from "../../src/infrastructure/work-eval/fs-work-stack-gates";
import { S086_FINANCE_VERSION_DIGEST } from "../../src/application/work-eval/s086-runtime-subject";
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


const orgId = toOrgId("r107-audit-" + randomUUID());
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
  const evidence = await importWorkPack(base, `admin:${orgId}`, "work-audit-evidence", "0.3.0");
  expect(evidence.versionIds).toHaveLength(1);
  versions.set("audit-support", evidence.versionIds[0]!);
  const exceptionIndex = await importWorkPack(base, `admin:${orgId}`, "work-audit-evidence", "0.4.0");
  expect(exceptionIndex.versionIds).toHaveLength(1);
  versions.set("audit-exception-index", exceptionIndex.versionIds[0]!);
  const review = await importWorkPack(base, `admin:${orgId}`, "work-document-review", "0.2.0");
  expect(review.versionIds).toHaveLength(1);
  versions.set("document-review", review.versionIds[0]!);
  const finance = await importWorkPack(base, `admin:${orgId}`, "work-data-validation", "0.3.0");
  expect(finance.versionIds).toHaveLength(1);
  versions.set("data-validation", finance.versionIds[0]!);
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});




it("includes four exact receipts while keeping the finance gate blocked", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const upload = (data: unknown, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId, title: "Synthetic audit evidence",
    parts: { original: Buffer.from(typeof data === "string" ? data : JSON.stringify(data)) },
  });
  const locator = (file: Awaited<ReturnType<typeof upload>>) => ({ versionId: file.versionId, sha256: file.contentHash });
  const ledger = { syntheticOnly: true, currency: "USD", rows: [{ key: "a", minorUnits: 12, evidenceRef: "ledger-a" }] };
  const statement = { syntheticOnly: true, currency: "USD", rows: [{ key: "a", minorUnits: 10, evidenceRef: "statement-a" }] };
  const model = await upload({
    syntheticOnly: true, inputs: [{ cellId: "x", value: 8, evidenceRef: "sheet-x" }],
    checks: [{ cellId: "y", terms: ["x"], reported: 10, evidenceRef: "sheet-y" }],
  });
  const document = await upload("A reviewer must sign.\nSend to the queue.\n");
  const checklist = {
    standardId: "review-checklist", standardVersion: "1",
    criteria: [
      { criterionId: "reviewer", blockId: "L1", requiredText: "reviewer must sign" },
      { criterionId: "date", blockId: "L2", requiredText: "Date of review:" },
    ],
  };
  const standard = await upload(checklist);
  const period = { syntheticOnly: true, currency: "USD", period: "2026-09" };
  const repoRoot = fileURLToPath(new URL("../../../..", import.meta.url));
  const canonicalSuite = join(repoRoot, "evals/work-stack/S086");
  const exactSuite = join(canonicalSuite, "versions/0.4.0");
  const authorFixture = JSON.parse(await readFile(join(exactSuite, "fixtures/synthetic-only.json"), "utf8"));
  const pbc = { ...period, dataset: "pbc", rows: [authorFixture.financeSourceRows.FourReceipts] };
  const financePbc = await upload(pbc);
  const financeInputLedger = await upload({ ...pbc, dataset: "ledger" });
  const left = await upload(ledger);
  const right = await upload(statement);
  const submit = (name: string, input: unknown, user = actor.userId) => {
    const versionId = versions.get(name)!;
    return fetch(`${base}/skill-versions/${versionId}/trial-run`, {
      method: "POST", headers: headers(user), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(input) }),
    });
  };
  const queue = async (name: string, input: unknown) => {
    const response = await submit(name, input);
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
  }, { orgId, limit: 4 });
  const saved = (id: string) => store.findForActor({ orgId, actorId: actor.userId, id });
  const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const receipt = async (name: string, id: string, filename: string) => {
    const row = await saved(id);
    expect(row, row?.failureStderr ?? "").toMatchObject({ status: "succeeded", artifacts: [{ name: filename }] });
    const bytes = await objects.get(row!.artifacts[0]!.objectKey);
    expect(bytes).not.toBeNull();
    return { receipt: { trialRunId: id, versionId: versions.get(name)!, sha256: digest(bytes!) }, bytes: bytes! };
  };
  const reconId = await queue("reconciliation", { compatibility: "S083-project-reconciliation-v1", projectId,
    ledger: locator(left), statement: locator(right) });
  const modelId = await queue("model-audit", { compatibility: "S090-project-model-audit-v1", projectId, model: locator(model) });
  const reviewId = await queue("document-review", {
    compatibility: "S014-project-review-v1", projectId, document: locator(document), standard: locator(standard),
  });
  const financeId = await queue("data-validation", {
    compatibility: "S158-finance-reconciliation-v1", projectId,
    pbc: locator(financePbc), ledger: locator(financeInputLedger),
  });
  expect(await tick()).toBe(4);
  const recon = await receipt("reconciliation", reconId, "reconciliation-draft.json");
  const audit = await receipt("model-audit", modelId, "model-audit-draft.json");
  const review = await receipt("document-review", reviewId, "document-review-draft.json");
  const finance = await receipt("data-validation", financeId, "finance-ledger-draft.json");
  const request = {
    compatibility: "W038-audit-evidence-v3", projectId, reconciliation: recon.receipt,
    modelAudit: audit.receipt, documentReview: review.receipt, financeLedger: finance.receipt,
  };
  const denied = {
    outsider: (await submit("audit-support", request, "other")).status,
    project: (await submit("audit-support", { ...request, projectId: "different-project" })).status,
    digest: (await submit("audit-support", { ...request, financeLedger: { ...finance.receipt, sha256: "0".repeat(64) } })).status,
    wrongKind: (await submit("audit-support", { ...request, financeLedger: audit.receipt })).status,
    missingFourth: (await submit("audit-support", { ...request, financeLedger: undefined })).status,
  };
  expect(Object.values(denied)).toEqual([404, 404, 404, 404, 404]);

  const trialId = await queue("audit-support", request);
  expect(await tick()).toBe(1);
  const aggregate = await receipt("audit-support", trialId, "audit-evidence-draft.json");
  const output = AuditEvidenceWithFinanceOutput.parse(JSON.parse(Buffer.from(aggregate.bytes).toString("utf8")));
  expect(output).toEqual({
    projectId, reconciliation: recon.receipt, modelAudit: audit.receipt, documentReview: review.receipt, financeLedger: finance.receipt,
    reconciliationDraft: JSON.parse(Buffer.from(recon.bytes).toString("utf8")),
    modelAuditDraft: JSON.parse(Buffer.from(audit.bytes).toString("utf8")),
    documentReviewDraft: JSON.parse(Buffer.from(review.bytes).toString("utf8")),
    financeLedgerDraft: JSON.parse(Buffer.from(finance.bytes).toString("utf8")),
    status: "pending-review", receiptCoverage: "four-scoped-drafts", financeGate: "block",
  });
  expect(output.financeLedgerDraft).toMatchObject({
    gate: "block", reconciliationStatus: "pass",
    uncoveredRuleFamilies: ["double-entry", "account-mapping", "closed-period-integrity", "exchange-rate"],
  });
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${trialId}`, { headers: headers(user) });
  const response = await read(actor.userId);
  expect(response.status).toBe(200);
  const reopened = await response.json();
  expect(JSON.parse(reopened.trialRun.output)).toEqual(output);
  expect(await (await read(actor.userId)).json()).toEqual(reopened);
  expect((await read("other")).status).toBe(404);

  const caseUrl = new URL("../../../../evals/work-stack/S086/versions/0.4.0/cases.jsonl", import.meta.url);
  const cases = (await readFile(caseUrl, "utf8")).trim().split("\n").map(line => WorkEvalCase.parse(JSON.parse(line)));
  const expectedFinanceCases = cases.map(row => ({
    id: row.id,
    ...AuditEvidenceWithFinanceInput.strip().parse(row.expect.outputSample).financeLedgerDraft,
  }));
  expect(expectedFinanceCases.map(row => [row.id, row.reconciliationStatus])).toEqual([
    ["FourReceipts", "pass"], ["UnverifiableFinance", "unverifiable"],
  ]);

  const incompletePbc = await upload({ ...pbc, rows: [authorFixture.financeSourceRows.UnverifiableFinance] });
  const incompleteFinanceId = await queue("data-validation", {
    compatibility: "S158-finance-reconciliation-v1", projectId,
    pbc: locator(incompletePbc), ledger: locator(financeInputLedger),
  });
  expect(await tick()).toBe(1);
  const incompleteFinance = await receipt("data-validation", incompleteFinanceId, "finance-ledger-draft.json");
  const incompleteRequest = { ...request, financeLedger: incompleteFinance.receipt };
  const incompleteId = await queue("audit-support", incompleteRequest);
  expect(await tick()).toBe(1);
  const incomplete = await receipt("audit-support", incompleteId, "audit-evidence-draft.json");
  const incompleteOutput = AuditEvidenceWithFinanceOutput.parse(JSON.parse(Buffer.from(incomplete.bytes).toString("utf8")));
  const incompleteReadback = await fetch(`${base}/skill-trial-runs/${incompleteId}`, { headers: headers(actor.userId) });
  expect(incompleteReadback.status).toBe(200);
  expect(JSON.parse((await incompleteReadback.json()).trialRun.output)).toEqual(incompleteOutput);
  expect(incompleteOutput.financeLedgerDraft).toMatchObject({
    samples: [{ key: ["a", "unit"], reason: "missing-amount", pbcMinorUnits: null, ledgerMinorUnits: "9007199254740993" }],
  });

  const liveCases = [output, incompleteOutput];
  const financeResults = liveCases.map((draft, index) => {
    const { id, reconciliationStatus, gate, bridge } = expectedFinanceCases[index]!;
    expect(draft.financeLedgerDraft).toMatchObject({ reconciliationStatus, gate, bridge });
    const { compatibility: _compatibility, ...liveReceipts } = index === 0 ? request : incompleteRequest;
    const expected = AuditEvidenceWithFinanceInput.parse({
      ...liveReceipts,
      reconciliationDraft: JSON.parse(Buffer.from(recon.bytes).toString("utf8")),
      modelAuditDraft: JSON.parse(Buffer.from(audit.bytes).toString("utf8")),
      documentReviewDraft: JSON.parse(Buffer.from(review.bytes).toString("utf8")),
      financeLedgerDraft: JSON.parse(Buffer.from((index === 0 ? finance : incompleteFinance).bytes).toString("utf8")),
    });
    expect(grade([{ kind: "faithful-pending-draft", spec: expected }], draft)).toEqual({ outcome: "pass", reason: null });
    return { id, reconciliationStatus, gate, bridge, receipt: index === 0 ? aggregate.receipt : incomplete.receipt };
  });

  const versionId = versions.get("audit-support")!;
  const versionDigest = await asApp(orgId, async client => {
    const result = await client.query("SELECT content_digest FROM skill_versions WHERE org_id=$1 AND id=$2", [orgId, versionId]);
    return `sha256:${result.rows[0].content_digest}`;
  });
  expect(versionDigest).toBe(S086_FINANCE_VERSION_DIGEST);
  const evalsRoot = await mkdtemp(join(tmpdir(), "workstack-s086-finance-eval-"));
  const evalMessages: string[] = [];
  const evalRuntimeReceipts: { caseId: string; trialRunId: string; versionId: string; sha256: string }[] = [];
  const exactSuiteDigests = evalEvidenceDigests(exactSuite);
  const { report, qualification } = await (async () => {
    try {
      await cp(canonicalSuite, join(evalsRoot, "S086"), { recursive: true, filter: source => !source.endsWith("/reports") });
      const result = await runEvalCommand({
        repoRoot, evalsRoot, entity: "S086", cases: [], version: versionDigest,
        out: message => evalMessages.push(message), err: message => evalMessages.push(message),
        runtimes: { S086: { async run(raw) {
          const input = AuditEvidenceWithFinanceInput.parse(raw);
          const index = cases.findIndex(row => JSON.stringify(AuditEvidenceWithFinanceInput.parse(row.input)) === JSON.stringify(input));
          if (index < 0) throw new Error("S086 evaluation input is outside the authored suite");
          const evalId = await queue("audit-support", index === 0 ? request : incompleteRequest);
          expect(await tick()).toBe(1);
          const saved = await receipt("audit-support", evalId, "audit-evidence-draft.json");
          const draft = AuditEvidenceWithFinanceOutput.parse(JSON.parse(Buffer.from(saved.bytes).toString("utf8")));
          expect(draft).toEqual(liveCases[index]);
          const readback = await fetch(`${base}/skill-trial-runs/${evalId}`, { headers: headers(actor.userId) });
          expect(readback.status).toBe(200);
          expect(JSON.parse((await readback.json()).trialRun.output)).toEqual(draft);
          evalRuntimeReceipts.push({ caseId: cases[index]!.id, ...saved.receipt });
          return { output: draft, versionDigest, versionId, runtimeRunId: evalId };
        } } },
      });
      expect(result.exitCode, evalMessages.join("\n")).toBe(0);
      expect(result.reportPath).toContain(evalsRoot);
      expect(JSON.parse(await readFile(result.reportPath!, "utf8"))).toEqual(result.report);
      expect(result.report).toMatchObject({ subjectVersionDigest: versionDigest, ...exactSuiteDigests,
        subject: { passed: 2, total: 2 }, baseline: null });
      const qualification = runWorkStackGates({ repoRoot, evalsRoot, entity: "S086", out: () => undefined, err: () => undefined })
        .statuses.find(status => status.subjectVersionDigest === versionDigest);
      expect(qualification?.gates).toEqual(expect.arrayContaining([
        expect.objectContaining({ gate: "G3", outcome: "fail" }),
        expect.objectContaining({ gate: "G4", outcome: "pass" }),
        expect.objectContaining({ gate: "G5", outcome: "fail", reasonCode: "PRIOR_GATE_FAILED" }),
      ]));
      return { report: result.report, qualification };
    } finally {
      await rm(evalsRoot, { recursive: true, force: true });
    }
  })();

  const exceptionRequest = { ...request, compatibility: "W038-audit-evidence-v4" };
  const indexVersion = versions.get("audit-exception-index")!;
  const [pinnedIndex] = await runs.readPinnedSkills(orgId, [indexVersion]);
  expect(pinnedIndex?.content).toContain("version: 0.5.0");
  expect((await submit("audit-exception-index", request)).status).toBe(404);
  expect((await submit("audit-exception-index", { ...exceptionRequest, financeLedger: audit.receipt })).status).toBe(404);
  const exceptionId = await queue("audit-exception-index", exceptionRequest);
  expect(await tick()).toBe(1);
  const storedIndex = await receipt("audit-exception-index", exceptionId, "exception-index.json");
  const exceptionOutput = AuditExceptionIndexOutput.parse(JSON.parse(Buffer.from(storedIndex.bytes).toString("utf8")));
  expect(exceptionOutput).toEqual({
    projectId, status: "pending-review", financeGate: "block",
    items: [
      { area: "reconciliation", subjectId: "a", reason: "source-mismatch", receipt: recon.receipt },
      { area: "model", subjectId: "y", reason: "formula-mismatch", receipt: audit.receipt },
      { area: "document", subjectId: "date", reason: "criterion-not-met", receipt: review.receipt },
      ...["double-entry", "account-mapping", "closed-period-integrity", "exchange-rate"].map(subjectId =>
        ({ area: "financial-scope", subjectId, reason: "rule-uncovered", receipt: finance.receipt })),
    ],
  });
  const reopenIndex = (user = actor.userId) => fetch(`${base}/skill-trial-runs/${exceptionId}`, { headers: headers(user) });
  const allowed = await reopenIndex();
  expect(allowed.status).toBe(200);
  const indexReadback = await allowed.json();
  expect(JSON.parse(indexReadback.trialRun.output)).toEqual(exceptionOutput);
  expect(await (await reopenIndex()).json()).toEqual(indexReadback);
  const otherIndex = (await reopenIndex("other")).status;
  expect(otherIndex).toBe(404);

  const revokedId = await queue("audit-support", request);
  await asApp(orgId, async client => {
    const outcome = await client.query(
      "DELETE FROM project_memberships WHERE org_id=$1 AND project_id=$2 AND user_id=$3",
      [orgId, projectId, actor.userId],
    );
    expect(outcome.rowCount).toBe(1);
  });
  expect((await read(actor.userId)).status).toBe(404);
  const revokedIndex = (await reopenIndex()).status;
  expect(revokedIndex).toBe(404);
  const callsAtRevocation = sandboxCalls;
  expect(await tick()).toBe(1);
  const revoked = await saved(revokedId);
  expect(revoked).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect(sandboxCalls).toBe(callsAtRevocation);
  expect(await objects.get(`skill-trial-runs/${revokedId}/audit-evidence-draft.json`)).toBeNull();
  expect((await submit("audit-support", request)).status).toBe(404);
  await addProjectMember(orgId, projectId, actor.userId, "member", null);

  const staleId = await queue("audit-exception-index", exceptionRequest);
  expect(await tick(() => upload({ ...pbc, rows: [{ key: ["a", "unit"], amountMinorUnits: "12" }] }, financePbc.artifactId))).toBe(1);
  const stale = await saved(staleId);
  expect(stale).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect(await objects.get(`skill-trial-runs/${staleId}/exception-index.json`)).toBeNull();
  expect((await submit("audit-support", request)).status).toBe(404);
  expect((await read(actor.userId)).status).toBe(404);
  const staleIndex = (await reopenIndex()).status;
  expect(staleIndex).toBe(404);
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 11, modelCalls: 0 });
  if (process.env.WORK_STACK_W038_SOURCE_AUTH_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_W038_SOURCE_AUTH_EVIDENCE, JSON.stringify({
      trialId, output, denied, financeResults, exactEvaluation: { report, qualification, evalRuntimeReceipts }, sha256: aggregate.receipt.sha256,
      revoked: { id: revokedId, status: revoked?.status, code: revoked?.failureCode, artifacts: revoked?.artifacts, additionalSandboxCalls: 0 },
      stale: { id: staleId, status: stale?.status, code: stale?.failureCode, artifacts: stale?.artifacts },
      exceptionIndex: { exceptionId, indexVersion, artifactSha256: storedIndex.receipt.sha256, output: exceptionOutput,
        reopened: allowed.status, otherIndex, revokedIndex, staleIndex },
      sandboxCalls, modelCalls,
    }, null, 2) + "\n");
  }
}, 90_000);
