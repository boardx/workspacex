import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { CritiqueTriageInput, CritiqueTriageOutput } from "@repo/contracts/critique-triage-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { parse } from "yaml";

const packId = "work-critique-triage";
const packVersion = "2.0.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = CritiqueTriageInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { triage } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/triage.cjs'));",
      `const output = triage(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'critique-triage-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["critique-triage-draft.json"]);
  return CritiqueTriageOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const item = (id: string, severity: number, kind = "observed") => ({ id, anchor: "heading", severity, kind });
const base = { syntheticOnly: true, scope: "offline-design-observation-triage", stage: "exploration", observations: [
  item("none", 0), item("small", 1), item("medium", 2), item("high", 3), item("guess", 4, "inferred"),
] };
test("preserves stage thresholds and defers lower severities without promoting guesses", async () => {
  for (const [stage, expected] of [["exploration", ["high"]], ["refinement", ["high", "medium"]], ["final", ["high", "medium", "small"]]] as const) {
    const output = await run({ ...base, stage });
    deepStrictEqual(output.findings.map(row => row.id), expected);
    deepStrictEqual(output.hypotheses.map(row => row.id), ["guess"]);
    equal(output.deferred.length + output.findings.length, 4);
    equal(output.humanReviewRequired, true);
  }
});
test("rejects duplicate observations and measured or patch fields outside this slice", async () => {
  const observation = item("one", 2);
  const rejected = await sandbox({ ...base, observations: [observation, observation] });
  ok(rejected.exitCode !== 0);
  deepStrictEqual(rejected.files, []);
  throws(() => CritiqueTriageInput.parse({ ...base, observations: [item("one", 2, "measured")] }));
  throws(() => CritiqueTriageInput.parse({ ...base, patch: true }));
});
test("compiles strict exact package schemas and validates live sandbox output", async () => {
  const manifest = skill!.files.find(file => file.path === "SKILL.md");
  ok(manifest);
  const frontMatter = Buffer.from(manifest.contentBase64, "base64").toString("utf8").match(/^---\n([\s\S]*?)\n---\n/);
  ok(frontMatter);
  const { metadata: { work } } = parse(frontMatter[1]!);
  equal(skill!.semanticVersion, "2.0.0");
  const validateInput = newWorkSkillSchemaValidator().compile(work.inputSchema);
  const validateOutput = newWorkSkillSchemaValidator().compile(work.outputSchema);
  equal(validateInput(base), true);
  const output = await run(base);
  equal(validateOutput(output), true);
  equal(validateOutput({ ...output, humanReviewRequired: false }), false);
});
