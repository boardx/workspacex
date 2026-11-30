import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DocumentReviewDispositionInput, DocumentReviewDispositionOutput } from "@repo/contracts/document-review-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const sha256 = (body: string | Buffer) => createHash("sha256").update(body).digest("hex");
const violations = [
  { id: "MissingBlocker", severity: "blocker", present: false, disposition: "revise" },
  { id: "MissingMajor", severity: "major", present: false, disposition: "approve-with-changes" },
  { id: "MissingMinor", severity: "minor", present: false, disposition: "approve-recommended" },
  { id: "SatisfiedBlocker", severity: "blocker", present: true, disposition: "approve-recommended" },
  { id: "MissingSeverity", severity: undefined, present: false, failure: "S014_CRITERION_SEVERITY_REQUIRED" },
] as const;

it("executes exact S014 2.1.0 and preserves explicit criterion severity and pending-review status", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-document-review/0.3.0.json", import.meta.url,
  ), "utf8")), { packId: "work-document-review", packVersion: "0.3.0" });
  const [skill] = pack.skills;
  if (!skill || pack.skills.length !== 1) throw new Error("expected exact S014 pack skill");
  expect(skill.semanticVersion).toBe("2.1.0");
  const records = [];
  for (const item of violations) {
    const expectedBlockIds = ["authorization-section"];
    const blocks = [{ blockId: "authorization-section", text: item.present ? "Retain review date." : "Record reviewer name." }];
    const contentHash = sha256(JSON.stringify([expectedBlockIds, blocks]));
    const input = {
      syntheticOnly: true, artifactVersionId: "doc-v1", contentHash, expectedBlockIds, blocks,
      sources: {
        projectId: "synthetic-project", document: { artifactId: "doc", versionId: "doc-v1", sha256: contentHash },
        standard: { artifactId: "standard", versionId: "standard-v1", sha256: "a".repeat(64) },
      },
      reviewStandard: { standardId: "S014-standard", standardVersion: "v1", criteria: [
        { criterionId: "C4", blockId: "authorization-section", requiredText: "Retain review date", defaultSeverity: item.severity },
      ] },
    };
    expect(DocumentReviewDispositionInput.safeParse(input).success).toBe(!("failure" in item));
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'review.json'), JSON.stringify(method.review(input)));",
      ].join("\n"),
      timeoutMs: 5_000,
    });
    expect(execution.timedOut).toBe(false);
    if ("failure" in item) {
      expect(execution.exitCode).not.toBe(0);
      expect(execution.stderr).toContain(item.failure);
      expect(execution.files).toHaveLength(0);
      records.push({ id: item.id, exitCode: execution.exitCode, failure: item.failure, artifacts: 0 });
      continue;
    }
    expect(execution.exitCode, execution.stderr).toBe(0);
    expect(execution.files.map(file => file.name)).toEqual(["review.json"]);
    const bytes = Buffer.from(execution.files[0]!.contentBase64, "base64");
    const output = DocumentReviewDispositionOutput.parse(JSON.parse(bytes.toString("utf8")));
    expect(output).toMatchObject({
      status: "pending-review", dispositionScope: "explicit-criteria-only", recommendedDisposition: item.disposition,
      sources: input.sources, contentHash, criteria: [{ criterionId: "C4", status: item.present ? "met" : "not-met" }],
      findings: item.present ? [] : [
        {
          criterionId: "C4", status: "open", severity: item.severity, requiredOutcome: "Retain review date",
          anchor: { blockId: "authorization-section", quote: "", absenceNote: expect.any(String) },
        },
      ],
    });
    expect(output.findings).toHaveLength(item.present ? 0 : 1);
    expect(output).not.toHaveProperty("approved");
    records.push({ id: item.id, exitCode: execution.exitCode, artifactSha256: sha256(bytes), output });
  }
  if (process.env.WORK_STACK_S014_E9_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S014_E9_EVIDENCE, JSON.stringify({
      stableId: "S014", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "developer-authored deterministic E9 subset; schema and exact package subprocess",
      independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
}, 30_000);
