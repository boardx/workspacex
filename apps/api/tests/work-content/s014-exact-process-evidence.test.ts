import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { BoundDocumentReviewInput, BoundDocumentReviewOutput } from "@repo/contracts/document-review-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

it("runs the exact S014 source-bound package at its coverage and anchor boundaries", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-document-review/0.2.0.json", import.meta.url,
  ), "utf8")), { packId: "work-document-review", packVersion: "0.2.0" });
  const [skill] = pack.skills;
  if (!skill || pack.skills.length !== 1) throw new Error("expected exact S014 starter skill");
  expect(skill.semanticVersion).toBe("2.0.0");
  const expectedBlockIds = Array.from({ length: 20 }, (_, index) => `block-${index}`);
  const cases = [
    { id: "threshold-95-with-missing-irrelevant-block", parsed: 19, criterionBlock: "block-0" },
    { id: "below-threshold", parsed: 18, criterionBlock: "block-0", failure: "S014_PARSE_INSUFFICIENT" },
    { id: "threshold-95-with-missing-required-anchor", parsed: 19, criterionBlock: "block-19", failure: "S014_PARSE_INSUFFICIENT" },
    { id: "document-digest-mismatch", parsed: 20, criterionBlock: "block-0", failure: "S014_TARGET_DIGEST_MISMATCH" },
  ];
  const records = [];
  for (const item of cases) {
    const blocks = expectedBlockIds.slice(0, item.parsed).map(blockId => ({ blockId, text: "The reviewer signs." }));
    const digest = sha256(JSON.stringify([expectedBlockIds, blocks]));
    const input = BoundDocumentReviewInput.parse({
      syntheticOnly: true,
      artifactVersionId: "synthetic-document-v2",
      contentHash: item.id === "document-digest-mismatch" ? "0".repeat(64) : digest,
      expectedBlockIds,
      blocks,
      reviewStandard: { standardId: "synthetic-standard", standardVersion: "v3", criteria: [
        { criterionId: "signature", blockId: item.criterionBlock, requiredText: "reviewer signs" },
        { criterionId: "date", blockId: item.criterionBlock, requiredText: "review date" },
      ] },
      sources: {
        projectId: "synthetic-project", document: { artifactId: "doc", versionId: "synthetic-document-v2", sha256: digest },
        standard: { artifactId: "standard", versionId: "v3", sha256: "a".repeat(64) },
      },
    });
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
        `const request = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'review.json'), JSON.stringify(method.review(request)));",
      ].join("\n"),
      timeoutMs: 5_000,
    });
    expect(execution.timedOut).toBe(false);
    if (item.failure) {
      expect(execution.exitCode).not.toBe(0);
      expect(execution.stderr).toContain(item.failure);
      expect(execution.files).toHaveLength(0);
      records.push({ id: item.id, exitCode: execution.exitCode, failure: item.failure, artifacts: 0 });
    } else {
      expect(execution.exitCode, execution.stderr).toBe(0);
      expect(execution.files.map(file => file.name)).toEqual(["review.json"]);
      const bytes = Buffer.from(execution.files[0]!.contentBase64, "base64");
      const output = BoundDocumentReviewOutput.parse(JSON.parse(bytes.toString("utf8")));
      expect(output).toMatchObject({
        sources: input.sources, status: "pending-review", parseCoverage: 0.95, notReviewed: ["block-19"],
        criteria: [
          { criterionId: "signature", status: "met", anchor: { blockId: "block-0", quote: "reviewer signs" } },
          { criterionId: "date", status: "not-met", anchor: { blockId: "block-0", quote: "" } },
        ],
      });
      records.push({ id: item.id, exitCode: execution.exitCode, artifactSha256: sha256(bytes), output });
    }
  }
  if (process.env.WORK_STACK_S014_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S014_DEV_EVIDENCE, JSON.stringify({
      stableId: "S014", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "developer-authored deterministic L2 execution; source authorization verified separately",
      independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
}, 30_000);
