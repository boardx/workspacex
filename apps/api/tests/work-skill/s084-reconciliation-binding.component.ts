import { deepStrictEqual, equal, ok, rejects } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BankMonthEndCloseOutput, BoundMonthEndCloseOutput, CutoffMonthEndCloseOutput, SubledgerMonthEndCloseOutput, JournalMonthEndCloseOutput } from "@repo/contracts/month-end-close-candidate";
import { FinanceLedgerOutput } from "@repo/contracts/data-validation-finance";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { financeLedgerTrialScript, prepareFinanceLedgerTrial } from "../../src/application/skill/prepare-data-validation-finance-trial";
import {
  isExactMonthEndCloseSourceCandidate, monthEndCloseTrialScript, prepareMonthEndCloseTrial,
} from "../../src/application/skill/prepare-month-end-close-trial";
import type { TrialRunRow } from "../../src/application/skill/trial-run-async-ports";
import { bankMonthEndCloseProfile, isExactBankMonthEndCloseCandidate, matchesBankMonthEndCloseOutput, prepareBankMonthEndCloseTrial } from "../../src/application/skill/prepare-bank-month-end-close-trial";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { readCurrentMonthEndCloseDraft } from "../../src/application/skill/read-current-month-end-close-draft";
import { SkillTrialRunController } from "../../src/interface/controllers/skill-trial-run.controller";

const orgId = toOrgId("synthetic-org");
const userId = "synthetic-member";
const actor = { orgId, userId };
const projectId = "synthetic-month-end";
const period = "2026-10";
const financeVersion = "pinned-s158-0.3.0";
const trialRunId = "prior-finance-trial";
const draftName = "finance-ledger-draft.json";
const priorObjectKey = `skill-trial-runs/${trialRunId}/${draftName}`;
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function load(packId: string, packVersion: string, versionId: string) {
  const path = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
  const pack = verifySkillStarterPack(JSON.parse(await readFile(path, "utf8")), { packId, packVersion });
  const [skill] = pack.skills;
  ok(skill);
  const markdown = skill.files.find(file => file.path === "SKILL.md");
  ok(markdown);
  return {
    versionId, stableName: skill.stableName, name: skill.name, content: Buffer.from(markdown.contentBase64, "base64").toString(),
    package: { skillId: skill.stableName, versionId, files: skill.files },
  };
}

const finance = await load("work-data-validation", "0.3.0", financeVersion);
const close = await load("work-month-end-close", "0.2.0", "pinned-s084-0.2.0");
const legacy = await load("work-month-end-close", "0.1.0", "pinned-s084-0.1.0");
async function execute(skill: typeof close, text: string) {
  const script = text.split("\n").slice(1, -1).join("\n");
  const run = await executeScript({
    script, timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(run.exitCode, 0, run.stderr);
  equal(run.files.length, 1);
  return { name: run.files[0]!.name, bytes: Buffer.from(run.files[0]!.contentBase64, "base64") };
}

function upload(dataset: "pbc" | "ledger", amountMinorUnits: string | null) {
  const bytes = Buffer.from(JSON.stringify({
    dataset, syntheticOnly: true, period, currency: "USD", rows: [{ key: ["A", "01"], amountMinorUnits }],
  }));
  const metadata = {
    versionId: dataset + "-version", artifactId: dataset + "-artifact",
    contentHash: versionContentHash([computeContentHash(bytes)]), sizeBytes: bytes.length,
  };
  return { metadata, bytes, ref: { versionId: metadata.versionId, sha256: metadata.contentHash } };
}

async function fixture(ledgerAmount: string | null) {
  const pbc = upload("pbc", "120");
  const ledger = upload("ledger", ledgerAmount);
  let canRead = true;
  let current = true;
  const sourceFromMemory = async (org: string, user: string, project: string, ref: { versionId: string; expectedSha256: string }) => {
    if (org !== orgId || user !== userId || project !== projectId || !canRead) throw Error("denied");
    const source = [pbc, ledger].find(value => value.ref.versionId === ref.versionId);
    if (!source || ref.expectedSha256 !== source.ref.sha256 || (!current && source === ledger)) throw Error("stale");
    return source;
  };
  const sources = { readCurrentBytes: sourceFromMemory };
  const sampleInput = JSON.stringify({ compatibility: "S158-finance-reconciliation-v1", projectId, pbc: pbc.ref, ledger: ledger.ref });
  const input = await prepareFinanceLedgerTrial(sources, actor, sampleInput);
  ok(input);
  const executed = await execute(finance, financeLedgerTrialScript(input));
  equal(executed.name, draftName);
  const draft = FinanceLedgerOutput.parse(JSON.parse(executed.bytes.toString()));
  let objectBytes = executed.bytes;
  const row: TrialRunRow = {
    id: trialRunId, actorId: userId, versionId: financeVersion, sampleInput, status: "succeeded", output: null,
    durationMs: 1, tokens: 0, failureCode: null, failureStderr: null, attempts: 1,
    artifacts: [{ name: draftName, mime: "application/json", sizeBytes: objectBytes.length, objectKey: priorObjectKey }],
  };
  const deps: Parameters<typeof prepareMonthEndCloseTrial>[0] = {
    sources,
    store: { findForActor: async (query) => query.orgId === orgId && query.actorId === userId && query.id === trialRunId ? row : null },
    runs: { readPinnedSkills: async (org, pins) => org === orgId && pins[0] === financeVersion ? [finance] : [] },
    objects: { get: async (key) => key === priorObjectKey ? objectBytes : null },
  };
  const request = {
    compatibility: "S084-finance-reconciliation-v1",
    projectId, reconciliation: { trialRunId, versionId: financeVersion, sha256: sha(objectBytes) },
  };
  return {
    deps, draft, request, withdraw: () => { canRead = false; }, rollover: () => { current = false; },
    corrupt: () => { objectBytes = Buffer.from(objectBytes); objectBytes[0] = 32; },
  };
}

test("source-bound pin preserves exact period and keeps the four controls open even on reconciliation pass", async () => {
  ok(isExactMonthEndCloseSourceCandidate(close));
  equal(isExactMonthEndCloseSourceCandidate(legacy), false);
  const { deps, draft, request } = await fixture("120");
  const input = await prepareMonthEndCloseTrial(deps, actor, JSON.stringify(request));
  ok(input);
  const result = await execute(close, monthEndCloseTrialScript(input));
  const output = BoundMonthEndCloseOutput.parse(JSON.parse(result.bytes.toString()));
  equal(result.name, "month-end-checklist-draft.json");
  equal(output.period, period);
  equal(output.financeEvidence.reconciliationStatus, "pass");
  equal(output.financeEvidence.exceptionCount, 0);
  deepStrictEqual(output.financeEvidence.receipt, request.reconciliation);
  deepStrictEqual(output.financeEvidence.underlyingSources, { pbc: draft.sources.pbc, ledger: draft.sources.ledger });
  equal(output.validation, "needs-evidence-or-resolution");
  equal(output.requiresHumanDecision, true);
  deepStrictEqual(output.checks.map(item => item.state), ["missing", "missing", "missing", "missing"]);
  if (process.env.WORK_STACK_S084_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S084_EVIDENCE,
      JSON.stringify({ subject: "0.2.0", output, artifactSha256: sha(result.bytes) }, null, 2) + "\n");
  }
});

test("mismatch and incomplete observations retain distinct reconciliation states", async () => {
  for (const [amount, status] of [["101", "fail"], [null, "unverifiable"]] as const) {
    const { deps, request } = await fixture(amount);
    const input = await prepareMonthEndCloseTrial(deps, actor, JSON.stringify(request));
    ok(input);
    const result = await execute(close, monthEndCloseTrialScript(input));
    const output = BoundMonthEndCloseOutput.parse(JSON.parse(result.bytes.toString()));
    equal(output.financeEvidence.reconciliationStatus, status);
    equal(output.financeEvidence.exceptionCount, 1);
  }
});

test("wrong actor, project, digest, revision or self-reported period fails closed", async () => {
  const { deps, request, rollover } = await fixture("120");
  const prepare = (actorArg: typeof actor, requestArg: unknown) => prepareMonthEndCloseTrial(deps, actorArg, JSON.stringify(requestArg));
  equal(await prepare({ ...actor, userId: "other-member" }, request), null);
  equal(await prepare(actor, { ...request, projectId: "other-project" }), null);
  equal(await prepare(actor, { ...request, reconciliation: { ...request.reconciliation, sha256: "0".repeat(64) } }), null);
  equal(await prepare(actor, { ...request, reconciliation: { ...request.reconciliation, versionId: "wrong-version" } }), null);
  equal(await prepare(actor, { ...request, period: "2026-11" }), null);
  rollover();
  equal(await prepare(actor, request), null);
});

test("it revalidates underlying authorization and detects corrupt stored bytes", async () => {
  const denied = await fixture("120");
  denied.withdraw();
  equal(await prepareMonthEndCloseTrial(denied.deps, actor, JSON.stringify(denied.request)), null);
  const corrupted = await fixture("120");
  corrupted.corrupt();
  equal(await prepareMonthEndCloseTrial(corrupted.deps, actor, JSON.stringify(corrupted.request)), null);
});

for (const [version, profile] of [["0.3.0", "bank"], ["0.4.0", "cutoff"], ["0.5.0", "subledger"], ["0.6.0", "journal"]] as const) {
test(`${version} worker executes exact scoped control sources, rejects withdrawal and result substitutions`, async () => {
  const selected = await load("work-month-end-close", version, `pinned-s084-${version}`);
  equal(bankMonthEndCloseProfile(selected), profile);
  equal(isExactBankMonthEndCloseCandidate(close), false);
  equal(isExactMonthEndCloseSourceCandidate(selected), false);
  const old = await fixture("120");
  const accountId = "synthetic-account";
  const bankFile = (artifactId: string, kind: string) => {
    const bytes = Buffer.from(JSON.stringify({
      syntheticOnly: true, kind, accountId, projectId, period, currency: "USD",
      adjustedBalanceMinor: "9007199254740993", unresolvedCount: 0, anchor: artifactId + "-L1",
    }));
    const versionId = artifactId + "-v1";
    const sha256 = versionContentHash([computeContentHash(bytes)]);
    return { ref: { artifactId, versionId, sha256 }, result: { bytes, metadata: { artifactId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
  };
  const bank = bankFile("bank", "bank-closing-summary");
  const ledger = bankFile("cash", "ledger-cash-summary");
  const cutoffBytes = Buffer.from(JSON.stringify({
    projectId, period, kind: "monthly-cutoff-observations", syntheticOnly: true,
    coverage: "complete-synthetic-sample", rows: [{ entryId: "cutoff", serviceDate: "2026-10-31", postingPeriod: period, anchor: "cutoff-L1" }],
  }));
  const cutoffHash = versionContentHash([computeContentHash(cutoffBytes)]);
  const cutoff = {
    ref: { artifactId: "cutoff", versionId: "cutoff-v1", sha256: cutoffHash },
    result: { bytes: cutoffBytes, metadata: { artifactId: "cutoff", versionId: "cutoff-v1", contentHash: cutoffHash, sizeBytes: cutoffBytes.length } },
  };
  const sourceFile = (artifactId: string, data: Record<string, unknown>) => {
    const bytes = Buffer.from(JSON.stringify({ projectId, period, syntheticOnly: true, ...data }));
    const versionId = artifactId + "-v1";
    const sha256 = versionContentHash([computeContentHash(bytes)]);
    return { ref: { artifactId, versionId, sha256 }, result: { bytes, metadata: { artifactId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
  };
  const controlGroup = "synthetic-control";
  const aggregate = { controlGroup, currency: "USD", rows: [{ accountRef: "a", totalMinor: "10", anchor: "source-L1" }] };
  const subledger = sourceFile("subledger", { ...aggregate, kind: "subledger-totals" });
  const generalLedger = sourceFile("general-ledger", { ...aggregate, kind: "general-ledger-control-totals" });
  const journal = sourceFile("journal", { kind: "monthly-journal-review-register", coverage: "complete-synthetic-sample", rows: [
    { entryId: "j1", preparerRef: "a", anchor: "entry-L1", review: { reviewerRef: "b", result: "no-issue-recorded", anchor: "review-L1" } },
  ] });
  const sourcesForProfile = { bank, cutoff, subledger, journal };
  const hasCutoff = profile !== "bank";
  const hasSubledger = profile === "subledger" || profile === "journal";
  let withdraw = false;
  let revokeAfterRun = false;
  let forge = false;
  let sandboxRuns = 0;
  const sources = { readCurrentBytes: async (...args: Parameters<typeof old.deps.sources.readCurrentBytes>) => {
    const [org, user, project, ref] = args;
    const file = [bank, ledger, cutoff, subledger, generalLedger, journal].find(value => value.ref.versionId === ref.versionId);
    if (!file) return old.deps.sources.readCurrentBytes(...args);
    if (org !== orgId || user !== userId || project !== projectId || ref.expectedSha256 !== file.ref.sha256 ||
        (withdraw && file === sourcesForProfile[profile])) throw Error("denied");
    return file.result;
  } };
  const request = {
    ...old.request, compatibility: `S084-finance-with-${profile}-v1`,
    bankControl: { accountId, bank: bank.ref, ledger: ledger.ref },
    ...(hasCutoff ? { cutoff: cutoff.ref } : {}),
    ...(hasSubledger ? { subledgerControl: { controlGroup, subledger: subledger.ref, generalLedger: generalLedger.ref } } : {}),
    ...(profile === "journal" ? { journal: journal.ref } : {}),
  };
  const sampleInput = JSON.stringify(request);
  const policy = { resolveProject: async () => projectId };
  const prepared = await prepareBankMonthEndCloseTrial({ ...old.deps, sources }, policy, actor, sampleInput, profile);
  ok(prepared);
  equal(await prepareBankMonthEndCloseTrial({ ...old.deps, sources }, undefined, actor, sampleInput, profile), null);
  const saved: { key: string; bytes: Uint8Array }[] = [];
  const failures: string[] = [];
  const deps = {
    projectSources: sources, syntheticTrialProject: policy,
    runs: { readPinnedSkills: async (org: string, versions: readonly string[]) =>
      versions[0] === selected.versionId ? [selected] : old.deps.runs.readPinnedSkills(toOrgId(org), versions) },
    store: { ...old.deps.store, claimQueued: async () => [{ id: "current-trial", actorId: userId, versionId: selected.versionId, sampleInput }],
      succeed: async () => undefined, fail: async ({ code }: { code: string }) => failures.push(code) },
    objects: { ...old.deps.objects, putOnce: async (key: string, bytes: Uint8Array) => saved.push({ key, bytes }) },
    model: { complete: async () => { throw Error("unexpected model fallback"); } },
    sandbox: { run: async (call: Parameters<typeof executeScript>[0]) => {
      sandboxRuns++;
      const result = await executeScript(call);
      if (revokeAfterRun) withdraw = true;
      if (!forge) return result;
      const file = result.files[0]!;
      const output = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
      output.checks[1].state = hasSubledger ? "missing" : "evidence-ready";
      const forged = Buffer.from(JSON.stringify(output));
      return { ...result, files: [{ name: file.name, contentBase64: forged.toString("base64"), sizeBytes: forged.length }] };
    } },
    modelProvider: "test", modelId: "off", log: () => undefined,
  } as unknown as ExecuteTrialRunDeps;
  await executeQueuedTrialRuns(deps, { orgId });
  equal(sandboxRuns, 1);
  equal(saved.length, 1);
  equal(saved[0]!.key, "skill-trial-runs/current-trial/month-end-checklist-draft.json");
  const bytes = Buffer.from(saved[0]!.bytes);
  const outputSchema = {
    bank: BankMonthEndCloseOutput, cutoff: CutoffMonthEndCloseOutput, subledger: SubledgerMonthEndCloseOutput, journal: JournalMonthEndCloseOutput,
  };
  const output = outputSchema[profile].parse(JSON.parse(bytes.toString()));
  deepStrictEqual(output.checks.map(item => item.state), [
    "evidence-ready", hasSubledger ? "evidence-ready" : "missing", hasCutoff ? "evidence-ready" : "missing",
    profile === "journal" ? "evidence-ready" : "missing",
  ]);
  if (profile === "cutoff") equal(CutoffMonthEndCloseOutput.parse(output).cutoffEvidence?.findings[0]?.anchor, "cutoff-L1");
  if (profile === "journal") {
    equal(JournalMonthEndCloseOutput.parse(output).journalEvidence?.findings[0]?.reviewAnchor, "review-L1");
    equal(output.validation, "ready-for-human-review");
    const trial = "current-trial";
    const key = saved[0]!.key;
    let stored = bytes;
    const readbackDeps = {
      sources,
      store: { findForActor: async (query: Parameters<typeof old.deps.store.findForActor>[0]) => {
        if (query.id !== trial) return old.deps.store.findForActor(query);
        if (query.orgId !== orgId || query.actorId !== userId) return null;
        return {
          id: trial, actorId: userId, versionId: selected.versionId, sampleInput, status: "succeeded",
          output: null, durationMs: 1, tokens: 0, failureCode: null, failureStderr: null, attempts: 1,
          artifacts: [{ name: "month-end-checklist-draft.json", mime: "application/json", sizeBytes: stored.length, objectKey: key }],
        } satisfies TrialRunRow;
      } },
      runs: deps.runs,
      objects: { get: async (requested: string) => requested === key ? stored : old.deps.objects.get(requested) },
    };
    const receipt = { trialRunId: trial, versionId: selected.versionId, expectedSha256: sha(stored) };
    const member = { ...actor, projectId };
    type ControllerDeps = ConstructorParameters<typeof SkillTrialRunController>;
    const controller = new SkillTrialRunController(
      readbackDeps.runs as ControllerDeps[0], {} as ControllerDeps[1], readbackDeps.store as ControllerDeps[2],
      {} as ControllerDeps[3], {} as ControllerDeps[4], sources, readbackDeps.objects as ControllerDeps[6], policy,
    );
    const response = await controller.getTrialRun(actor, trial);
    ok(response.trialRun);
    deepStrictEqual(JSON.parse(response.trialRun.output), output);
    await rejects(controller.getTrialRun({ ...actor, userId: "other" }, trial), { status: 404 });
    deepStrictEqual((await readCurrentMonthEndCloseDraft(readbackDeps, policy, member, receipt))?.draft, output);
    equal(await readCurrentMonthEndCloseDraft(readbackDeps, policy, { ...member, userId: "other" }, receipt), null);
    equal(await readCurrentMonthEndCloseDraft(readbackDeps, policy, { ...member, projectId: "other" }, receipt), null);
    equal(await readCurrentMonthEndCloseDraft(readbackDeps, policy, member, { ...receipt, expectedSha256: "0".repeat(64) }), null);

    const incorrect = JournalMonthEndCloseOutput.parse(output);
    incorrect.checks[0]!.state = "unknown";
    stored = Buffer.from(JSON.stringify(incorrect));
    equal(await readCurrentMonthEndCloseDraft(readbackDeps, policy, member, { ...receipt, expectedSha256: sha(stored) }), null);
    stored = bytes;
    withdraw = true;
    await rejects(controller.getTrialRun(actor, trial), { status: 404 });
    equal(await readCurrentMonthEndCloseDraft(readbackDeps, policy, member, receipt), null);
    withdraw = false;

  }
  equal(output.requiresHumanDecision, true);
  ok(matchesBankMonthEndCloseOutput(prepared, [{ name: "month-end-checklist-draft.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") }]));

  saved.length = 0;
  forge = true;
  await executeQueuedTrialRuns(deps, { orgId });
  equal(saved.length, 0);
  deepStrictEqual(failures, ["SCRIPT_FAILED_AFTER_RETRIES"]);
  forge = false;
  revokeAfterRun = true;
  await executeQueuedTrialRuns(deps, { orgId });
  equal(saved.length, 0);
  deepStrictEqual(failures, ["SCRIPT_FAILED_AFTER_RETRIES", "DEPENDENCY_UNAVAILABLE"]);
});
}
