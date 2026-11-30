import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { InterviewAgendaInput, InterviewAgendaOutput } from "@repo/contracts/interview-agenda-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { parse } from "yaml";

const packId = "work-interview-agenda";
const packVersion = "2.0.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = InterviewAgendaInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { plan } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/plan.cjs'));",
      `const output = plan(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'interview-agenda-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["interview-agenda-draft.json"]);
  return InterviewAgendaOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-interview-agenda", minutesAvailable: 30, consentBriefingMinutes: 5,
  objectives: ["observe", "clarify"], questions: [
    { id: "a", objective: "observe", kind: "open-ended", minutes: 12 },
    { id: "b", objective: "clarify", kind: "open-ended", minutes: 13 },
    { id: "c", objective: "observe", kind: "leading", minutes: 30 },
  ],
};

test("counts open prompts and reserves briefing time at an exact agenda boundary", async () => {
  const result = await run(base);
  deepStrictEqual(result.openQuestionIds, ["a", "b"]);
  deepStrictEqual(result.excludedQuestionIds, ["c"]);
  deepStrictEqual(result.objectivesWithoutOpenPrompt, []);
  deepStrictEqual([result.status, result.durationMinutes, result.overflowMinutes], ["ready-for-facilitator-review", 30, 0]);
});
test("exposes excess duration, missing objectives and omitted consent briefing", async () => {
  equal((await run({ ...base, minutesAvailable: 29 })).overflowMinutes, 1);
  const gap = await run({ ...base, questions: base.questions.slice(0, 1) });
  deepStrictEqual(gap.objectivesWithoutOpenPrompt, ["clarify"]);
  equal(gap.status, "needs-revision");
  equal((await run({ ...base, consentBriefingMinutes: 0 })).status, "needs-revision");
});
test("rejects unknown prompt references and contact data", async () => {
  const invalid = await sandbox({ ...base, objectives: ["observe"] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => InterviewAgendaInput.parse({ ...base, invite: "invalid" }));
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
