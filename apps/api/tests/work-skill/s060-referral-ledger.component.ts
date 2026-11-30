import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { ReferralLedgerInput, ReferralLedgerOutput } from "@repo/contracts/referral-ledger-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-referral-ledger";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = ReferralLedgerInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { reconcile } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/reconcile.cjs'));",
      `const output = reconcile(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'referral-ledger-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["referral-ledger-draft.json"]);
  return ReferralLedgerOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const event = (id: string, referralCode: string | null, conversion = true, evidenceRef: string | null = id) =>
  ({ id, referralCode, conversion, evidenceRef });
const base = { syntheticOnly: true, scope: "offline-referral-ledger" };
test("deduplicates equivalent events and refuses ambiguous attribution on conflicts", async () => {
  const output = await run({ ...base, events: [
    event("same", "first"), event("same", "first"), event("conflict", "first"), event("conflict", "second"),
  ] });
  deepStrictEqual(output.repeatedEventIds, ["same", "conflict"]);
  deepStrictEqual(output.events, [
    { id: "same", referralCode: "first", status: "attributed" },
    { id: "conflict", referralCode: null, status: "conflicting-record" },
  ]);
  equal(output.humanReviewRequired, true);
});
test("distinguishes unconverted events from unknown attribution", async () => {
  const result = await run({ ...base, events: [
    event("no-conversion", null, false), event("missing-code", null), event("missing-citation", "first", true, null),
  ] });
  deepStrictEqual(result.events.map(row => row.status), ["not-converted", "missing-evidence", "missing-evidence"]);
});
test("rejects rewards and identity fields", () => {
  throws(() => ReferralLedgerInput.parse({ ...base, events: [{ ...event("one", "first"), email: "fixture@example.invalid" }] }));
  throws(() => ReferralLedgerInput.parse({ ...base, events: [event("one", "first")], reward: true }));
});
