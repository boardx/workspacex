import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { FundUnitsInput, FundUnitsOutput } from "@repo/contracts/fund-units-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-fund-units";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = FundUnitsInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { reconcile } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/reconcile.cjs'));",
      `const output = reconcile(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'fund-units-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["fund-units-draft.json"]);
  return FundUnitsOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-fund-unit-reconciliation", period: "sample-period", openingUnits: 100, closingUnits: 106 };
const movement = (id: string, kind: string, units: number | null, evidenceRef: string | null = id) =>
  ({ id, kind, units, evidenceRef });

test("checks signed issuance and redemption and makes reporting differences explicit", async () => {
  const movements = [movement("issue", "issued", 10), movement("redeem", "redeemed", 4)];
  const exact = await run({ ...base, movements });
  equal(exact.status, "matched");
  equal(exact.expectedClosingUnits, 106);
  equal(exact.humanReviewRequired, true);
  const discrepancy = await run({ ...base, movements, closingUnits: 105 });
  equal(discrepancy.status, "discrepancy");
  equal(discrepancy.deltaUnits, -1);
});
test("does not silently skip missing movements or normalize negative balances", async () => {
  const missing = await run({ ...base, movements: [movement("unknown", "issued", 3, null)] });
  deepStrictEqual([missing.status, missing.expectedClosingUnits, missing.missingMovementIds], ["incomplete", null, ["unknown"]]);
  const negative = await run({ ...base, closingUnits: null, movements: [movement("large", "redeemed", 101)] });
  deepStrictEqual([negative.status, negative.expectedClosingUnits, negative.deltaUnits], ["invalid-negative-balance", -1, null]);
  equal((await run({ ...base, openingUnits: 0, closingUnits: 0, movements: [] })).status, "matched");
});
test("rejects duplicate movements and transaction field", async () => {
  const item = movement("issue", "issued", 10);
  const invalid = await sandbox({ ...base, movements: [item, item] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => FundUnitsInput.parse({ ...base, movements: [item], execute: true }));
});
