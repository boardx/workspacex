import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { CashFlowForecastInput, CashFlowForecastOutput } from "@repo/contracts/cash-flow-forecast-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-cash-flow-forecast";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/forecast.cjs");
ok(method);

type Input = ReturnType<typeof CashFlowForecastInput.parse>;
const forecastInput = {
  syntheticOnly: true, currency: "USD", startDate: "2026-10-01", endDate: "2026-10-31",
  opening: { evidenceId: "cash-opening", amountMinorUnits: "100" },
  scenarios: { base: [], downside: [] },
} satisfies Input;
const movement = (id: string, date: string, netMinorUnits: string | null) => ({ id, date, netMinorUnits, evidenceId: "source-" + id });

const invoke = (raw: unknown) => {
  const input = CashFlowForecastInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { forecast } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/forecast.cjs'));",
      `const output = forecast(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'forecast.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["forecast.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = CashFlowForecastOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S081_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S081_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("sorts movement dates, combines same-day evidence and distinguishes downside shortfall", async () => {
  const base = [movement("later", "2026-10-28", "50"), movement("rent", "2026-10-03", "-120"),
    movement("offset", "2026-10-03", "25")];
  const downside = [base[0]!, base[1]!];
  const output = await run("scenarios", { ...forecastInput, scenarios: { base, downside } });
  deepStrictEqual(output.scenarios.base.dates.map(item => item.date), ["2026-10-01", "2026-10-03", "2026-10-28", "2026-10-31"]);
  deepStrictEqual(output.scenarios.base.dates[1], {
    date: "2026-10-03", netMinorUnits: "-95", closingBalanceMinorUnits: "5",
    movementEvidence: ["source-rent", "source-offset"], missingMovementIds: [],
  });
  equal(output.scenarios.base.dates.at(-1)?.closingBalanceMinorUnits, "55");
  equal(output.scenarios.base.firstKnownNegativeDate, null);
  equal(output.scenarios.downside.firstKnownNegativeDate, "2026-10-03");
  equal(output.scenarios.downside.dates.at(-1)?.closingBalanceMinorUnits, "30");
  equal(output.requiresHumanDecision, true);
});

test("retains known net after an unknown dated movement without fabricating a balance", async () => {
  const early = movement("debit", "2026-10-02", "-101");
  const unknown = movement("missing", "2026-10-03", null);
  const late = movement("later", "2026-10-10", "500");
  const output = await run("unknown", { ...forecastInput, scenarios: { base: [early, unknown, late], downside: [] } });
  deepStrictEqual(output.scenarios.base.dates[2]?.missingMovementIds, ["missing"]);
  equal(output.scenarios.base.dates[2]?.netMinorUnits, null);
  equal(output.scenarios.base.dates[3]?.netMinorUnits, "500");
  equal(output.scenarios.base.dates[3]?.closingBalanceMinorUnits, null);
  equal(output.scenarios.base.complete, false);
  equal(output.scenarios.base.firstKnownNegativeDate, "2026-10-02");
  equal(output.scenarios.downside.complete, true);
});

test("uses exact minor units beyond Number precision and retains a known zero", async () => {
  const huge = "999999999999999999";
  const output = await run("exact", {
    ...forecastInput, opening: { amountMinorUnits: huge, evidenceId: "exact-opening" },
    scenarios: { base: [movement("amount", forecastInput.startDate, huge), movement("zero", "2026-10-25", "0")], downside: [] },
  });
  equal(output.scenarios.base.dates[0]?.closingBalanceMinorUnits, "1999999999999999998");
  equal(output.scenarios.base.dates[1]?.netMinorUnits, "0");
  deepStrictEqual(output.scenarios.base.dates[1]?.missingMovementIds, []);
});

test("an unknown opening balance leaves even otherwise complete scenarios unresolved", async () => {
  const output = await run("opening-unknown", { ...forecastInput, opening: { ...forecastInput.opening, amountMinorUnits: null } });
  equal(output.scenarios.base.complete, false);
  ok(output.scenarios.base.dates.every(item => item.netMinorUnits === "0" && item.closingBalanceMinorUnits === null));
});

test("rejects duplicate, out-of-horizon or impossible calendar entries before writing", async () => {
  for (const [rows, reason] of [
    [[movement("same", "2026-10-05", "1"), movement("same", "2026-10-09", "2")], /S081_DUPLICATE_MOVEMENT/],
    [[movement("late", "2026-11-01", "1")], /S081_MOVEMENT_OUTSIDE_HORIZON/],
    [[movement("invalid", "2026-02-30", "1")], /S081_INVALID_DATE/],
  ] as const) {
    const result = await invoke({ ...forecastInput, scenarios: { base: rows, downside: [] } });
    equal(result.exitCode, 1);
    match(result.stderr, reason);
    deepStrictEqual(result.files, []);
  }
});

test("fails closed on a horizon longer than one year and rejects inexact wire values", async () => {
  const invalid = await invoke({ ...forecastInput, endDate: "2028-01-01" });
  equal(invalid.exitCode, 1);
  match(invalid.stderr, /S081_INVALID_HORIZON/);
  deepStrictEqual(invalid.files, []);
  for (const input of [
    { ...forecastInput, syntheticOnly: false },
    { ...forecastInput, currency: "EUR" },
    ...[100, "01", "1.25", "1e3", "-0"].map(amountMinorUnits => ({ ...forecastInput, opening: { ...forecastInput.opening, amountMinorUnits } })),
  ]) equal(CashFlowForecastInput.safeParse(input).success, false);
});
