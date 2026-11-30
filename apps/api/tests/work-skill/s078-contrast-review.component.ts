import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { ContrastReviewInput, ContrastReviewOutput } from "@repo/contracts/contrast-review-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-contrast-review";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = ContrastReviewInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { contrast } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/contrast.cjs'));",
      `const output = contrast(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'contrast-review-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["contrast-review-draft.json"]);
  return ContrastReviewOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "declared-srgb-contrast" };
const observation = (id: string, foreground: string | null, background: string | null, requiredRatio: number, evidenceRef: string | null = id) =>
  ({ id, foreground, background, requiredRatio, evidenceRef });

test("calculates exact limiting ratios and checks unrounded values", async () => {
  const output = await run({ ...base, observations: [
    observation("maximum", "#000000", "#FFFFFF", 21),
    observation("near-threshold", "#777777", "#ffffff", 4.5),
    observation("identical", "#abcdef", "#abcdef", 1),
  ] });
  equal(output.humanReviewRequired, true);
  deepStrictEqual(output.checks.map(row => row.state), ["meets-threshold", "below-threshold", "meets-threshold"]);
  equal(output.checks[0]?.measuredRatio, 21);
  equal(output.checks[2]?.measuredRatio, 1);
  ok(Math.abs(output.checks[1]!.measuredRatio! - 4.47809) < 0.00001);
});
test("leaves an absent color or annotation unknown", async () => {
  const output = await run({ ...base, observations: [
    observation("missing-color", null, "#ffffff", 4.5),
    observation("missing-reference", "#000000", "#ffffff", 4.5, null),
  ] });
  deepStrictEqual(output.checks.map(row => [row.state, row.measuredRatio]), [["missing-evidence", null], ["missing-evidence", null]]);
});
test("rejects repeated observation identities and malformed or translucent color inputs", async () => {
  const entry = observation("duplicate", "#000000", "#ffffff", 4.5);
  const duplicate = await sandbox({ ...base, observations: [entry, entry] });
  ok(duplicate.exitCode !== 0);
  deepStrictEqual(duplicate.files, []);
  throws(() => ContrastReviewInput.parse({ ...base, observations: [{ ...entry, foreground: "#00000080" }] }));
});
