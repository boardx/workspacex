import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PayrollAggregateInput, PayrollAggregateOutput } from "@repo/contracts/payroll-aggregate-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-payroll-aggregate";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = PayrollAggregateInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { reconcile } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/reconcile.cjs'));",
      `const output = reconcile(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'payroll-aggregate-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["payroll-aggregate-draft.json"]);
  return PayrollAggregateOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-aggregate-documentation", period: "sample-window",
  currency: "sample-unit", reportedCount: 9, reportedTotalMinor: 60_000 };
const row = (id: string, count: number | null, totalMinor: number | null) =>
  ({ id, count, totalMinor, period: base.period, currency: base.currency });
test("recomputes reported sums and preserves known zero groups", async () => {
  const rows = [row("first", 5, 31_000), row("second", 4, 29_000), row("empty", 0, 0)];
  const matched = await run({ ...base, rows });
  deepStrictEqual([matched.status, matched.expectedCount, matched.expectedTotalMinor, matched.humanReviewRequired],
    ["matches-reported", 9, 60_000, true]);
  equal((await run({ ...base, rows, reportedTotalMinor: 60_001 })).status, "discrepancy");
});
test("refuses a mixed-basis or incomplete rollup", async () => {
  const output = await run({ ...base, rows: [
    { ...row("bad-basis", null, null), period: "another-period" }, row("inconsistent", 0, 1),
  ] });
  deepStrictEqual(output.rowIssues, [
    { id: "bad-basis", issues: ["basis-mismatch", "missing-count", "missing-total"] },
    { id: "inconsistent", issues: ["nonzero-total-with-no-count"] },
  ]);
  deepStrictEqual([output.status, output.expectedCount, output.expectedTotalMinor], ["needs-review", null, null]);
});
test("rejects duplicate groups and personnel data", async () => {
  const group = row("first", 6, 1000);
  const invalid = await sandbox({ ...base, rows: [group, group] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => PayrollAggregateInput.parse({ ...base, rows: [{ ...group, employeeId: "fixture" }] }));
});
