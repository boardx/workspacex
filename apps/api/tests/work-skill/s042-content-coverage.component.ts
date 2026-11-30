import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { ContentCoverageInput, ContentCoverageOutput } from "@repo/contracts/content-coverage-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-content-coverage";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = ContentCoverageInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { coverage } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/coverage.cjs'));",
      `const output = coverage(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'content-coverage-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["content-coverage-draft.json"]);
  return ContentCoverageOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const need = { audience: "operators", stage: "adoption", topic: "setup", priority: "high", evidenceRef: "research" };
const asset = { id: "onboarding", audience: need.audience, stage: need.stage, topic: need.topic, evidenceRef: "archive" };
const base = { syntheticOnly: true, scope: "offline-editorial-coverage", needs: [need], assets: [asset] };

test("matches all three coordinates and differentiates cited overlap from uncited copies", async () => {
  const result = await run({ ...base, needs: [need, { ...need, stage: "awareness" }], assets: [
    asset, { ...asset, id: "copy" }, { ...asset, id: "uncited", evidenceRef: null },
  ] });
  deepStrictEqual(result.findings.map(row => [row.status, row.citedAssetIds]), [
    ["overlap", ["onboarding", "copy"]], ["gap", []],
  ]);
  equal(result.humanReviewRequired, true);
});
test("reports missing demand evidence, unverified assets and cited single coverage independently", async () => {
  const result = await run({ ...base, needs: [
    need, { ...need, topic: "help" }, { ...need, topic: "reports", evidenceRef: null },
  ], assets: [
    asset, { ...asset, id: "uncited", topic: "help", evidenceRef: null }, { ...asset, id: "report", topic: "reports" },
  ] });
  deepStrictEqual(result.findings.map(row => row.status), ["covered", "unverified-asset", "missing-demand-evidence"]);
});
test("rejects ambiguous duplicate identities and unsupported publishing fields", async () => {
  const invalid = await sandbox({ ...base, needs: [need, need] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => ContentCoverageInput.parse({ ...base, publish: true }));
});
