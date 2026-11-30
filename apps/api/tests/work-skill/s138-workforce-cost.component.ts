import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { WorkforceCostInput, WorkforceCostOutput } from "@repo/contracts/workforce-cost-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-workforce-cost";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = WorkforceCostInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { compare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compare.cjs'));",
      `const output = compare(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'workforce-cost-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["workforce-cost-draft.json"]);
  return WorkforceCostOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-workforce-cost-scenarios", costLimitMinor: 710 };
const row = { id: "base", regularHours: 10, regularRateMinor: 50, extraHours: 2, extraRateMinor: 100, fixedCostMinor: 10 };
test("preserves exact equal budget and scenario differences in minor units", async () => {
  const output = await run({ ...base, scenarios: [row, { ...row, id: "extra", extraHours: 3 }] });
  deepStrictEqual(output.scenarios.map(item => [item.laborMinor, item.totalMinor, item.deltaToLimitMinor, item.state]), [
    [700, 710, 0, "within-limit"], [800, 810, 100, "above-limit"],
  ]);
  equal(output.humanReviewRequired, true);
});
test("zero recorded hours need no rate, while unknown hours and costs remain explicit", async () => {
  const output = await run({ ...base, scenarios: [
    { ...row, extraHours: 0, extraRateMinor: null },
    { ...row, id: "unknown", regularHours: null, regularRateMinor: 0 },
    { ...row, id: "unknown-fixed", fixedCostMinor: null },
  ] });
  deepStrictEqual(output.scenarios.map(item => [item.laborMinor, item.totalMinor, item.state]), [
    [500, 510, "within-limit"], [null, null, "incomplete"], [700, null, "incomplete"],
  ]);
});
test("rejects ambiguous and person-level costing payloads", async () => {
  const invalid = await sandbox({ ...base, scenarios: [row, row] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => WorkforceCostInput.parse({ ...base, scenarios: [{ ...row, employee: "fixture" }] }));
});
