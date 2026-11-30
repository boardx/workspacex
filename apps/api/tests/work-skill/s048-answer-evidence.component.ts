import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { AnswerEvidenceInput, AnswerEvidenceOutput } from "@repo/contracts/answer-evidence-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-answer-evidence";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = AnswerEvidenceInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { check } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
      `const output = check(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'answer-evidence-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["answer-evidence-draft.json"]);
  return AnswerEvidenceOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const sources = [{ id: "manual", revision: "r2", excerpt: "Setup takes five minutes on the demo fixture." }];
const citation = { sourceId: "manual", revision: "r2", quote: "five minutes" };
const answer = (id: string, ref: typeof citation | null = citation) =>
  ({ id, proposedAnswer: "Expected duration is about five minutes.", citation: ref });
const base = { syntheticOnly: true, scope: "offline-short-answer-readiness", sources };

test("verifies the citation's exact declared revision, match and zero-based offset", async () => {
  const output = await run({ ...base, answers: [answer("correct")] });
  deepStrictEqual(output.answers[0], { id: "correct", state: "quote-verified", source: { id: "manual", revision: "r2" }, offset: 12 });
  equal(output.humanReviewRequired, true);
});
test("distinguishes absent, unrecognized, stale and quotation mismatch", async () => {
  const output = await run({ ...base, answers: [
    answer("absent", null), answer("unrecognized", { ...citation, sourceId: "other" }),
    answer("stale", { ...citation, revision: "r1" }), answer("different", { ...citation, quote: "Five minutes" }),
    answer("space", { ...citation, quote: " " }),
  ] });
  deepStrictEqual(output.answers.map(row => row.state),
    ["missing-citation", "unknown-source", "revision-mismatch", "quote-mismatch", "quote-mismatch"]);
  ok(output.answers.every(row => row.offset === null));
});
test("rejects ambiguous identity and publishing input", async () => {
  const invalid = await sandbox({ ...base, sources: [sources[0], { ...sources[0], revision: "r1" }], answers: [answer("correct")] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => AnswerEvidenceInput.parse({ ...base, answers: [answer("correct")], publish: true }));
});
