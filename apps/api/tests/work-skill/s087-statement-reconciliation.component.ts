import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { StatementReconciliationInput, StatementReconciliationOutput } from "@repo/contracts/statement-reconciliation-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-statement-reconciliation";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = StatementReconciliationInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { reconcile } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/reconcile.cjs'));",
      `const output = reconcile(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'statement-reconciliation-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["statement-reconciliation-draft.json"]);
  return StatementReconciliationOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = {
  syntheticOnly: true, scope: "historical-statement-reconciliation", openingCash: 10_000,
  operatingCashFlow: 2_000, investingCashFlow: -1_100, financingCashFlow: 0, closingCash: 10_900,
  incomeStatementProfit: 1_500, equityStatementProfit: 1_500,
  totalAssets: 50_000, totalLiabilities: 12_000, totalEquity: 38_000,
};

test("ties the three statement links using exact integer arithmetic and a negative investing movement", async () => {
  const output = await run(base);
  equal(output.status, "balanced");
  deepStrictEqual(output.checks.map(r => [r.id, r.expected, r.difference]), [
    ["cash-roll-forward", 10_900, 0], ["profit-link", 1_500, 0], ["balance-sheet", 50_000, 0],
  ]);
  equal(output.humanReviewRequired, true);
});

test("keeps missing values distinct from discrepancies and preserves reported zero", async () => {
  const output = await run({ ...base, operatingCashFlow: null, equityStatementProfit: 0 });
  equal(output.status, "needs-review");
  deepStrictEqual(output.checks.map(r => [r.state, r.reported, r.difference]), [
    ["missing", 10_900, null], ["differs", 0, -1_500], ["matches", 50_000, 0],
  ]);
  equal((await run({ ...base, totalEquity: null })).status, "incomplete");
});

test("rejects fractional minor-unit values and unmodeled inputs", () => {
  throws(() => StatementReconciliationInput.parse({ ...base, openingCash: 1.1 }));
  throws(() => StatementReconciliationInput.parse({ ...base, lendingDecision: true }));
});
