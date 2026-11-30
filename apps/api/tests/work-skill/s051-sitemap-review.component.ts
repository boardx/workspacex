import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { SitemapReviewInput, SitemapReviewOutput } from "@repo/contracts/sitemap-review-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-sitemap-review";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = SitemapReviewInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
      `const output = review(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'sitemap-review-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["sitemap-review-draft.json"]);
  return SitemapReviewOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-sitemap-review" };
const page = (path: string, status: number | null = 200, indexable: boolean | null = true, canonicalPath: string | null = path) =>
  ({ path, status, indexable, canonicalPath });

test("identifies omitted eligible paths, listed canonical aliases and duplicate sitemap entries", async () => {
  const result = await run({ ...base,
    pages: [page("/"), page("/current"), page("/alias", 200, true, "/current"), page("/redirect", 302)],
    sitemapPaths: ["/", "/alias", "/redirect", "/alias", "/unknown"],
  });
  deepStrictEqual(result.eligibleMissing, ["/current"]);
  deepStrictEqual(result.knownInvalidListed, ["/alias", "/redirect"]);
  deepStrictEqual(result.duplicateListed, ["/alias"]);
  deepStrictEqual(result.undocumentedListed, ["/unknown"]);
  equal(result.humanReviewRequired, true);
});
test("incomplete and explicit noindex observations remain distinct", async () => {
  const result = await run({ ...base, pages: [page("/unknown", null), page("/excluded", 200, false)], sitemapPaths: ["/unknown", "/excluded"] });
  deepStrictEqual(result.pages.map(row => row.state), ["incomplete", "excluded-indexability"]);
  deepStrictEqual(result.knownInvalidListed, ["/excluded"]);
});
test("rejects duplicate source paths and accepts only rooted relative declarations", async () => {
  const invalid = await sandbox({ ...base, pages: [page("/repeat"), page("/repeat")], sitemapPaths: [] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => SitemapReviewInput.parse({ ...base, pages: [page("/ok")], sitemapPaths: ["//other-site"] }));
});
