import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { TreasuryReserveInput, TreasuryReserveOutput } from "@repo/contracts/treasury-reserve-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-treasury-planning";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/reserve.cjs");
ok(method);

type Input = ReturnType<typeof TreasuryReserveInput.parse>;
type Access = Input["periods"][number]["facility"]["access"];
const row = (month: string, cash: string | null, restricted: string | null, target: string | null, limit: string | null, access: Access) => ({
  month, unrestrictedCash: { minorUnits: cash, evidenceId: "cash-" + month },
  restrictedCash: { minorUnits: restricted, evidenceId: "restricted-" + month },
  reserveTarget: { minorUnits: target, evidenceId: "reserve-" + month },
  facility: { minorUnits: limit, access, evidenceId: "facility-" + month },
});
const input = (periods: Input["periods"]): Input => ({ syntheticOnly: true, currency: "USD", periods });

const invoke = (raw: unknown) => {
  const input = TreasuryReserveInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { reserve } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/reserve.cjs'));",
      `const output = reserve(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'reserve.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["reserve.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = TreasuryReserveOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S092_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S092_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("preserves evidence and reports cash-only shortfall separately from supplemental coverage", async () => {
  const periods = [row("2026-09", "40", "90", "60", "35", "available"), row("2026-10", "60", "1", "60", "0", "available")];
  const output = await run("coverage", input(periods));
  deepStrictEqual(output.periods.map(period => period.evidence), periods);
  deepStrictEqual(output.periods[0]?.cashOnly, { status: "shortfall", headroomMinorUnits: "-20" });
  deepStrictEqual(output.periods[0]?.cashPlusFacility, { status: "covered", headroomMinorUnits: "15" });
  deepStrictEqual(output.periods[1]?.cashOnly, { status: "covered", headroomMinorUnits: "0" });
  equal(output.requiresHumanReview, true);
});

test("unavailable credit is excluded and unknown access or amount is unresolved", async () => {
  const output = await run("facilities", input([
    row("2026-09", "40", "90", "60", "100000", "unavailable"),
    row("2026-10", "40", null, "60", "100000", "unknown"),
    row("2026-11", "40", "90", "60", null, "available"),
  ]));
  deepStrictEqual(output.periods.map(period => [period.cashOnly.status,
    period.knownAvailableFacilityMinorUnits, period.cashPlusFacility.status]), [
    ["shortfall", "0", "shortfall"], ["shortfall", null, "unverifiable"], ["shortfall", null, "unverifiable"],
  ]);
});

test("leaves unknown cash or target unresolved and calculates exact large values", async () => {
  const output = await run("precision", input([
    row("2026-09", null, "90", "60", "35", "available"),
    row("2026-10", "0", "90", null, "35", "available"),
    row("2026-11", "999999999999999999", "90", "0", "999999999999999999", "available"),
  ]));
  equal(output.periods[0]?.cashOnly.headroomMinorUnits, null);
  equal(output.periods[1]?.cashPlusFacility.headroomMinorUnits, null);
  equal(output.periods[2]?.cashPlusFacility.headroomMinorUnits, "1999999999999999998");
});

test("duplicate months fail before writing a draft", async () => {
  const result = await invoke(input([
    row("2026-09", "1", "0", "1", "0", "unavailable"), row("2026-09", "2", "0", "1", "0", "unavailable"),
  ]));
  equal(result.exitCode, 1);
  match(result.stderr, /S092_DUPLICATE_MONTH/);
  deepStrictEqual(result.files, []);
});

test("rejects malformed amounts, currency and months, and nonsynthetic input", () => {
  const valid = input([row("2026-09", "1", "0", "1", "0", "unavailable")]);
  for (const sample of [
    { ...valid, syntheticOnly: false }, { ...valid, currency: "EUR" },
    input([row("2026-13", "1", "0", "1", "0", "unavailable")]),
    ...["-1", "01", "1.2", "1e2"].map(value => input([row("2026-09", value, "0", "1", "0", "unavailable")])),
  ]) equal(TreasuryReserveInput.safeParse(sample).success, false);
});
