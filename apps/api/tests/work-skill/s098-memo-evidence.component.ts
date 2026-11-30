import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { MemoEvidenceInput, MemoEvidenceOutput } from "@repo/contracts/memo-evidence-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-memo-evidence";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = MemoEvidenceInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { check } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
      `const output = check(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'memo-evidence-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["memo-evidence-draft.json"]);
  return MemoEvidenceOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-memo-readiness" };
test("reports all required sections, preserving the missing countercase", async () => {
  const result = await run({ ...base, citations: [
    { section: "thesis", ref: "a", stance: "present" }, { section: "risk", ref: "b", stance: "present" },
  ] });
  deepStrictEqual(result.sections.map(row => [row.section, row.state]), [
    ["thesis", "cited"], ["risk", "cited"], ["assumptions", "missing"], ["countercase", "missing"],
  ]);
  equal(result.humanReviewRequired, true);
});
test("keeps conflict visible even when the same citation is repeated", async () => {
  const citation = { section: "countercase", ref: "a", stance: "present" };
  const result = await run({ ...base, citations: [citation, citation, { ...citation, ref: "b", stance: "conflicting" }] });
  deepStrictEqual(result.sections[3], { section: "countercase", refs: ["a", "b"], state: "needs-reconciliation" });
});
test("rejects unrecognized citation sections and investment approval data", () => {
  throws(() => MemoEvidenceInput.parse({ ...base, citations: [{ section: "approval", ref: "a", stance: "present" }] }));
  throws(() => MemoEvidenceInput.parse({ ...base, citations: [], buy: true }));
});
