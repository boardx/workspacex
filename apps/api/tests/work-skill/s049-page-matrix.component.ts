import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PageMatrixInput, PageMatrixOutput } from "@repo/contracts/page-matrix-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-page-matrix";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = PageMatrixInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { matrix } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/matrix.cjs'));",
      `const output = matrix(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'page-matrix-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["page-matrix-draft.json"]);
  return PageMatrixOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = {
  syntheticOnly: true, scope: "offline-page-candidates", prefix: "guides",
  categories: [{ slug: "bike", evidenceRef: "catalog" }, { slug: "walk", evidenceRef: "other-catalog" }],
  locations: [{ slug: "seattle", evidenceRef: "region" }, { slug: "portland", evidenceRef: null }],
  excludedPairs: [{ category: "walk", location: "portland" }], occupiedPaths: ["/guides/walk/seattle"],
};
test("generates the deterministic matrix and distinguishes omission evidence, exclusion and collision", async () => {
  const output = await run(base);
  deepStrictEqual(output.candidates.map(row => [row.path, row.state]), [
    ["/guides/bike/seattle", "ready-for-review"], ["/guides/bike/portland", "missing-evidence"],
    ["/guides/walk/seattle", "path-occupied"], ["/guides/walk/portland", "excluded"],
  ]);
  deepStrictEqual(output.candidates[0]?.evidenceRefs, ["catalog", "region"]);
  equal(output.humanReviewRequired, true);
});
test("a previously missing location can become ready when the fixture supplies a reference", async () => {
  const output = await run({ ...base, locations: [{ slug: "portland", evidenceRef: "confirmed-region" }], occupiedPaths: [] });
  deepStrictEqual(output.candidates.map(row => row.state), ["ready-for-review", "excluded"]);
});
test("rejects invalid path components and non-existent exclusions", async () => {
  throws(() => PageMatrixInput.parse({ ...base, prefix: ".." }));
  const invalid = await sandbox({ ...base, excludedPairs: [{ category: "bike", location: "unknown" }] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
});
