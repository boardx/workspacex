import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { ComparableMultiplesInput, ComparableMultiplesOutput } from "@repo/contracts/comparable-multiples-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-comparable-multiples";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = ComparableMultiplesInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { compare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compare.cjs'));",
      `const output = compare(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'comparable-multiples-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["comparable-multiples-draft.json"]);
  return ComparableMultiplesOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-comparable-multiples", currency: "demo-unit", window: "year-one" };
const peer = (id: string, enterpriseValue: number | null, revenue: number | null, currency = base.currency, window = base.window) =>
  ({ id, enterpriseValue, revenue, currency, window });
test("calculates an ordered median and keeps exact observed zero eligible", async () => {
  const output = await run({ ...base, peers: [peer("a", 20, 4), peer("b", 0, 3), peer("c", 10, 5), peer("d", 9, 3)] });
  deepStrictEqual(output.peers.map(row => row.multiple), [5, 0, 2, 3]);
  equal(output.median, 2.5);
  equal(output.includedCount, 4);
  equal(output.humanReviewRequired, true);
});
test("excludes mismatched basis, missing and nonpositive denominator without a zero median", async () => {
  const output = await run({ ...base, peers: [
    peer("foreign", 1, 1, "other"), peer("older", 1, 1, base.currency, "older"),
    peer("unknown", null, 10), peer("invalid", 10, 0),
  ] });
  deepStrictEqual(output.peers.map(row => row.status), ["basis-mismatch", "basis-mismatch", "missing-data", "invalid-amount"]);
  equal(output.median, null);
  equal(output.includedCount, 0);
});
test("rejects duplicate identities and unscoped market access fields", async () => {
  const item = peer("same", 1, 1);
  const invalid = await sandbox({ ...base, peers: [item, item] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => ComparableMultiplesInput.parse({ ...base, peers: [item], market: true }));
});
