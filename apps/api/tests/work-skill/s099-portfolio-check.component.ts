import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PortfolioCheckInput, PortfolioCheckOutput } from "@repo/contracts/portfolio-check-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-portfolio-check";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = PortfolioCheckInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { check } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
      `const output = check(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'portfolio-check-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["portfolio-check-draft.json"]);
  return PortfolioCheckOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-portfolio-concentration", snapshot: "fixture" };
const group = (id: string, valueMinor: number | null, comparisonCeilingBps: number) => ({ id, valueMinor, comparisonCeilingBps });
test("compares exact weights to an inclusive control input without rounding", async () => {
  const exact = await run({ ...base, groups: [group("one", 25, 2500), group("two", 75, 7499)] });
  deepStrictEqual([exact.totalMinor, exact.groups.map(row => [row.weightBps, row.status])], [100, [
    [2500, "within-input-ceiling"], [7500, "above-input-ceiling"],
  ]]);
  const close = await run({ ...base, groups: [group("one", 1, 3333), group("two", 2, 10000)] });
  equal(close.groups[0]?.status, "above-input-ceiling");
  equal(close.humanReviewRequired, true);
});
test("keeps zero and incomplete denominators distinct", async () => {
  const incomplete = await run({ ...base, groups: [group("known", 150, 10000), group("unknown", null, 10000)] });
  equal(incomplete.totalMinor, null);
  ok(incomplete.groups.every(row => row.status === "incomplete-snapshot" && row.weightBps === null));
  const zero = await run({ ...base, groups: [group("known-zero", 0, 0)] });
  deepStrictEqual(zero.groups[0], { id: "known-zero", weightBps: null, status: "zero-total" });
});
test("rejects ambiguous groups and account-level fields", async () => {
  const row = group("same", 1, 10000);
  const invalid = await sandbox({ ...base, groups: [row, row] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => PortfolioCheckInput.parse({ ...base, groups: [row], account: "fixture" }));
});
