import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { CampaignPlanInput, CampaignPlanOutput } from "@repo/contracts/campaign-plan-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-campaign-plan";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = CampaignPlanInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { plan } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/plan.cjs'));",
      `const output = plan(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'campaign-plan-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["campaign-plan-draft.json"]);
  return CampaignPlanOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const phase = (id: string, durationDays: number, estimatedCostMinor: number | null, dependsOn: string[] = []) =>
  ({ id, durationDays, estimatedCostMinor, dependsOn });
const base = {
  syntheticOnly: true, scope: "offline-campaign-plan", budgetMinor: 400, targetDays: 10,
  phases: [phase("review", 3, 100, ["copy", "design"]), phase("copy", 4, 100), phase("design", 7, 200)],
};

test("uses the longest independent dependency path and retains a plan exactly at both limits", async () => {
  const output = await run(base);
  deepStrictEqual(output.phaseWindows.map(row => [row.id, row.startDay, row.endDayExclusive]),
    [["review", 7, 10], ["copy", 0, 4], ["design", 0, 7]]);
  equal(output.knownCostMinor, 400);
  equal(output.status, "ready-for-review");
  equal(output.humanReviewRequired, true);
});
test("does not treat incomplete cost evidence as a known total or ignore exceeding windows", async () => {
  const input = { ...base, phases: [phase("review", 3, null, ["copy"]), phase("copy", 7, 201)] };
  const output = await run(input);
  deepStrictEqual(output.missingCosts, ["review"]);
  equal(output.knownCostMinor, 201);
  equal(output.status, "needs-cost-input");
  const overflow = await run({ ...input, targetDays: 9, budgetMinor: 200 });
  equal(overflow.status, "needs-revision");
  equal(overflow.exceedsBudget, true);
  equal(overflow.exceedsTargetDays, true);
});
test("rejects cycles and missing dependencies before publishing a draft", async () => {
  for (const phases of [[phase("one", 1, 1, ["one"])], [phase("one", 1, 1, ["missing"])]]) {
    const invalid = await sandbox({ ...base, phases });
    ok(invalid.exitCode !== 0);
    deepStrictEqual(invalid.files, []);
  }
  throws(() => CampaignPlanInput.parse({ ...base, schedule: true }));
});
