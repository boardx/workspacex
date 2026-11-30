import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PilotCountermetricInput, PilotCountermetricOutput } from "@repo/contracts/pilot-countermetric-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { parse } from "yaml";

const packId = "work-pilot-countermetric";
const packVersion = "1.0.1";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = PilotCountermetricInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
      `const output = review(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'pilot-countermetric-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["pilot-countermetric-draft.json"]);
  return PilotCountermetricOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const metric = (direction: string, baseline: number | null, observed: number | null, sourceRef: string) =>
  ({ direction, baseline, observed, sourceRef });
const base = { syntheticOnly: true, mode: "review-pilot", pilotId: "pilot",
  primary: metric("higher-better", 10, 13, "primary-capture"),
  counter: metric("lower-better", 4, 5, "counter-capture"),
};
test("rejects the standardization check when primary improves but countermetric worsens", async () => {
  const output = await run(base);
  deepStrictEqual([output.primary.directionalDelta, output.counter?.directionalDelta], [3,-1]);
  equal(output.observation, "counter-metric-worse");
  equal(output.meetsStandardizeIf, false);
  equal(output.humanDecisionRequired, true);
});
test("keeps missing data unknown and favorable arithmetic pending a real decision", async () => {
  const missing = await run({ ...base, counter: null });
  equal(missing.observation, "insufficient-data");
  equal(missing.meetsStandardizeIf, "cannot-assess");
  const favorable = await run({ ...base, counter: metric("lower-better", 4, 0, "counter-capture") });
  equal(favorable.counter?.directionalDelta, 4);
  equal(favorable.observation, "review-checks-met");
  equal(favorable.meetsStandardizeIf, "cannot-assess");
});
test("compiles immutable strict package schemas and refuses approval fields", async () => {
  const manifest = skill!.files.find(file => file.path === "SKILL.md");
  ok(manifest);
  const frontMatter = Buffer.from(manifest.contentBase64, "base64").toString("utf8").match(/^---\n([\s\S]*?)\n---\n/);
  ok(frontMatter);
  const { metadata: { work } } = parse(frontMatter[1]!);
  equal(skill!.semanticVersion, "1.0.1");
  const checkInput = newWorkSkillSchemaValidator().compile(work.inputSchema);
  equal(checkInput(base), true);
  equal(checkInput({ ...base, approved: true }), false);
  const checkOutput = newWorkSkillSchemaValidator().compile(work.outputSchema);
  equal(checkOutput(await run(base)), true);
});
