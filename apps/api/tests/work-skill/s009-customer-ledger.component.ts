import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { CustomerLedgerInput, CustomerLedgerOutput } from "@repo/contracts/customer-ledger-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { parse } from "yaml";

const packId = "work-customer-ledger";
const packVersion = "2.0.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = CustomerLedgerInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { collect } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/collect.cjs'));",
      `const output = collect(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'customer-ledger-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["customer-ledger-draft.json"]);
  return CustomerLedgerOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-customer-evidence-ledger" };
const row = (id: string, account: string, evidenceRef: string | null, consent = "approved-fixture", origin = "direct") =>
  ({ id, account, evidenceRef, consent, origin });
test("groups repeat direct observations by account and removes duplicate references", async () => {
  const result = await run({ ...base, observations: [
    row("one", "sample-a", "interview"), row("two", "sample-a", "interview"),
    row("three", "sample-a", "form"), row("four", "sample-b", "call"),
  ] });
  deepStrictEqual(result.customers, [{ account: "sample-a", directRefs: ["interview", "form"] }, { account: "sample-b", directRefs: ["call"] }]);
  equal(result.humanReviewRequired, true);
});
test("does not expose excluded identifiers and separates missing evidence and non-direct sources", async () => {
  const result = await run({ ...base, observations: [
    row("one", "withheld-example", "hidden", "withheld"), row("two", "unconfirmed-example", "private", "unknown"),
    row("three", "model-example", "synthetic", "approved-fixture", "simulated"),
    row("four", "uncited-example", null),
  ] });
  deepStrictEqual(result.customers, []);
  deepStrictEqual(result.exclusions, { consentUnavailable: 2, nonDirect: 1, missingEvidence: 1 });
});
test("rejects duplicate observations and raw quotes", async () => {
  const example = row("one", "sample-a", "interview");
  const invalid = await sandbox({ ...base, observations: [example, example] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => CustomerLedgerInput.parse({ ...base, observations: [{ ...example, rawQuote: "placeholder" }] }));
});

test("compiles both exact packaged contracts with the normal strict gate compiler", async () => {
  const manifest = skill!.files.find(file => file.path === "SKILL.md");
  ok(manifest);
  const frontMatter = Buffer.from(manifest.contentBase64, "base64").toString("utf8").match(/^---\n([\s\S]*?)\n---\n/);
  ok(frontMatter);
  const { metadata: { work } } = parse(frontMatter[1]!);
  equal(skill!.semanticVersion, "2.0.0");
  const request = { ...base, observations: [row("first", "sample-a", "interview")] };
  const validateInput = newWorkSkillSchemaValidator().compile(work.inputSchema);
  const validateOutput = newWorkSkillSchemaValidator().compile(work.outputSchema);
  equal(validateInput(request), true);
  equal(validateInput({ ...request, observations: [{ ...request.observations[0], consent: "assumed" }] }), false);
  const response = await run(request);
  equal(validateOutput(response), true);
  equal(validateOutput({ ...response, humanReviewRequired: false }), false);
});
