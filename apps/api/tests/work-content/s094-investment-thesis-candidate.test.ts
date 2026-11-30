import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { InvestmentThesisCandidateInput, InvestmentThesisCandidateOutput } from "@repo/contracts/investment-thesis-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const sample = {
  compatibility: "S094-synthetic-thesis-evidence-v1", syntheticOnly: true, mode: "review-hypothesis-evidence",
  overlay: "en-US", asOf: "2026-11-30", evidenceValidFrom: "2026-11-01",
  hypotheses: [{ id: "renewals", statement: "Renewal rate remains stable" }, { id: "adoption", statement: "Adoption expands" }],
  evidence: [
    { id: "renewal-up", hypothesisId: "renewals", sourceRef: "panel-a", date: "2026-11-01", relation: "supports" },
    { id: "renewal-down", hypothesisId: "renewals", sourceRef: "panel-b", date: "2026-11-30", relation: "contradicts" },
    { id: "old-adoption", hypothesisId: "adoption", sourceRef: "old-panel", date: "2026-10-30", relation: "supports" },
    { id: "inconclusive", hypothesisId: "adoption", sourceRef: "limited-panel", date: "2026-11-21", relation: "inconclusive" },
  ],
};

it("keeps conflicting and stale thesis evidence explicit and stops malformed worksheets", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-investment-thesis/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-investment-thesis", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S094 candidate");
  expect(skill.semanticVersion).toBe("0.1.0");
  expect(InvestmentThesisCandidateInput.safeParse(sample).success).toBe(true);
  const [support, contrary] = sample.evidence;
  const cases = [
    { id: "conflict-and-stale", input: sample, expected: { status: "draft-review-required", evidence: sample.evidence, hypotheses: [
      { id: "renewals", state: "conflicting", supporting: ["renewal-up"], contradicting: ["renewal-down"] },
      { id: "adoption", state: "insufficient-evidence", stale: ["old-adoption"], inconclusive: ["inconclusive"] },
    ] } },
    { id: "support-only", input: { ...sample, evidence: [support] }, expected: { hypotheses: [
      { id: "renewals", state: "supporting-evidence-only" }, { id: "adoption", state: "insufficient-evidence" },
    ] } },
    { id: "contradiction-only", input: { ...sample, evidence: [contrary] }, expected: { hypotheses: [
      { id: "renewals", state: "contradictory-evidence-only" }, { id: "adoption", state: "insufficient-evidence" },
    ] } },
    ...([
      ["future-evidence", { ...sample, evidence: [{ ...support, date: "2026-12-01" }] }],
      ["wrong-overlay", { ...sample, overlay: "fr-FR" }],
      ["orphan-evidence", { ...sample, evidence: [{ ...support, hypothesisId: "unknown" }] }],
      ["duplicate-evidence", { ...sample, evidence: [support, support] }],
    ] as const).map(([id, input]) => ({ id, input, expected: { ok: false, error: "S094_INPUT_INVALID" } })),
  ];

  const records = [];
  for (const { id, input, expected } of cases) {
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'thesis.json'), JSON.stringify(review(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const raw = execution.files.find(file => file.name === "thesis.json");
    if (!raw) throw new Error("missing thesis worksheet");
    const output = InvestmentThesisCandidateOutput.parse(JSON.parse(Buffer.from(raw.contentBase64, "base64").toString("utf8")));
    expect(output, id).toMatchObject(expected);
    if (output.ok) expect(output.status).toBe("draft-review-required");
    records.push({ id, exitCode: execution.exitCode, output });
  }
  if (process.env.WORK_STACK_S094_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S094_DEV_EVIDENCE, JSON.stringify({
      stableId: "S094", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "local synthetic hypothesis evidence worksheet", independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
});
