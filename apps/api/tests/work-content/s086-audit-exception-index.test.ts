import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { AuditExceptionIndexInput, AuditExceptionIndexOutput } from "@repo/contracts/audit-exception-index-candidate";
import { expect, it } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack, skillContentDigest } from "../../src/domain/skill/starter-pack";

const root = resolve(import.meta.dirname, "../../../..");
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const source = readFileSync(resolve(root,
  "docs/testing/work-stack-effects-2026-10-01/cloud-20261130/round107-w038/runtime-receipt.json"));
const archive = JSON.parse(readFileSync(resolve(root, "skills/starter-packs/work-audit-evidence/0.4.0.json"), "utf8"));
const pack = verifySkillStarterPack(archive, { packId: "work-audit-evidence", packVersion: "0.4.0" });
const [skill] = pack.skills;
if (!skill || skill.semanticVersion !== "0.5.0") throw new Error("S086 0.5.0 is unavailable");
const fixtureDigest = "4bbb5da3f2c722e4a624b29130bb5fa31abe7b335574d16d6d92e8a939e943b6";

function execute(input: unknown) {
  return executeScript({
    timeoutMs: 5000,
    inputFiles: [
      ...skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      { name: "request.json", contentBase64: Buffer.from(JSON.stringify(input)).toString("base64") },
    ],
    script: [
      "const fs = require('node:fs');",
      "const dir = process.env.SKILL_SANDBOX_INPUT_DIR;",
      "const input = JSON.parse(fs.readFileSync(dir + '/request.json', 'utf8'));",
      "const result = require(dir + '/scripts/prepare.cjs').prepare(input);",
      "fs.writeFileSync(process.env.SKILL_SANDBOX_OUT_DIR + '/exception-index.json', JSON.stringify(result));",
    ].join("\n"),
  });
}

it("produces a receipt-scoped audit exception index from the actual persisted W038 fixture", async () => {
  expect(hash(source)).toBe(fixtureDigest);
  const input = AuditExceptionIndexInput.strip().parse(JSON.parse(source.toString("utf8")).output);
  const result = await execute(input);
  expect(result.exitCode, result.stderr).toBe(0);
  expect(result.files.map(file => file.name)).toEqual(["exception-index.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = AuditExceptionIndexOutput.parse(JSON.parse(bytes.toString("utf8")));
  expect(output).toEqual({
    projectId: input.projectId, status: "pending-review", financeGate: "block",
    items: [
      { area: "reconciliation", subjectId: "a", reason: "source-mismatch", receipt: input.reconciliation },
      { area: "model", subjectId: "y", reason: "formula-mismatch", receipt: input.modelAudit },
      { area: "document", subjectId: "date", reason: "criterion-not-met", receipt: input.documentReview },
      ...["double-entry", "account-mapping", "closed-period-integrity", "exchange-rate"].map(subjectId =>
        ({ area: "financial-scope", subjectId, reason: "rule-uncovered", receipt: input.financeLedger })),
    ],
  });
  expect(bytes.toString("utf8")).not.toContain("reviewer must sign");
  if (process.env.WORK_STACK_S086_INDEX_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S086_INDEX_EVIDENCE, JSON.stringify({
      version: skill!.semanticVersion, digest: skillContentDigest(skill!), fixtureDigest, outputSha256: hash(bytes),
      exitCode: result.exitCode, output, scope: "offline developer process over authentic persisted synthetic receipt",
      formalQualification: null,
    }, null, 2) + "\n");
  }
});

it.each(["cross-project", "duplicate-trial"] as const)("rejects %s inputs without generating an index", async invalid => {
  const input = AuditExceptionIndexInput.strip().parse(JSON.parse(source.toString("utf8")).output);
  if (invalid === "cross-project") input.documentReviewDraft.sources.projectId = "other-synthetic-project";
  else input.modelAudit.trialRunId = input.reconciliation.trialRunId;
  expect(AuditExceptionIndexInput.safeParse(input).success).toBe(true);
  const result = await execute(input);
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("AUDIT_EVIDENCE_SCOPE_UNAVAILABLE");
  expect(result.files).toEqual([]);
});
