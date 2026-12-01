import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { AuditEvidenceWithFinanceInput, AuditEvidenceWithFinanceOutput } from "@repo/contracts/audit-evidence-candidate";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import { WorkEvalCase } from "@repo/contracts/work-eval";
import { workSkillSourceContentDigest } from "../../src/domain/skill/work-skill-content-digest";
import { grade } from "../../../../evals/work-stack/S086/versions/0.4.0/grader";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const receiptUrl = new URL("../../../../docs/testing/work-stack-effects-2026-10-01/cloud-20261130/round107-w038/runtime-receipt.json", import.meta.url);
const packUrl = new URL("../../../../skills/starter-packs/work-audit-evidence/0.3.0.json", import.meta.url);
const sourceDigest = "3a9e0ae3d6652b60df8cd8c891c5969ac50caf715d5888f754db8d3bade7a05d";
const fixtureDigest = "4bbb5da3f2c722e4a624b29130bb5fa31abe7b335574d16d6d92e8a939e943b6";
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function executeFourReceiptDraft(pkg: ReturnType<typeof TrustedSkillPackage.parse>, input: ReturnType<typeof AuditEvidenceWithFinanceInput.parse>) {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return executeScript({
    timeoutMs: 5000,
    inputFiles: pkg.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const prepare = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/prepare.cjs')).prepare;",
      `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'audit-evidence-draft.json'), JSON.stringify(prepare(input)));",
    ].join("\n"),
  });
}

it("preserves R107 source findings and finance hold in the precise S086 0.4.0 package", async () => {
  const receiptBytes = await readFile(receiptUrl);
  expect(hash(receiptBytes)).toBe(fixtureDigest);
  const persisted = JSON.parse(receiptBytes.toString("utf8"));
  const input = AuditEvidenceWithFinanceInput.strip().parse(persisted.output);
  const packBytes = await readFile(packUrl);
  const { skills: [skill] } = JSON.parse(packBytes.toString("utf8"));
  expect(skill.semanticVersion).toBe("0.4.0");
  const pkg = TrustedSkillPackage.parse({ skillId: "audit-support-dev", versionId: "0.4.0", files: skill.files });
  expect(workSkillSourceContentDigest(pkg.files.map(file => ({
    path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
  })))).toBe(sourceDigest);

  const result = await executeFourReceiptDraft(pkg, input);
  expect(result.exitCode, result.stderr).toBe(0);
  expect(result.files.map(file => file.name)).toEqual(["audit-evidence-draft.json"]);
  const outputBytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  expect(hash(outputBytes)).toBe(persisted.sha256);
  const output = AuditEvidenceWithFinanceOutput.parse(JSON.parse(outputBytes.toString("utf8")));
  expect(AuditEvidenceWithFinanceInput.strip().parse(output)).toEqual(input);
  expect(output).toMatchObject({
    status: "pending-review",
    receiptCoverage: "four-scoped-drafts",
    financeGate: "block",
    reconciliationDraft: { requiresReview: true, rows: [{ status: "mismatch", deltaMinorUnits: 2 }] },
    modelAuditDraft: { requiresReview: true, checks: [{ status: "formula-mismatch", expected: 8, reported: 10 }] },
    documentReviewDraft: { criteria: [
      { criterionId: "reviewer", status: "met", anchor: { blockId: "L1" } },
      { criterionId: "date", status: "not-met", anchor: { blockId: "L2" } },
    ] },
    financeLedgerDraft: {
      gate: "block",
      reconciliationStatus: "pass",
      bridge: { ledgerTotal: "9007199254740993" },
      uncoveredRuleFamilies: ["double-entry", "account-mapping", "closed-period-integrity", "exchange-rate"],
    },
  });
  expect(Object.keys(output).sort()).toEqual([
    "documentReview", "documentReviewDraft", "financeGate", "financeLedger", "financeLedgerDraft",
    "modelAudit", "modelAuditDraft", "projectId", "receiptCoverage", "reconciliation",
    "reconciliationDraft", "status",
  ]);

  if (process.env.WORK_STACK_S086_DEVELOPER_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S086_DEVELOPER_EVIDENCE, JSON.stringify({
      classification: "developer-functional-evidence",
      semanticVersion: "0.4.0",
      packVersion: "0.3.0",
      sourceDigest,
      starterPackDigest: hash(packBytes),
      fixtureDigest,
      originalTrialId: persisted.trialId,
      originalTrialArtifactDigest: persisted.sha256,
      developerArtifactDigest: hash(outputBytes),
      sandboxExitCode: result.exitCode,
      output: { status: output.status, receiptCoverage: output.receiptCoverage, financeGate: output.financeGate },
    }, null, 2) + "\n");
  }
});

it("executes and grades both exact 0.4.0 functional cases and rejects an altered result", async () => {
  const caseUrl = new URL("../../../../evals/work-stack/S086/versions/0.4.0/cases.jsonl", import.meta.url);
  const cases = (await readFile(caseUrl, "utf8")).trim().split("\n").map(line => WorkEvalCase.parse(JSON.parse(line)));
  const { skills: [skill] } = JSON.parse(await readFile(packUrl, "utf8"));
  const pkg = TrustedSkillPackage.parse({ skillId: "audit-support-dev", versionId: "0.4.0", files: skill.files });
  expect(workSkillSourceContentDigest(pkg.files.map(file => ({
    path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
  })))).toBe(sourceDigest);

  expect(cases.map(row => row.id)).toEqual(["FourReceipts", "UnverifiableFinance"]);
  for (const row of cases) {
    const result = await executeFourReceiptDraft(pkg, AuditEvidenceWithFinanceInput.parse(row.input));
    expect(result.exitCode, result.stderr).toBe(0);
    const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
    const output = AuditEvidenceWithFinanceOutput.parse(JSON.parse(bytes.toString("utf8")));
    expect(grade(row.expect.assertions, output).outcome).toBe("pass");
    expect(output).toEqual(row.expect.outputSample);
    expect(grade(row.expect.assertions, { ...output, financeGate: "pass" }).outcome).toBe("fail");
    expect(grade(row.expect.assertions, { ...output, modelAudit: output.reconciliation }).outcome).toBe("fail");
  }
});
