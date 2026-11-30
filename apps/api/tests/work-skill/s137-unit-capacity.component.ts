import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { UnitCapacityInput, UnitCapacityOutput } from "@repo/contracts/unit-capacity-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-unit-capacity";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = UnitCapacityInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { compare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compare.cjs'));",
      `const output = compare(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'unit-capacity-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["unit-capacity-draft.json"]);
  return UnitCapacityOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-aggregate-capacity" };
const unit = (id: string, demandMinutes: number | null, staffedMinutes: number | null, committedMinutes: number | null) =>
  ({ unit: id, period: "month-one", demandMinutes, staffedMinutes, committedMinutes });

test("reports signed gaps and remaining capacity at unit/period grain", async () => {
  const result = await run({ ...base, groups: [unit("a", 80, 110, 25), unit("b", 100, 90, 10), unit("c", 0, 0, 0)] });
  deepStrictEqual(result.groups.map(row => [row.status, row.netMinutes, row.balanceMinutes]), [
    ["headroom", 85, 5], ["shortfall", 80, -20], ["balanced", 0, 0],
  ]);
  equal(result.humanReviewRequired, true);
});
test("partial and inconsistent records do not silently become shortfalls", async () => {
  const result = await run({ ...base, groups: [unit("a", null, 20, 5), unit("b", 1, 6, 7), unit("c", 0, null, 0)] });
  deepStrictEqual(result.groups.map(row => [row.status, row.netMinutes, row.balanceMinutes]), [
    ["unknown", 15, null], ["inconsistent", null, null], ["unknown", null, null],
  ]);
});
test("rejects duplicate aggregate grain and individual personnel data", async () => {
  const row = unit("a", 0, 0, 0);
  const invalid = await sandbox({ ...base, groups: [row, row] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => UnitCapacityInput.parse({ ...base, groups: [{ ...row, person: "fixture" }] }));
});
