import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { ReviewAgendaInput, ReviewAgendaOutput } from "@repo/contracts/review-agenda-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-review-agenda";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = ReviewAgendaInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
      `const output = review(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'review-agenda-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["review-agenda-draft.json"]);
  return ReviewAgendaOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-review-template" };
const phase = (phase: string, guideRef: string | null = "fixture") => ({ phase, guideRef });
test("recognizes a complete blank agenda with all phases referenced", async () => {
  const output = await run({ ...base, phases: ["evidence-review", "discussion", "correction-window", "record-review"].map(name => phase(name)) });
  deepStrictEqual(output.checks.map(row => [row.state, row.position]), [["present", 0], ["present", 1], ["present", 2], ["present", 3]]);
  equal(output.humanReviewRequired, true);
});
test("differentiates reordered, absent and uncited phases", async () => {
  const output = await run({ ...base, phases: [phase("discussion"), phase("evidence-review"), phase("record-review", null)] });
  deepStrictEqual(output.checks.map(row => row.state), ["out-of-order", "out-of-order", "missing", "uncited"]);
});
test("rejects duplicate phases and individual assessment controls", async () => {
  const row = phase("discussion");
  const invalid = await sandbox({ ...base, phases: [row, row] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => ReviewAgendaInput.parse({ ...base, phases: [{ ...row, score: 2 }] }));
});
