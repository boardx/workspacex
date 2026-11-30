import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { CrmRecordReviewInput, CrmRecordReviewOutput } from "@repo/contracts/crm-record-review-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { parse } from "yaml";

const packId = "work-crm-record-review";
const packVersion = "2.0.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = CrmRecordReviewInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
      `const output = review(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'crm-record-review-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["crm-record-review-draft.json"]);
  return CrmRecordReviewOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-crm-record-review", asOfDay: 12 };
const row = (id: string, opportunityKey: string, amountMinor: number | null, expectedCloseDay: number | null,
  organizationKey = "team", stage = "open") => ({ id, organizationKey, opportunityKey, stage, amountMinor, expectedCloseDay });

test("quarantines duplicate composite keys without merging unrelated organizations", async () => {
  const output = await run({ ...base, rows: [row("one", "key", 0, 12), row("two", "key", 20, 12),
    row("unrelated", "key", 0, 12, "other-team")] });
  deepStrictEqual(output.duplicateGroups, [["one", "two"]]);
  deepStrictEqual(output.rows.map(item => item.state), ["quarantine", "quarantine", "usable"]);
});
test("distinguishes missing fields, past-due open records and valid zero amounts", async () => {
  const output = await run({ ...base, rows: [
    row("one", "a", null, 11), row("two", "b", 0, null), row("closed", "c", null, null, "team", "won"),
  ] });
  deepStrictEqual(output.rows.map(item => item.issues), [["missing-open-amount", "past-due"], ["missing-close-day"], []]);
  equal(output.humanReviewRequired, true);
});
test("rejects repeated record identities and validates actual package contracts strictly", async () => {
  const first = row("one", "a", 0, 12);
  const invalid = await sandbox({ ...base, rows: [first, first] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => CrmRecordReviewInput.parse({ ...base, rows: [first], patch: true }));
  const manifest = skill!.files.find(file => file.path === "SKILL.md");
  ok(manifest);
  const frontMatter = Buffer.from(manifest.contentBase64, "base64").toString("utf8").match(/^---\n([\s\S]*?)\n---\n/);
  ok(frontMatter);
  const { metadata: { work } } = parse(frontMatter[1]!);
  const request = { ...base, rows: [first] };
  equal(skill!.semanticVersion, "2.0.0");
  equal(newWorkSkillSchemaValidator().compile(work.inputSchema)(request), true);
  equal(newWorkSkillSchemaValidator().compile(work.outputSchema)(await run(request)), true);
});
