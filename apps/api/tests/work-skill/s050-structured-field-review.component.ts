import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { StructuredFieldReviewInput, StructuredFieldReviewOutput } from "@repo/contracts/structured-field-review-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-structured-field-review";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = StructuredFieldReviewInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
      `const output = review(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'structured-field-review-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["structured-field-review-draft.json"]);
  return StructuredFieldReviewOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = {
  syntheticOnly: true, scope: "offline-structured-field-review",
  rules: [{ field: "name", type: "text", required: true }, { field: "visible", type: "boolean", required: true },
    { field: "rank", type: "number", required: false }],
};

test("preserves explicit false and zero instead of treating them as missing", async () => {
  const output = await run({ ...base, observations: [
    { field: "name", value: "Example" }, { field: "visible", value: false }, { field: "rank", value: 0 },
  ] });
  deepStrictEqual(output.checks.map(row => row.status), ["matches", "matches", "matches"]);
  equal(output.humanReviewRequired, true);
});
test("distinguishes empty and mistyped values, optional gaps, and undeclared fields", async () => {
  const output = await run({ ...base, observations: [
    { field: "name", value: " " }, { field: "visible", value: "false" }, { field: "extra", value: 21 },
  ] });
  deepStrictEqual(output.checks.map(row => row.status), ["empty-text", "wrong-type", "optional-missing"]);
  deepStrictEqual(output.undeclared, ["extra"]);
  const missing = await run({ ...base, observations: [{ field: "name", value: null }] });
  equal(missing.checks[0]?.status, "required-missing");
});
test("rejects repeated identities and nested payloads", async () => {
  const invalid = await sandbox({ ...base, observations: [{ field: "name", value: "A" }, { field: "name", value: "B" }] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => StructuredFieldReviewInput.parse({ ...base, observations: [{ field: "name", value: { nested: true } }] }));
});
