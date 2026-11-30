import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundMonthEndCloseOutput } from "@repo/contracts/month-end-close-candidate";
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
