import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { ResearchMarginInput, ResearchMarginOutput } from "@repo/contracts/research-margin-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-research-margin";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = ResearchMarginInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { check } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
      `const output = check(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'research-margin-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["research-margin-draft.json"]);
  return ResearchMarginOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-research-margin" };
const measured = (amount: number, ref: string, period = "frozen-quarter", unit = "minor") => ({ amount, ref, period, unit });
test("computes signed and zero operating margins with both citations", async () => {
  const output = await run({ ...base, samples: [
    { id: "loss", revenue: measured(80, "sales"), operatingIncome: measured(-7, "loss-note") },
    { id: "zero", revenue: measured(40, "sales-two"), operatingIncome: measured(0, "nil-note") },
  ] });
  deepStrictEqual(output.samples.map(row => [row.marginBps, row.revenueRef, row.operatingIncomeRef]), [
    [-875, "sales", "loss-note"], [0, "sales-two", "nil-note"],
  ]);
  equal(output.humanReviewRequired, true);
});
test("separates unknown inputs, nonpositive revenue and mismatched evidence bases", async () => {
  const output = await run({ ...base, samples: [
    { id: "unknown", revenue: null, operatingIncome: measured(40, "profit") },
    { id: "invalid", revenue: measured(0, "sales"), operatingIncome: measured(12, "profit") },
    { id: "old", revenue: measured(70, "sales"), operatingIncome: measured(12, "profit", "older") },
    { id: "basis", revenue: measured(70, "sales"), operatingIncome: measured(12, "profit", "frozen-quarter", "major") },
  ] });
  deepStrictEqual(output.samples.map(row => [row.status, row.marginBps]), [
    ["missing-data", null], ["invalid-revenue", null], ["basis-mismatch", null], ["basis-mismatch", null],
  ]);
});
test("rejects duplicate samples and action controls", async () => {
  const row = { id: "same", revenue: null, operatingIncome: null };
  const invalid = await sandbox({ ...base, samples: [row, row] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => ResearchMarginInput.parse({ ...base, samples: [row], trade: true }));
});
