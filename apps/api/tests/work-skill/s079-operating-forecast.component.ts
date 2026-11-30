import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { OperatingForecastInput, OperatingForecastOutput } from "@repo/contracts/operating-forecast-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-fp-and-a-forecast";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/forecast.cjs");
ok(method);

type Input = ReturnType<typeof OperatingForecastInput.parse>;
const driver = (month: string, scenario: "base" | "downside", values: Array<string | null>): Input["drivers"][number] => {
  const observed = (index: number, field: string) => ({ value: values[index]!, evidenceId: `${month}-${scenario}-${field}` });
  return { month, scenario, unitVolume: observed(0, "units"), unitPrice: observed(1, "price"),
    variableCostPerUnit: observed(2, "variable"), fixedCost: observed(3, "fixed") };
};
const input = (drivers: Input["drivers"]): Input => ({ syntheticOnly: true, currency: "USD", drivers });

const invoke = (raw: unknown) => {
  const input = OperatingForecastInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { forecast } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/forecast.cjs'));",
      `const output = forecast(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'operating.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["operating.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = OperatingForecastOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S079_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S079_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("keeps scenarios and months distinct and calculates profit, loss and break-even", async () => {
  const drivers = [
    driver("2026-10", "base", ["100", "30", "20", "500"]),
    driver("2026-10", "downside", ["30", "30", "20", "500"]),
    driver("2026-11", "base", ["50", "30", "20", "500"]),
  ];
  const output = await run("scenarios", input(drivers));
  deepStrictEqual(output.rows.map(row => [row.revenueMinorUnits, row.totalVariableCostMinorUnits,
    row.operatingResultMinorUnits, row.status]),
    [["3000", "2000", "500", "profit"], ["900", "600", "-200", "loss"], ["1500", "1000", "0", "break-even"]]);
  deepStrictEqual(output.rows.map(row => row.drivers), drivers);
  equal(output.requiresHumanReview, true);
});

test("preserves unknown drivers while keeping independently computable amounts", async () => {
  const outcome = await run("unknown", input([
    driver("2026-10", "base", ["10", "30", "20", null]),
    driver("2026-10", "downside", ["10", null, "20", "10"]),
    driver("2026-11", "base", [null, "30", "20", "10"]),
  ]));
  deepStrictEqual(outcome.rows.map(row => [row.revenueMinorUnits, row.totalVariableCostMinorUnits,
    row.operatingResultMinorUnits, row.status, row.missingDrivers]), [
    ["300", "200", null, "unverifiable", ["fixedCost"]],
    [null, "200", null, "unverifiable", ["unitPrice"]],
    [null, null, null, "unverifiable", ["unitVolume"]],
  ]);
});

test("computes exact above-Number values and treats zero as known", async () => {
  const outcome = await run("precision", input([
    driver("2026-10", "base", ["3", "999999999999999999", "0", "1"]),
    driver("2026-11", "base", ["0", "999999999999999999", "1", "1"]),
  ]));
  equal(outcome.rows[0]?.revenueMinorUnits, "2999999999999999997");
  equal(outcome.rows[0]?.operatingResultMinorUnits, "2999999999999999996");
  equal(outcome.rows[1]?.revenueMinorUnits, "0");
  equal(outcome.rows[1]?.operatingResultMinorUnits, "-1");
  deepStrictEqual(outcome.rows[1]?.missingDrivers, []);
});

test("rejects duplicate scenario-months without an artifact", async () => {
  const result = await invoke(input([
    driver("2026-10", "base", ["3", "1", "0", "1"]), driver("2026-10", "base", ["10", "1", "0", "1"]),
  ]));
  equal(result.exitCode, 1);
  match(result.stderr, /S079_DUPLICATE_SCENARIO_MONTH/);
  deepStrictEqual(result.files, []);
});

test("rejects malformed periods, amounts, currencies and nonsynthetic input", () => {
  const valid = input([driver("2026-10", "base", ["3", "1", "0", "1"])]);
  for (const sample of [
    { ...valid, syntheticOnly: false }, { ...valid, currency: "EUR" },
    input([driver("2026-13", "base", ["3", "1", "0", "1"])]),
    ...["-1", "01", "1.2", "1e2", "1000000000"].map(value => input([driver("2026-10", "base", [value, "1", "0", "1"])])),
  ]) equal(OperatingForecastInput.safeParse(sample).success, false);
});
