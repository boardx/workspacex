import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { AdoptionEnablementInput, AdoptionEnablementOutput } from "@repo/contracts/adoption-enablement-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-adoption-enablement";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = AdoptionEnablementInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { plan } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/plan.cjs'));",
      `const output = plan(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'adoption-enablement-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["adoption-enablement-draft.json"]);
  return AdoptionEnablementOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const topics = ["permitted-use", "privacy", "review-and-escalation", "safe-practice"] as const;
const base = {
  syntheticOnly: true, scope: "facilitated-training", minutesAvailable: 50,
  modules: topics.map(topic => ({ id: topic, topic, minutes: 10, guideRef: topic + "-guide" })),
};

test("preserves facilitator order, cited guides and total duration", async () => {
  const result = await run(base);
  equal(result.status, "ready-for-facilitator-review");
  equal(result.durationMinutes, 40);
  equal(result.overByMinutes, 0);
  deepStrictEqual(result.agenda, base.modules);
  deepStrictEqual(result.uncoveredTopics, []);
  equal(result.humanReviewRequired, true);
});

test("reports overflow independently and counts an uncited topic as uncovered", async () => {
  const result = await run({ ...base, minutesAvailable: 29, modules: [
    ...base.modules.slice(0, 3), { ...base.modules[3], guideRef: null },
  ] });
  equal(result.status, "needs-revision");
  equal(result.overByMinutes, 11);
  deepStrictEqual(result.uncoveredTopics, ["safe-practice"]);
  deepStrictEqual(result.modulesMissingGuides, ["safe-practice"]);
});

test("rejects duplicate modules and disallows HR decisions or records in the input", async () => {
  const result = await sandbox({ ...base, modules: [base.modules[0], base.modules[0]] });
  ok(result.exitCode !== 0);
  deepStrictEqual(result.files, []);
  throws(() => AdoptionEnablementInput.parse({ ...base, decisions: [] }));
});
