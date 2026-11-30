import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PilotPriorityInput, PilotPriorityOutput } from "@repo/contracts/pilot-priority-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { parse } from "yaml";

const packId = "work-pilot-priority";
const packVersion = "1.0.2";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = PilotPriorityInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { plan } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/plan.cjs'));",
      `const output = plan(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'pilot-priority-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["pilot-priority-draft.json"]);
  return PilotPriorityOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const effort = { hours: 12, basis: "owner-stated", ref: "estimate" };
const candidate = { id: "one", rootCauseId: "root", disposition: "accepted-fixture", confidence: "provisional", effort, impact: 12 };
const base = { syntheticOnly: true, mode: "plan-from-rca", rootCauseIds: ["root"], maxConcurrentPilots: 3, activePilots: 2 };
test("orders measurable candidates by exact ratio and accounts for existing pilot slots", async () => {
  const candidates = [candidate, { ...candidate, id: "two", impact: 15 },
    { ...candidate, id: "three", impact: 16, effort: { ...effort, hours: 13 } }];
  const output = await run({ ...base, candidates });
  equal(output.availableSlots, 1);
  deepStrictEqual(output.ranked.map(row => [row.id, row.numerator, row.denominator, row.disposition]), [
    ["two", 30, 12, "proposed-pilot"], ["three", 32, 13, "queued"], ["one", 24, 12, "queued"],
  ]);
  equal(output.humanDecisionRequired, true);
});
test("only allocates to accepted grounded candidates and does not rank missing effort", async () => {
  const output = await run({ ...base, activePilots: 3, candidates: [
    { ...candidate, id: "unrooted", rootCauseId: null }, { ...candidate, id: "undecided", disposition: "not-screened" },
    { ...candidate, id: "unmeasured", effort: null }, candidate,
  ] });
  equal(output.availableSlots, 0);
  deepStrictEqual(output.held.map(row => row.reason), ["ungrounded", "not-accepted", "missing-priority-input"]);
  equal(output.ranked[0]?.disposition, "queued");
});
test("positive and refusal outputs run under the strict scoped immutable artifact", async () => {
  const request = { ...base, candidates: [candidate] };
  const invalid = await sandbox({ ...base, candidates: [candidate, candidate] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => PilotPriorityInput.parse({ ...request, activate: true }));
  const manifest = skill!.files.find(file => file.path === "SKILL.md");
  ok(manifest);
  const frontMatter = Buffer.from(manifest.contentBase64, "base64").toString("utf8").match(/^---\n([\s\S]*?)\n---\n/);
  ok(frontMatter);
  const { metadata: { work } } = parse(frontMatter[1]!);
  equal(skill!.semanticVersion, "1.0.2");
  equal(newWorkSkillSchemaValidator().compile(work.inputSchema)(request), true);
  equal(newWorkSkillSchemaValidator().compile(work.outputSchema)(await run(request)), true);
});
