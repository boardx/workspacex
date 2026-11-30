import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { CashDiscountInput, CashDiscountOutput } from "@repo/contracts/cash-discount-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-cash-discount";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = CashDiscountInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { calculate } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/calculate.cjs'));",
      `const output = calculate(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'cash-discount-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["cash-discount-draft.json"]);
  return CashDiscountOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-discounted-cash-flow" };
const row = (period: number, cashFlowMinor: number | null, discountBps: number | null) => ({ period, cashFlowMinor, discountBps });
test("orders periods, applies explicit factors and rounds signed half units away from zero", async () => {
  const result = await run({ ...base, periods: [row(2, -3, 5000), row(1, 100, 9000), row(3, 1, 4999)] });
  deepStrictEqual(result.periods.map(item => item.presentValueMinor), [90, -2, 0]);
  equal(result.totalPresentValueMinor, 88);
  equal(result.humanReviewRequired, true);
});
test("shows incomplete periods without reporting a misleading total", async () => {
  const output = await run({ ...base, periods: [row(1, 0, 10000), row(2, 7, null)] });
  deepStrictEqual(output.missingPeriods, [2]);
  equal(output.periods[0]?.presentValueMinor, 0);
  equal(output.totalPresentValueMinor, null);
});
test("rejects discontinuous or overlapping periods and unmodeled investment actions", async () => {
  for (const periods of [[row(2, 1, 5000)], [row(1, 1, 5000), row(1, 2, 5000)]]) {
    const invalid = await sandbox({ ...base, periods });
    ok(invalid.exitCode !== 0);
    deepStrictEqual(invalid.files, []);
  }
  throws(() => CashDiscountInput.parse({ ...base, periods: [row(1, 1, 5000)], execute: true }));
});
