import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { SeoMetadataReviewInput, SeoMetadataReviewOutput } from "@repo/contracts/seo-metadata-review-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-seo-metadata-review";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = SeoMetadataReviewInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { audit } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/audit.cjs'));",
      `const output = audit(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'seo-metadata-review-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["seo-metadata-review-draft.json"]);
  return SeoMetadataReviewOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-seo-metadata-review" };
const page = (id: string, title: string | null, description: string | null, evidenceRef: string | null = id) =>
  ({ id, title, description, evidenceRef });

test("reports evidence-backed normalized duplicates separately for titles and descriptions", async () => {
  const result = await run({ ...base, pages: [
    page("one", "Café   menu", "Daily menu"),
    page("two", "CAFE\u0301 MENU", "Weekend"),
    page("three", "Bakery", "DAILY MENU"),
  ] });
  deepStrictEqual(result.pages.map(row => [row.title.duplicates, row.description.duplicates]), [
    [["two"], ["three"]], [["one"], []], [[], ["one"]],
  ]);
  equal(result.humanReviewRequired, true);
});
test("preserves missing evidence, observed emptiness and actual distinct values", async () => {
  const result = await run({ ...base, pages: [
    page("known", "Visible", " "), page("unverified", "Visible", " ", null), page("unknown", null, "Description"),
  ] });
  deepStrictEqual(result.pages.map(row => [row.title.state, row.description.state]), [
    ["distinct", "observed-empty"], ["unknown", "unknown"], ["unknown", "distinct"],
  ]);
});
test("rejects repeated page identities and crawler inputs", async () => {
  const duplicate = await sandbox({ ...base, pages: [page("one", "A", "B"), page("one", "C", "D")] });
  ok(duplicate.exitCode !== 0);
  deepStrictEqual(duplicate.files, []);
  throws(() => SeoMetadataReviewInput.parse({ ...base, pages: [page("one", "A", "B")], crawl: true }));
});
