import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { AccountMilestonesInput, AccountMilestonesOutput } from "@repo/contracts/account-milestones-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { parse } from "yaml";

const packId = "work-account-milestones";
const packVersion = "2.0.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = AccountMilestonesInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
      `const output = review(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'account-milestones-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["account-milestones-draft.json"]);
  return AccountMilestonesOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-account-milestone-review" };
const item = (id: string, complete: boolean, dependsOn: string[] = [], roleRef: string | null = "internal-role") =>
  ({ id, complete, dependsOn, roleRef });
test("surfaces transitive incomplete prerequisites even behind a reportedly complete milestone", async () => {
  const result = await run({ ...base, milestones: [
    item("launch", false, ["review"]), item("review", true, ["draft"]), item("draft", false), item("uncited", false, [], null),
  ] });
  deepStrictEqual(result.milestones.map(row => [row.status, row.incompleteDependencies]), [
    ["blocked", ["draft"]], ["completion-conflict", ["draft"]], ["ready-for-review", []], ["missing-role", []],
  ]);
  equal(result.humanReviewRequired, true);
});
test("rejects cyclic, unknown and external action requests", async () => {
  for (const target of ["self", "unknown"]) {
    const invalid = await sandbox({ ...base, milestones: [item("self", false, [target])] });
    ok(invalid.exitCode !== 0);
    deepStrictEqual(invalid.files, []);
  }
  throws(() => AccountMilestonesInput.parse({ ...base, milestones: [item("self", false)], send: true }));
});
test("compiles exact input and output under the normal strict schema compiler", async () => {
  const manifest = skill!.files.find(file => file.path === "SKILL.md");
  ok(manifest);
  const frontMatter = Buffer.from(manifest.contentBase64, "base64").toString("utf8").match(/^---\n([\s\S]*?)\n---\n/);
  ok(frontMatter);
  const { metadata: { work } } = parse(frontMatter[1]!);
  equal(skill!.semanticVersion, "2.0.0");
  const request = { ...base, milestones: [item("done", true)] };
  const output = await run(request);
  equal(output.milestones[0]?.status, "complete");
  equal(newWorkSkillSchemaValidator().compile(work.inputSchema)(request), true);
  equal(newWorkSkillSchemaValidator().compile(work.outputSchema)(output), true);
});
