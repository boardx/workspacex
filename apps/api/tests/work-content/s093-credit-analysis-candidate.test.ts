import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { CreditAnalysisCandidateInput, CreditAnalysisCandidateOutput } from "@repo/contracts/credit-analysis-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const basis = { currency: "USD", month: "2026-10" };
const sample = {
  compatibility: "S093-synthetic-debt-coverage-v1", syntheticOnly: true, mode: "debt-service-coverage", overlay: "en-US",
  basis,
  cashAvailable: { ...basis, amountMinor: 150_000, sourceRef: "cash-note" },
  principalDue: { ...basis, amountMinor: 90_000, sourceRef: "principal-note" },
  interestDue: { ...basis, amountMinor: 10_000, sourceRef: "interest-note" },
};

it("runs the exact synthetic worksheet and preserves unknowns, mismatches, zero and cash shortfall", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-credit-analysis/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-credit-analysis", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S093 candidate");
  expect(skill.semanticVersion).toBe("0.1.0");
  expect(CreditAnalysisCandidateInput.safeParse(sample).success).toBe(true);
  const cases = [
    { id: "complete", input: sample, expected: { debtServiceMinor: 100_000, coverage: { ratio: 1.5 }, reviewFlag: "none",
      inputs: { cashAvailable: { sourceRef: "cash-note" }, principalDue: { sourceRef: "principal-note" } } } },
    { id: "cash-shortfall", input: { ...sample, cashAvailable: { ...sample.cashAvailable, amountMinor: 75_000 } },
      expected: { coverage: { ratio: 0.75 }, reviewFlag: "possible-cash-shortfall" } },
    { id: "negative-cash", input: { ...sample, cashAvailable: { ...sample.cashAvailable, amountMinor: -10_000 } },
      expected: { coverage: { ratio: -0.1 }, reviewFlag: "negative-cash-available" } },
    { id: "missing-interest", input: { ...sample, interestDue: null },
      expected: { debtServiceMinor: null, coverage: { reason: "evidence-incomplete" }, issues: [{ field: "interestDue", reason: "missing" }] } },
    { id: "period-mismatch", input: { ...sample, principalDue: { ...sample.principalDue, month: "2026-09" } },
      expected: { debtServiceMinor: null, coverage: { reason: "evidence-incomplete" }, issues: [{ field: "principalDue", reason: "basis-mismatch" }] } },
    { id: "zero-denominator", input: { ...sample, principalDue: { ...sample.principalDue, amountMinor: 0 },
      interestDue: { ...sample.interestDue, amountMinor: 0 } },
      expected: { debtServiceMinor: 0, coverage: { reason: "zero-debt-service" }, issues: [] } },
    { id: "wrong-overlay", input: { ...sample, overlay: "zh-CN" }, expected: { ok: false, error: "S093_INPUT_INVALID" } },
    { id: "invalid-obligation", input: { ...sample, principalDue: { ...sample.principalDue, amountMinor: -1 } },
      expected: { ok: false, error: "S093_INPUT_INVALID" } },
  ];

  const records = [];
  for (const { id, input, expected } of cases) {
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { coverage } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/coverage.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'coverage.json'), JSON.stringify(coverage(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const raw = execution.files.find(file => file.name === "coverage.json");
    if (!raw) throw new Error("missing credit-analysis worksheet");
    const output = CreditAnalysisCandidateOutput.parse(JSON.parse(Buffer.from(raw.contentBase64, "base64").toString("utf8")));
    expect(output, id).toMatchObject(expected);
    if (output.ok) expect(output.status).toBe("draft-review-required");
    records.push({ id, exitCode: execution.exitCode, output });
  }
  if (process.env.WORK_STACK_S093_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S093_DEV_EVIDENCE, JSON.stringify({
      stableId: "S093", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "local synthetic debt-service coverage worksheet", independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
});
