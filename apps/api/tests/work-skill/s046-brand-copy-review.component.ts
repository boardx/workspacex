import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { BrandCopyReviewInput, BrandCopyReviewOutput } from "@repo/contracts/brand-copy-review-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-brand-copy-review";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = BrandCopyReviewInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { check } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
      `const output = check(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'brand-copy-review-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["brand-copy-review-draft.json"]);
  return BrandCopyReviewOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = {
  syntheticOnly: true, scope: "offline-brand-copy-review",
  copy: "Aero Plus; Aero PlusX; Aero Plus中; Claim. claim.",
  rules: [
    { id: "canonical", term: "Aero Plus", mode: "required", evidenceRef: "guide" },
    { id: "restriction", term: "Claim", mode: "prohibited", evidenceRef: "policy" },
    { id: "zero", term: "Absent", mode: "prohibited", evidenceRef: "glossary" },
  ],
};
test("applies exact-case whole term matching without counting letter continuations", async () => {
  const output = await run(base);
  deepStrictEqual(output.findings.map(item => [item.matches, item.status, item.evidenceRef]), [
    [1, "as-specified", "guide"], [1, "needs-revision", "policy"], [0, "as-specified", "glossary"],
  ]);
  equal(output.humanReviewRequired, true);
});
test("missing copy and missing guide evidence remain unknown", async () => {
  const output = await run({ ...base, copy: null, rules: [base.rules[0], { ...base.rules[1], evidenceRef: null }] });
  deepStrictEqual(output.findings.map(item => [item.matches, item.status]), [
    [null, "missing-copy"], [null, "missing-guideline-evidence"],
  ]);
  const empty = await run({ ...base, copy: "" });
  equal(empty.findings[0]?.status, "needs-revision");
});
test("rejects repeated identities and unsupported pattern syntax", async () => {
  const invalid = await sandbox({ ...base, rules: [base.rules[0], base.rules[0]] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => BrandCopyReviewInput.parse({ ...base, rules: [{ ...base.rules[0], term: "Aero.*" }] }));
});
