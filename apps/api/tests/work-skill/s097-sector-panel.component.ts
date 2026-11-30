import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { SectorPanelInput, SectorPanelOutput } from "@repo/contracts/sector-panel-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-sector-panel";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = SectorPanelInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { summarize } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/summarize.cjs'));",
      `const output = summarize(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'sector-panel-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["sector-panel-draft.json"]);
  return SectorPanelOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-sector-panel", period: "current" };
const segment = (id: string, weight: number, rateBps: number | null, period = base.period) => ({ id, period, weight, rateBps });
test("weights eligible segments and carries partial denominator explicitly", async () => {
  const output = await run({ ...base, segments: [
    segment("a", 1, -20), segment("b", 3, 30), segment("missing", 100, null), segment("old", 100, 20, "prior"),
  ] });
  equal(output.weightedRateBps, 17.5);
  equal(output.includedWeight, 4);
  deepStrictEqual(output.excluded, [{ id: "missing", reason: "unknown-rate" }, { id: "old", reason: "period-mismatch" }]);
  equal(output.humanReviewRequired, true);
});
test("distinguishes a nil denominator from a measured zero", async () => {
  const none = await run({ ...base, segments: [segment("a", 1, null)] });
  equal(none.weightedRateBps, null);
  const zero = await run({ ...base, segments: [segment("a", 1, 0)] });
  equal(zero.weightedRateBps, 0);
});
test("rejects ambiguous identities and nonpositive weights", async () => {
  const item = segment("a", 1, 2);
  const invalid = await sandbox({ ...base, segments: [item, item] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => SectorPanelInput.parse({ ...base, segments: [segment("a", 0, 2)] }));
});
