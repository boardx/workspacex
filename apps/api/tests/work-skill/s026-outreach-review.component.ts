import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { OutreachReviewInput, OutreachReviewOutput } from "@repo/contracts/outreach-review-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { parse } from "yaml";

const packId = "work-outreach-review";
const packVersion = "2.0.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = OutreachReviewInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
      `const output = review(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'outreach-review-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["outreach-review-draft.json"]);
  return OutreachReviewOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-outreach-readiness", policy: "reviewable-fixture", steps: [
  { id: "one", day: 0, channel: "email", hookRef: "fixture" },
  { id: "two", day: 2, channel: "message", hookRef: null },
] };
test("retains unresolved cited hooks and yields human review only", async () => {
  const output = await run(base);
  deepStrictEqual(output.steps.map(row => row.state), ["ready-for-human-review", "missing-hook"]);
  equal(output.humanReviewRequired, true);
});
test("unknown or blocked policy is never upgraded, and ordering errors produce no draft", async () => {
  for (const [policy, state] of [["unknown", "unknown-policy"], ["blocked", "blocked"]]) {
    const output = await run({ ...base, policy });
    ok(output.steps.every(item => item.state === state));
  }
  const invalid = await sandbox({ ...base, steps: [base.steps[1], base.steps[0]] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => OutreachReviewInput.parse({ ...base, address: "test@example.invalid" }));
});
test("compiles strict immutable package schemas and validates actual outputs", async () => {
  const manifest = skill!.files.find(file => file.path === "SKILL.md");
  ok(manifest);
  const frontMatter = Buffer.from(manifest.contentBase64, "base64").toString("utf8").match(/^---\n([\s\S]*?)\n---\n/);
  ok(frontMatter);
  const { metadata: { work } } = parse(frontMatter[1]!);
  equal(skill!.semanticVersion, "2.0.0");
  equal(newWorkSkillSchemaValidator().compile(work.inputSchema)(base), true);
  equal(newWorkSkillSchemaValidator().compile(work.outputSchema)(await run(base)), true);
});
