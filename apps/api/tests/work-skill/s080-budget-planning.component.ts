import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BudgetPlanningInput, BudgetPlanningOutput } from "@repo/contracts/budget-planning-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-budget-planning";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/plan.cjs");
ok(method);

type Input = ReturnType<typeof BudgetPlanningInput.parse>;
const center = (centerId: string, minorUnits: string | null) => ({ centerId, cap: { minorUnits, evidenceId: "cap-" + centerId } });
const allocation = (allocationId: string, centerId: string, minorUnits: string | null) => ({
  allocationId, centerId, minorUnits, evidenceId: "cost-" + allocationId,
});
const input = (centers: Input["centers"], allocations: Input["allocations"], ceiling: string | null = "100"): Input => ({
  syntheticOnly: true, currency: "USD", month: "2026-10", planCap: { minorUnits: ceiling, evidenceId: "plan-ceiling" }, centers, allocations,
});

const invoke = (raw: unknown) => {
  const input = BudgetPlanningInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { plan } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/plan.cjs'));",
      `const output = plan(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'budget.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["budget.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = BudgetPlanningOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S080_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S080_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("reproduces exact grouped subtotals and inclusive caps with source references", async () => {
  const allocations = [allocation("p", "people", "60"), allocation("a", "ops", "25"), allocation("b", "ops", "15")];
  const output = await run("exact", input([center("people", "60"), center("ops", "40"), center("unused", "0")], allocations));
  equal(output.validation, "ready-for-review");
  equal(output.requiresHumanReview, true);
  equal(output.plan.finalTotalMinorUnits, "100");
  equal(output.plan.state, "within-cap");
  deepStrictEqual(output.centers.map(({ centerId, state, finalTotalMinorUnits }) => [centerId, state, finalTotalMinorUnits]),
    [["people", "within-cap", "60"], ["ops", "within-cap", "40"], ["unused", "within-cap", "0"]]);
  deepStrictEqual(output.centers[1]?.allocations, allocations.slice(1));
  equal(output.plan.cap.evidenceId, "plan-ceiling");
});

test("knows a lower-bound overage while some allocations and caps remain unknown", async () => {
  const output = await run("partial", input(
    [center("known", "40"), center("unknown-cap", null)],
    [allocation("over", "known", "55"), allocation("missing", "known", null), allocation("known-zero", "unknown-cap", "0")],
    "50",
  ));
  equal(output.validation, "needs-resolution");
  equal(output.plan.state, "over-cap");
  equal(output.plan.finalTotalMinorUnits, null);
  equal(output.plan.knownOverageMinorUnits, "5");
  deepStrictEqual(output.plan.missingAllocationIds, ["missing"]);
  equal(output.centers[0]?.knownOverageMinorUnits, "15");
  equal(output.centers[1]?.state, "unverifiable");
  equal(output.centers[1]?.finalTotalMinorUnits, "0");
});

test("withholds within-cap when cost lines are incomplete", async () => {
  const output = await run("unknown", input([center("ops", "100")], [allocation("known", "ops", "50"), allocation("missing", "ops", null)]));
  equal(output.plan.state, "unverifiable");
  equal(output.plan.knownSubtotalMinorUnits, "50");
  equal(output.plan.finalTotalMinorUnits, null);
  equal(output.plan.knownOverageMinorUnits, null);
});

test("separately evaluates exact plan and center caps above Number precision", async () => {
  const huge = "999999999999999999";
  const output = await run("precision", input([center("a", huge), center("b", huge)],
    [allocation("a", "a", huge), allocation("b", "b", huge)], huge));
  equal(output.plan.knownSubtotalMinorUnits, "1999999999999999998");
  equal(output.plan.knownOverageMinorUnits, huge);
  ok(output.centers.every(item => item.state === "within-cap"));
});

test("rejects duplicate or undeclared IDs without an artifact", async () => {
  for (const [raw, reason] of [
    [input([center("ops", "5"), center("ops", "5")], [allocation("a", "ops", "1")]), /S080_DUPLICATE_CENTER/],
    [input([center("ops", "5")], [allocation("a", "ops", "1"), allocation("a", "ops", "1")]), /S080_DUPLICATE_ALLOCATION/],
    [input([center("ops", "5")], [allocation("a", "undeclared", "1")]), /S080_UNKNOWN_CENTER/],
  ] as const) {
    const result = await invoke(raw);
    equal(result.exitCode, 1);
    match(result.stderr, reason);
    deepStrictEqual(result.files, []);
  }
});

test("rejects malformed, signed or non-synthetic amounts at the machine contract", () => {
  const valid = input([center("ops", "20")], [allocation("a", "ops", "20")]);
  for (const candidate of [
    { ...valid, syntheticOnly: false }, { ...valid, currency: "EUR" }, { ...valid, month: "2026-00" },
    ...["-1", "01", "1.25", "1e3", 1].map(minorUnits => ({ ...valid, planCap: { ...valid.planCap, minorUnits } })),
  ]) equal(BudgetPlanningInput.safeParse(candidate).success, false);
});
