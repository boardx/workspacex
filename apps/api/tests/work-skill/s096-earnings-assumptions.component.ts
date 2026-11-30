import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { EarningsAssumptionsInput, EarningsAssumptionsOutput } from "@repo/contracts/earnings-assumptions-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-earnings-assumptions";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = EarningsAssumptionsInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { compare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compare.cjs'));",
      `const output = compare(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'earnings-assumptions-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["earnings-assumptions-draft.json"]);
  return EarningsAssumptionsOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-earnings-preview" };
const fact = (value: number, ref: string, unit = "minor", basis = "like-for-like") => ({ value, ref, unit, basis });
test("uses a precise signed variance and preserves each source", async () => {
  const result = await run({ ...base, metrics: [
    { id: "volume", prior: fact(13, "history"), scenario: fact(0, "assumption") },
    { id: "margin", prior: fact(-23, "old"), scenario: fact(-8, "new") },
  ] });
  deepStrictEqual(result.checks.map(row => [row.priorRef, row.scenarioRef, row.variance, row.status]), [
    ["history", "assumption", -13, "comparable"], ["old", "new", 15, "comparable"],
  ]);
  equal(result.humanReviewRequired, true);
});
test("retains missing metrics and mismatching unit or period basis", async () => {
  const result = await run({ ...base, metrics: [
    { id: "unknown", prior: fact(13, "one"), scenario: null },
    { id: "units", prior: fact(13, "one"), scenario: fact(13, "two", "major") },
    { id: "basis", prior: fact(13, "one"), scenario: fact(13, "two", "minor", "annualized") },
  ] });
  deepStrictEqual(result.checks.map(row => [row.status, row.variance]),
    [["needs-data", null], ["basis-mismatch", null], ["basis-mismatch", null]]);
});
test("rejects duplicate metrics and external forecast controls", async () => {
  const duplicate = { id: "same", prior: null, scenario: null };
  const invalid = await sandbox({ ...base, metrics: [duplicate, duplicate] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => EarningsAssumptionsInput.parse({ ...base, metrics: [duplicate], market: true }));
});
