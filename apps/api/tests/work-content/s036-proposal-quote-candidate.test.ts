import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { ProposalQuoteCandidateInput, ProposalQuoteCandidateOutput } from "@repo/contracts/proposal-quote-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const list = { sku: "plan-a", currency: "USD", taxBasis: "exclusive", listUnitMinor: 100_000 };
const sample = {
  compatibility: "S036-synthetic-quote-v1", syntheticOnly: true, mode: "new-deal", currency: "USD",
  catalog: { sourceRef: "synthetic-catalog-v1", lines: [list, { ...list, sku: "plan-b", listUnitMinor: 10_000 }] },
  discountPolicy: { sourceRef: "synthetic-policy-v1", managerMaxBps: 500, dealDeskMaxBps: 1_000, financeExecMaxBps: 2_000 },
  requestedLines: [{ sku: "plan-a", quantity: 2, requestedNetUnitMinor: 95_000 }, { sku: "plan-b", quantity: 3 }],
};

it("assembles exact synthetic catalog values and surfaces discount and basis blockers", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-proposal-quote/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-proposal-quote", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S036 candidate");
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(ProposalQuoteCandidateInput.safeParse(sample).success).toBe(true);
  const markdown = Buffer.from(skill.files.find(file => file.path === "SKILL.md")!.contentBase64, "base64").toString("utf8");
  const work = parseYaml(markdown.split(/^---$/m)[1]!).metadata.work;
  const compiler = newWorkSkillSchemaValidator();
  const validateInput = compiler.compile(work.inputSchema);
  const validateOutput = compiler.compile(work.outputSchema);
  const cases = [
    { id: "manager-boundary-and-no-discount", input: sample, valid: true, expected: {
      subtotalExTaxMinor: 220_000, taxAmount: "not-computed", readiness: "human-review-required",
      catalogRef: "synthetic-catalog-v1", policyRef: "synthetic-policy-v1",
      lines: [{ sku: "plan-a", requiredApproval: "manager" }, { sku: "plan-b", requiredApproval: "none" }],
    } },
    { id: "above-manager-by-one-minor-unit", input: { ...sample, requestedLines: [{ sku: "plan-a", quantity: 1, requestedNetUnitMinor: 94_999 }] },
      valid: true, expected: { lines: [{ requiredApproval: "deal-desk" }] } },
    { id: "finance-boundary", input: { ...sample, requestedLines: [{ sku: "plan-a", quantity: 1, requestedNetUnitMinor: 80_000 }] },
      valid: true, expected: { lines: [{ requiredApproval: "finance-exec" }], readiness: "human-review-required" } },
    { id: "above-policy", input: { ...sample, requestedLines: [{ sku: "plan-a", quantity: 1, requestedNetUnitMinor: 79_999 }] },
      valid: true, expected: { lines: [{ requiredApproval: "out-of-policy" }], readiness: "blocked-by-policy" } },
    { id: "unknown-sku", input: { ...sample, requestedLines: [{ sku: "missing", quantity: 1 }] },
      valid: true, expected: { ok: false, error: "QUOTE_UNKNOWN_SKU" } },
    { id: "missing-policy", input: { ...sample, discountPolicy: null },
      valid: true, expected: { ok: false, error: "QUOTE_POLICY_REQUIRED" } },
    { id: "inclusive-tax", input: { ...sample, catalog: { ...sample.catalog, lines: [{ ...list, taxBasis: "inclusive" }] } },
      valid: true, expected: { ok: false, error: "QUOTE_INCOMPATIBLE_BASIS" } },
    { id: "mixed-currency", input: { ...sample, catalog: { ...sample.catalog, lines: [{ ...list, currency: "CNY" }] } },
      valid: true, expected: { ok: false, error: "QUOTE_INCOMPATIBLE_BASIS" } },
  ];

  const records = [];
  for (const { id, input, expected, valid } of cases) {
    expect(validateInput(input), id).toBe(valid);
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { draftQuote } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/quote.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'quote.json'), JSON.stringify(draftQuote(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const raw = execution.files.find(file => file.name === "quote.json");
    if (!raw) throw new Error("missing internal quote draft");
    const output = ProposalQuoteCandidateOutput.parse(JSON.parse(Buffer.from(raw.contentBase64, "base64").toString("utf8")));
    expect(validateOutput(output), id).toBe(true);
    expect(output, id).toMatchObject(expected);
    if (output.ok) expect(output.status).toBe("internal-draft");
    records.push({ id, exitCode: execution.exitCode, output });
  }
  if (process.env.WORK_STACK_S036_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S036_DEV_EVIDENCE, JSON.stringify({
      stableId: "S036", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "local synthetic internal quote worksheet", independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
});
