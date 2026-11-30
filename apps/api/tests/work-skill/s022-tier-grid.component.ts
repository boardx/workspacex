import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { TierGridInput, TierGridOutput } from "@repo/contracts/tier-grid-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { parse } from "yaml";

const packId = "work-tier-grid";
const packVersion = "2.0.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = TierGridInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { classify } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/classify.cjs'));",
      `const output = classify(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'tier-grid-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["tier-grid-draft.json"]);
  return TierGridOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const axis = [{ weight: 6, points: 6 }, { weight: 4, points: 0 }];
const base = { syntheticOnly: true, scope: "offline-company-tier-grid", fit: axis, engagement: axis, hardDisqualification: false };
test("handles exact cutoff, normalizes missing weight and preserves hard exclusion", async () => {
  for (const [input, scores] of [
    [base, [6, 6, "A"]],
    [{ ...base, hardDisqualification: true }, [5, 6, "C"]],
    [{ ...base, fit: [{ weight: 6, points: 4 }, { weight: 4, points: null }] }, [40 / 6, 6, "A"]],
  ] as const) {
    const output = await run(input);
    deepStrictEqual([output.fit.score, output.engagement.score, output.tier], scores);
  }
});
test("distinguishes unqueried weight from explicit zero and rejects invalid weights", async () => {
  const unknown = await run({ ...base, fit: [{ weight: 6, points: null }, { weight: 4, points: 4 }] });
  deepStrictEqual(unknown.fit, { availableWeight: 4, score: null });
  equal(unknown.tier, "unscorable");
  const invalid = await sandbox({ ...base, fit: [{ weight: 5, points: 6 }, { weight: 5, points: 3 }] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => TierGridInput.parse({ ...base, accountId: "test" }));
});
test("strictly compiles the immutable packaged schemas and validates actual output", async () => {
  const manifest = skill!.files.find(file => file.path === "SKILL.md");
  ok(manifest);
  const frontMatter = Buffer.from(manifest.contentBase64, "base64").toString("utf8").match(/^---\n([\s\S]*?)\n---\n/);
  ok(frontMatter);
  const { metadata: { work } } = parse(frontMatter[1]!);
  equal(skill!.semanticVersion, "2.0.0");
  equal(newWorkSkillSchemaValidator().compile(work.inputSchema)(base), true);
  equal(newWorkSkillSchemaValidator().compile(work.outputSchema)(await run(base)), true);
});
