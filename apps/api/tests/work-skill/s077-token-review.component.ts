import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { TokenReviewInput, TokenReviewOutput } from "@repo/contracts/token-review-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-token-review";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = TokenReviewInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { inspect } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/inspect.cjs'));",
      `const output = inspect(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'token-review-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["token-review-draft.json"]);
  return TokenReviewOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "declared-design-tokens" };
const token = (id: string, family: string, kind: "alias" | "literal", value: string, evidenceRef: string | null = id) => ({
  id, family, evidenceRef, value: kind === "alias" ? { kind, target: value } : { kind, text: value },
});

test("resolves transitive aliases and preserves references along their paths", async () => {
  const result = await run({ ...base, tokens: [
    token("hero", "color", "alias", "surface"), token("surface", "color", "alias", "brand"),
    token("brand", "color", "literal", "#fedcba"),
  ] });
  deepStrictEqual(result.tokens[0], { id: "hero", family: "color", path: ["hero", "surface", "brand"],
    evidenceRefs: ["hero", "surface", "brand"], resolved: "#fedcba", state: "resolved" });
  equal(result.humanReviewRequired, true);
});
test("distinguishes cycles, missing aliases, mixed types, invalid values and missing evidence", async () => {
  const result = await run({ ...base, tokens: [
    token("a", "space", "alias", "b"), token("b", "space", "alias", "a"),
    token("none", "color", "alias", "other"),
    token("wrong", "type-scale", "alias", "a"),
    token("invalid", "color", "literal", "red"),
    token("unknown", "space", "literal", "0", null),
  ] });
  deepStrictEqual(result.tokens.map(row => row.state), ["cyclic", "cyclic", "missing-target", "type-mismatch", "invalid-literal", "missing-evidence"]);
  deepStrictEqual(result.tokens[0]?.path, ["a", "b", "a"]);
  ok(result.tokens.every(row => row.resolved === null));
});
test("rejects duplicate IDs and changes to external source fields", async () => {
  const item = token("main", "space", "literal", "1rem");
  const duplicate = await sandbox({ ...base, tokens: [item, item] });
  ok(duplicate.exitCode !== 0);
  deepStrictEqual(duplicate.files, []);
  throws(() => TokenReviewInput.parse({ ...base, tokens: [{ ...item, apply: true }] }));
});
