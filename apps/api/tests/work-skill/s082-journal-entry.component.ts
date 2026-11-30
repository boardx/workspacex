import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { JournalEntryInput, JournalEntryOutput } from "@repo/contracts/journal-entry-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-journal-entry";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/draft.cjs");
ok(method);

type Input = ReturnType<typeof JournalEntryInput.parse>;
const period = "2026-10";
const line = (lineId: string, side: "debit" | "credit", amountMinorUnits: string | null, accountCode: string | null = "synthetic-" + side) =>
  ({ lineId, side, amountMinorUnits, accountCode, evidenceId: "source-" + lineId });
const input = (lines: Input["lines"]): Input => ({ syntheticOnly: true, currency: "USD", period, lines });

const invoke = (raw: unknown) => {
  const input = JournalEntryInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { draft } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/draft.cjs'));",
      `const output = draft(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'journal.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["journal.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = JournalEntryOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S082_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S082_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("balances exact minor units and retains evidence for every line without posting", async () => {
  const amount = "999999999999999999";
  const lines = [line("debit-a", "debit", amount), line("debit-b", "debit", amount),
    line("credit-a", "credit", amount), line("credit-b", "credit", amount)];
  const output = await run("balanced", input(lines));
  deepStrictEqual(output.lines, lines);
  equal(output.knownDebitMinorUnits, "1999999999999999998");
  equal(output.knownCreditMinorUnits, "1999999999999999998");
  equal(output.deltaMinorUnits, "0");
  equal(output.status, "balanced-draft");
  equal(output.requiresHumanReview, true);
  equal(output.posted, false);
});

test("reports signed difference without fabricating an offset", async () => {
  const output = await run("unbalanced", input([line("debit", "debit", "35"), line("credit", "credit", "40")]));
  equal(output.status, "unbalanced");
  equal(output.deltaMinorUnits, "-5");
  equal(output.lines.length, 2);
  equal(output.posted, false);
});

test("keeps incomplete accounts and amounts explicit, and distinguishes a known zero", async () => {
  const output = await run("incomplete", input([
    line("unknown-account", "debit", "50", null), line("unknown-amount", "credit", null),
    line("known-zero", "credit", "0"),
  ]));
  equal(output.status, "incomplete");
  equal(output.knownDebitMinorUnits, "50");
  equal(output.knownCreditMinorUnits, "0");
  equal(output.deltaMinorUnits, null);
  deepStrictEqual(output.missing, [
    { lineId: "unknown-account", fields: ["accountCode"] }, { lineId: "unknown-amount", fields: ["amountMinorUnits"] },
  ]);
  const missingAccount = await run("account-unverified", input([line("debit", "debit", "35", null), line("credit", "credit", "35")]));
  equal(missingAccount.status, "incomplete");
  equal(missingAccount.deltaMinorUnits, "0");
});

test("does not treat an all-zero batch as a balanced activity draft", async () => {
  const output = await run("all-zero", input([line("debit", "debit", "0"), line("credit", "credit", "0")]));
  equal(output.status, "no-positive-activity");
  equal(output.deltaMinorUnits, "0");
});

test("rejects duplicate line IDs without producing an artifact", async () => {
  const result = await invoke(input([line("reused", "debit", "1"), line("reused", "credit", "1")]));
  equal(result.exitCode, 1);
  match(result.stderr, /S082_DUPLICATE_LINE/);
  deepStrictEqual(result.files, []);
});

test("rejects malformed and non-synthetic input at the machine contract", () => {
  const valid = input([line("debit", "debit", "35"), line("credit", "credit", "35")]);
  for (const candidate of [
    { ...valid, syntheticOnly: false }, { ...valid, currency: "EUR" }, { ...valid, period: "2026-13" },
    ...["-1", "01", "1.25", "1e3", 1].map(amountMinorUnits => ({ ...valid, lines: [valid.lines[0], { ...valid.lines[1], amountMinorUnits }] })),
  ]) equal(JournalEntryInput.safeParse(candidate).success, false);
});
