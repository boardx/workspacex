import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { MonthEndCloseCheck, MonthEndCloseInput, MonthEndCloseOutput } from "@repo/contracts/month-end-close-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const url = new URL("../../../../skills/starter-packs/work-month-end-close/0.1.0.json", import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId: "work-month-end-close", packVersion: "0.1.0" });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, "0.1.0");
const method = skill.files.find(file => file.path === "scripts/checklist.cjs");
ok(method);
const period = "2026-10";
type Evidence = ReturnType<typeof MonthEndCloseInput.parse>["evidence"][number];

function entry(check: Evidence["check"], evidenceId: string, openExceptionCount: number | null, month = period): Evidence {
  return { check, evidenceId, openExceptionCount, period: month };
}

const invoke = (evidence: Evidence[]) => {
  const input = MonthEndCloseInput.parse({ syntheticOnly: true, period, evidence });
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/checklist.cjs'));",
      `const output = method.checklist(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'checklist.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, evidence: Evidence[]) {
  const result = await invoke(evidence);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["checklist.json"]);
  const output = MonthEndCloseOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString("utf8")));
  if (process.env.WORK_STACK_S084_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S084_EVIDENCE}-${name}.json`,
      JSON.stringify({ subject: skill.semanticVersion, methodDigest: method?.digest, output }, null, 2) + "\n");
  }
  return output;
}

test("current zero-exception evidence is ready for human review", async () => {
  const output = await run("all-ready", MonthEndCloseCheck.options.map(check => entry(check, check + "-source", 0)));
  equal(output.validation, "ready-for-human-review");
  equal(output.requiresHumanDecision, true);
  deepStrictEqual(output.riskFlags, []);
  ok(output.checks.every(row => row.state === "evidence-ready" && row.openExceptionCount === 0));
});

test("stale, positive, conflicting and missing checks have distinct review actions", async () => {
  const output = await run("mixed", [
    entry("bank-reconciliation", "prior-bank", 0, "2026-09"),
    entry("subledger-tie-out", "tie-out", 2),
    entry("cutoff-review", "cutoff-a", 0),
    entry("cutoff-review", "cutoff-b", 1),
  ]);
  equal(output.validation, "needs-evidence-or-resolution");
  deepStrictEqual(output.checks.map(row => [row.state, row.openExceptionCount, row.proposedAction]), [
    ["stale", null, "obtain-current-evidence"],
    ["open-exceptions", 2, "resolve-open-exceptions"],
    ["conflicting", null, "reconcile-conflicting-counts"],
    ["missing", null, "obtain-current-evidence"],
  ]);
  deepStrictEqual(output.checks[0]?.staleEvidenceIds, ["prior-bank"]);
  deepStrictEqual(output.checks[2]?.currentEvidenceIds, ["cutoff-a", "cutoff-b"]);
});

test("an unknown observation remains unresolved beside a current reported zero", async () => {
  const output = await run("unknown", [
    entry("bank-reconciliation", "bank-known", 0),
    entry("bank-reconciliation", "bank-count-unknown", null),
  ]);
  equal(output.checks[0]?.state, "unknown");
  equal(output.checks[0]?.openExceptionCount, null);
  equal(output.checks[0]?.proposedAction, "clarify-open-count");
});

test("duplicate evidence IDs fail during execution without producing an artifact", async () => {
  const result = await invoke([entry("bank-reconciliation", "reused-id", 0), entry("journal-review", "reused-id", 0)]);
  equal(result.exitCode, 1);
  match(result.stderr, /S084_DUPLICATE_EVIDENCE_ID/);
  deepStrictEqual(result.files, []);
});

test("bad periods, real data labels, and negative exception counts are rejected by contract", () => {
  const valid = { syntheticOnly: true, period, evidence: [] };
  for (const bad of [
    { ...valid, period: "2026-13" },
    { ...valid, syntheticOnly: false },
    { ...valid, evidence: [entry("journal-review", "bad-count", -1)] },
  ]) equal(MonthEndCloseInput.safeParse(bad).success, false);
});
