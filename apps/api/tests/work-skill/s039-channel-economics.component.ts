import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { ChannelEconomicsInput, ChannelEconomicsOutput } from "@repo/contracts/channel-economics-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-channel-economics";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = ChannelEconomicsInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { evaluate } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/evaluate.cjs'));",
      `const output = evaluate(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'channel-economics-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["channel-economics-draft.json"]);
  return ChannelEconomicsOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const channel = (id: string, plannedSpendMinor: number, projectedConversions: number | null, assumptionRef: string | null = id) =>
  ({ id, plannedSpendMinor, projectedConversions, assumptionRef });
const base = { syntheticOnly: true, scope: "offline-channel-economics", budgetMinor: 500, efficiencyCeilingMinor: 100 };

test("checks the exact efficiency boundary while exposing planned budget overage", async () => {
  const output = await run({ ...base, channels: [channel("search", 300, 3), channel("video", 301, 3)] });
  equal(output.plannedSpendMinor, 601);
  equal(output.budgetRemainingMinor, -101);
  deepStrictEqual(output.channels.map(row => row.status), ["within-ceiling", "above-ceiling"]);
  equal(output.channels[0]?.costPerConversionMinor, 100);
  equal(output.humanReviewRequired, true);
});
test("does not divide by zero or confuse unknown assumptions with an actual zero forecast", async () => {
  const output = await run({ ...base, channels: [
    channel("unknown", 100, null), channel("zero", 20, 0), channel("unattributed", 20, 2, null), channel("free", 0, 3),
  ] });
  deepStrictEqual(output.channels.map(row => [row.status, row.costPerConversionMinor]), [
    ["missing-assumption", null], ["no-projected-conversions", null], ["missing-assumption", null], ["within-ceiling", 0],
  ]);
});
test("rejects duplicate channels and disallows live spend fields", async () => {
  const duplicate = await sandbox({ ...base, channels: [channel("search", 20, 1), channel("search", 22, 1)] });
  ok(duplicate.exitCode !== 0);
  deepStrictEqual(duplicate.files, []);
  throws(() => ChannelEconomicsInput.parse({ ...base, channels: [channel("search", 20, 1)], activate: true }));
});
