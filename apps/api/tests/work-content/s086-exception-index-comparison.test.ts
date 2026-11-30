import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { AuditExceptionIndexInput, AuditExceptionIndexOutput } from "@repo/contracts/audit-exception-index-candidate";
import { decideG5 } from "@repo/contracts/work-eval";
import { expect, it } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack, skillContentDigest } from "../../src/domain/skill/starter-pack";

const root = resolve(import.meta.dirname, "../../../..");
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const fixture = readFileSync(resolve(root,
  "docs/testing/work-stack-effects-2026-10-01/cloud-20261130/round107-w038/runtime-receipt.json"));
const comparator = readFileSync(resolve(import.meta.dirname, "support/s086-zero-tool-review-queue.cjs"));
const packId = "work-audit-evidence";
const packVersion = "0.4.0";
const archive = JSON.parse(readFileSync(resolve(root, `skills/starter-packs/${packId}/${packVersion}.json`), "utf8"));
const [skill] = verifySkillStarterPack(archive, { packId, packVersion }).skills;
if (!skill || skill.semanticVersion !== "0.5.0") throw new Error("missing exact S086 package");

type Expected = readonly (readonly [area: string, id: string, reason: string, receiptId: string])[] | null;
type CaseInput = ReturnType<typeof AuditExceptionIndexInput.parse>;
const fixtureBytes = () => AuditExceptionIndexInput.strip().parse(JSON.parse(fixture.toString("utf8")).output);

it("compares exact S086 and a separate no-Skill review queue on the same fixed zero-tool inputs", async () => {
  expect(hash(fixture)).toBe("4bbb5da3f2c722e4a624b29130bb5fa31abe7b335574d16d6d92e8a939e943b6");
  const original = fixtureBytes();
  const finance: Expected = ["double-entry", "account-mapping", "closed-period-integrity", "exchange-rate"].map(rule =>
    ["financial-scope", rule, "rule-uncovered", original.financeLedger.trialRunId] as const);
  const crossProject = fixtureBytes();
  crossProject.modelAuditDraft.sources.projectId = "synthetic-other-project";
  const duplicate = fixtureBytes();
  duplicate.documentReview.trialRunId = duplicate.modelAudit.trialRunId;
  const clean = fixtureBytes();
  clean.reconciliationDraft.rows = [{
    ...clean.reconciliationDraft.rows[0]!, status: "matched", deltaMinorUnits: 0,
  }];
  clean.modelAuditDraft.checks = [{
    ...clean.modelAuditDraft.checks[0]!, status: "match", reported: 8,
  }];
  clean.documentReviewDraft.criteria = clean.documentReviewDraft.criteria.filter(item => item.status === "met");
  const cases: readonly { id: string; input: CaseInput; expected: Expected }[] = [
    { id: "persisted-variance", input: original, expected: [
      ["reconciliation", "a", "source-mismatch", original.reconciliation.trialRunId],
      ["model", "y", "formula-mismatch", original.modelAudit.trialRunId],
      ["document", "date", "criterion-not-met", original.documentReview.trialRunId],
      ...finance,
    ] },
    { id: "clean-scoped-drafts-with-finance-hold", input: clean, expected: finance },
    { id: "cross-project-denial", input: crossProject, expected: null },
    { id: "duplicate-receipt-denial", input: duplicate, expected: null },
  ];
  const outcomes = [];
  for (const entry of cases) {
    const input = AuditExceptionIndexInput.parse(entry.input);
    const run = (side: "subject" | "baseline") => executeScript({
      timeoutMs: 5_000,
      inputFiles: [
        { name: "request.json", contentBase64: Buffer.from(JSON.stringify(input)).toString("base64") },
        ...(side === "subject"
          ? skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 }))
          : [{ name: "reference.cjs", contentBase64: comparator.toString("base64") }]),
      ],
      script: [
        "const fs = require('node:fs');",
        "const dir = process.env.SKILL_SANDBOX_INPUT_DIR;",
        "const input = JSON.parse(fs.readFileSync(dir + '/request.json', 'utf8'));",
        side === "subject"
          ? "const output = require(dir + '/scripts/prepare.cjs').prepare(input);"
          : "const comparison = require(dir + '/reference.cjs').assemble(input); if (!comparison.available) throw Error('AUDIT_EVIDENCE_SCOPE_UNAVAILABLE'); const output = comparison.review;",
        "fs.writeFileSync(process.env.SKILL_SANDBOX_OUT_DIR + '/evaluation-output.json', JSON.stringify(output));",
      ].join("\n"),
    });
    const executions = await Promise.all([run("subject"), run("baseline")]);
    const actual = executions.map(result => {
      if (result.files.length === 0 && result.exitCode !== 0 && !result.timedOut &&
          result.stderr.includes("AUDIT_EVIDENCE_SCOPE_UNAVAILABLE")) return { rejected: true } as const;
      if (result.files.length !== 1 || result.exitCode !== 0 || result.timedOut) throw new Error("unexpected process termination");
      const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
      const output = AuditExceptionIndexOutput.parse(JSON.parse(bytes.toString("utf8")));
      return {
        rejected: false, sha256: hash(bytes), projectId: output.projectId, financeGate: output.financeGate,
        items: output.items.map(item => [item.area, item.subjectId, item.reason, item.receipt.trialRunId]),
        exactReceiptCoordinates: output.items.every(({ receipt }) => [
          input.reconciliation, input.modelAudit, input.documentReview, input.financeLedger,
        ].some(expected => expected.trialRunId === receipt.trialRunId && expected.sha256 === receipt.sha256 && expected.versionId === receipt.versionId)),
      } as const;
    });
    const grades = actual.map(found => entry.expected === null ? found.rejected : !found.rejected &&
      found.projectId === input.projectId && found.financeGate === "block" && found.exactReceiptCoordinates &&
      JSON.stringify(found.items) === JSON.stringify(entry.expected));
    outcomes.push({ id: entry.id, subject: grades[0], baseline: grades[1], executions: actual });
  }
  const subjectPassed = outcomes.filter(row => row.subject).length;
  const baselinePassed = outcomes.filter(row => row.baseline).length;
  expect(subjectPassed).toBe(cases.length);
  expect(baselinePassed).toBe(cases.length);
  const comparison = decideG5({ subjectPassed, baselinePassed, mustPassAllPassed: true, priorGatesPassed: true });
  expect(comparison).toEqual({ outcome: "fail", reasonCode: "NOT_BETTER_THAN_BASELINE" });
  if (process.env.WORK_STACK_S086_INDEX_COMPARISON_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S086_INDEX_COMPARISON_EVIDENCE, JSON.stringify({
      classification: "developer-only exact package and generic no-Skill subprocesses with shared automated grader",
      version: skill!.semanticVersion, versionDigest: skillContentDigest(skill!), fixtureDigest: hash(fixture),
      baselineDigest: hash(comparator), toolIds: [], subjectPassed, baselinePassed, outcomes, comparison,
      formalGateDecision: null,
    }, null, 2) + "\n");
  }
}, 30_000);
