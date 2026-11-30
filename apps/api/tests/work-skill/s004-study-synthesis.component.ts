import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { StudySynthesisInput, StudySynthesisOutput } from "@repo/contracts/study-synthesis-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-study-synthesis";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = StudySynthesisInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { synthesize } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/synthesize.cjs'));",
      `const output = synthesize(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'study-synthesis-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["study-synthesis-draft.json"]);
  return StudySynthesisOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-study-synthesis" };
const obs = (question: string, sourceRef: string, sourceFamily: string, result = "supports") =>
  ({ question, sourceRef, sourceFamily, result });

test("deduplicates derivative sources by declared family and records cross-family support", async () => {
  const observations = [obs("one", "primary", "origin"), obs("one", "summary", "origin")];
  const same = await run({ ...base, questions: ["one"], observations });
  deepStrictEqual(same.findings[0], { question: "one", status: "one-family", supportingFamilies: ["origin"],
    contraryFamilies: [], references: ["primary", "summary"] });
  const multi = await run({ ...base, questions: ["one"], observations: [...observations, obs("one", "replication", "separate")] });
  equal(multi.findings[0]?.status, "converges");
  equal(multi.humanReviewRequired, true);
});

test("retains contradictions and leaves unanswered or inconclusive questions explicit", async () => {
  const result = await run({ ...base, questions: ["one", "two", "three", "four"], observations: [
    obs("one", "positive", "first"), obs("one", "negative", "second", "contradicts"),
    obs("two", "unclear", "third", "inconclusive"), obs("three", "only-negative", "fourth", "contradicts"),
  ] });
  deepStrictEqual(result.findings.map(row => row.status), ["contested", "inconclusive", "contrary-only", "missing"]);
  deepStrictEqual(result.findings[0]?.contraryFamilies, ["second"]);
});

test("rejects conflicting source-family claims and unexpected external retrieval fields", async () => {
  const invalid = await sandbox({ ...base, questions: ["one"], observations: [obs("one", "same", "first"), obs("one", "same", "second")] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => StudySynthesisInput.parse({ ...base, questions: ["one"], observations: [], search: true }));
});
