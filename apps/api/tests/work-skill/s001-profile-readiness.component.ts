import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { ProfileReadinessInput, ProfileReadinessOutput } from "@repo/contracts/profile-readiness-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-profile-readiness";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = ProfileReadinessInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { prepare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/prepare.cjs'));",
      `const output = prepare(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'profile-readiness-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["profile-readiness-draft.json"]);
  return ProfileReadinessOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-profile-onboarding" };
const pref = (field: string, value: string, ref: string, source = "self-declared") => ({ field, value, ref, source });

test("separates user selections from template suggestions and keeps unknown preferences explicit", async () => {
  const output = await run({ ...base, preferences: [
    pref("language", "en", "interview"), pref("language", "es", "template-language", "template"),
    pref("focus", "training", "template-focus", "template"),
  ] });
  deepStrictEqual(output.preferences.map(row => [row.state, row.value, row.refs]), [
    ["confirmed-input", "en", ["interview"]], ["suggestion-only", "training", ["template-focus"]], ["missing", null, []],
  ]);
  equal(output.humanReviewRequired, true);
});
test("retains competing explicit preferences without selecting a winner", async () => {
  const output = await run({ ...base, preferences: [
    pref("language", "en", "first"), pref("language", "es", "second"),
    pref("language", "en", "first"), pref("language", "en", "default", "template"),
  ] });
  deepStrictEqual(output.preferences[0], { field: "language", state: "conflicting", value: null, refs: ["first", "second"] });
});
test("rejects permission and identity fields", () => {
  throws(() => ProfileReadinessInput.parse({ ...base, preferences: [pref("permissions", "admin", "first")] }));
  throws(() => ProfileReadinessInput.parse({ ...base, preferences: [], accountId: "external" }));
});
