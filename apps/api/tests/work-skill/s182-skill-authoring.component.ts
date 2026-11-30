import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { SkillAuthoringInput, SkillAuthoringOutput } from "@repo/contracts/skill-authoring-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-skill-authoring";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

const base = {
  syntheticOnly: true, intent: "Draft a unit conversion method", scope: "offline-review-draft",
  proposedId: "unit-conversion", requiredInputs: ["quantity", "quantity"], outputs: ["normalized-quantity"],
  requiredCapabilities: ["read-project-input"],
  checks: [
    { kind: "normal", ref: "case-normal" },
    { kind: "missing-required-input", ref: "case-missing" },
    { kind: "denied", ref: "case-denied" },
  ],
};
async function run(rawInput: unknown) {
  const input = SkillAuthoringInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
      `const output = review(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'skill-review-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["skill-review-draft.json"]);
  return SkillAuthoringOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
test("retains check references and consolidates the proposed contract for human review", async () => {
  const result = await run(base);
  equal(result.status, "ready-for-review");
  deepStrictEqual(result.specification.requiredInputs, ["quantity"]);
  deepStrictEqual(result.checkReferences, base.checks);
  equal(result.humanReviewRequired, true);
  equal(result.checksExecuted, false);
});
test("reports missing output, capability and safety checks in the offline artifact", async () => {
  const result = await run({ ...base, outputs: [], requiredCapabilities: [], checks: [] });
  equal(result.status, "needs-resolution");
  deepStrictEqual(result.gaps, ["no-output", "no-required-capability", "no-normal-check", "no-missing-input-check", "no-denial-check"]);
});
test("does not accept executable fields or non-synthetic input", () => {
  throws(() => SkillAuthoringInput.parse({ ...base, script: "noop" }));
  throws(() => SkillAuthoringInput.parse({ ...base, syntheticOnly: false }));
});
