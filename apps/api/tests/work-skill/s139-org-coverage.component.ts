import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { OrgCoverageInput, OrgCoverageOutput } from "@repo/contracts/org-coverage-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-org-coverage";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = OrgCoverageInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
      `const output = review(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'org-coverage-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["org-coverage-draft.json"]);
  return OrgCoverageOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-unit-responsibilities", processes: ["intake", "handoff"], units: ["east", "west"] };
const assignment = (process: string, unit: string, role: string, evidenceRef: string | null = unit) => ({ process, unit, role, evidenceRef });

test("collapses duplicate citations while preserving roles and uncited gaps", async () => {
  const result = await run({ ...base, responsibilities: [
    assignment("intake", "east", "accountable"), assignment("intake", "east", "accountable", "confirmed"),
    assignment("intake", "west", "executor"), assignment("handoff", "east", "accountable", null),
  ] });
  deepStrictEqual(result.processes, [
    { id: "intake", accountableUnits: ["east"], executionUnits: ["west"], issues: [] },
    { id: "handoff", accountableUnits: [], executionUnits: [], issues: ["missing-accountable-unit", "missing-execution-unit", "uncited-responsibility"] },
  ]);
  equal(result.humanReviewRequired, true);
});
test("shows conflicting documented accountability rather than choosing an owner", async () => {
  const result = await run({ ...base, responsibilities: [assignment("intake", "east", "accountable"),
    assignment("intake", "west", "accountable"), assignment("intake", "east", "executor")] });
  deepStrictEqual(result.processes[0]?.accountableUnits, ["east", "west"]);
  deepStrictEqual(result.processes[0]?.issues, ["multiple-accountable-units"]);
});
test("rejects undocumented unit references and personnel fields", async () => {
  const invalid = await sandbox({ ...base, responsibilities: [assignment("intake", "other", "executor")] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => OrgCoverageInput.parse({ ...base, responsibilities: [{ ...assignment("intake", "east", "executor"), personId: "fixture" }] }));
});
