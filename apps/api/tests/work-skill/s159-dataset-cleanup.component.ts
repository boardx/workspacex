import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { DatasetCleanupInput, DatasetCleanupOutput } from "@repo/contracts/dataset-cleanup-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-dataset-cleanup";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/preview.cjs");
ok(method);

type Input = ReturnType<typeof DatasetCleanupInput.parse>;
const ref = { versionId: "synthetic-v1", sha256: "a".repeat(64) };
const row = (rowId: string, note: string | number | null, length: string | number | null) => ({
  rowId, cells: [{ column: "note", value: note }, { column: "length", value: length }],
});
const input = (rows: Input["rows"]): Input => ({
  syntheticOnly: true,
  dataset: { ...ref, datasetId: "test-data" },
  ruleset: { ...ref, rulesetId: "test-rules" },
  rules: [{ column: "note", operation: "trim-text" },
    { column: "length", operation: "exact-integer-unit-conversion", unit: "meters-to-millimeters" }],
  rows,
});

const invoke = (raw: unknown) => {
  const input = DatasetCleanupInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { preview } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/preview.cjs'));",
      `const output = preview(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'cleanup-preview.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["cleanup-preview.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = DatasetCleanupOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S159_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S159_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("preserves source snapshots and records exact transformations with original values", async () => {
  const prepared = input([row("r1", "  复核 ", "999999999999999999"), row("r2", "unchanged", "-2")]);
  const output = await run("conversion", prepared);
  deepStrictEqual(output.dataset, prepared.dataset);
  deepStrictEqual(output.ruleset, prepared.ruleset);
  deepStrictEqual(output.rows[0]?.cells, [
    { column: "note", operation: "trim-text", original: "  复核 ", proposed: "复核", state: "transformed" },
    { column: "length", operation: "exact-integer-unit-conversion", unit: "meters-to-millimeters",
      original: "999999999999999999", proposed: "999999999999999999000", state: "transformed" },
  ]);
  equal(output.rows[1]?.cells[1]?.proposed, "-2000");
  deepStrictEqual(output.counts, { unchanged: 1, transformed: 3, missing: 0, rejected: 0 });
  equal(output.requiresHumanReview, true);
  equal(prepared.rows[0]?.cells[0]?.value, "  复核 ");
});

test("distinguishes empty strings, explicit missing and known zero", async () => {
  const output = await run("missing", input([row("r1", "   ", "0"), row("r2", null, null)]));
  deepStrictEqual(output.rows.map(item => item.cells.map(cell => [cell.original, cell.proposed, cell.state, cell.reason])), [
    [["   ", null, "missing", "blank-text"], ["0", "0", "transformed", undefined]],
    [[null, null, "missing", "explicit-null"], [null, null, "missing", "explicit-null"]],
  ]);
  equal(output.counts.missing, 3);
});

test("converts supported units and rejects type or coercion mismatches per cell", async () => {
  const prepared = input([row("r1", 0, 0), row("r2", "valid", "01"), row("r3", "valid", "2"), row("r4", "valid", "1e2")]);
  prepared.rules[1] = { column: "length", operation: "exact-integer-unit-conversion", unit: "seconds-to-milliseconds" };
  const output = await run("rejects", prepared);
  deepStrictEqual(output.rows[0]?.cells.map(cell => [cell.state, cell.reason]), [
    ["rejected", "expected-text"], ["rejected", "expected-canonical-integer"],
  ]);
  equal(output.rows[1]?.cells[1]?.state, "rejected");
  equal(output.rows[2]?.cells[1]?.proposed, "2000");
  equal(output.rows[3]?.cells[1]?.state, "rejected");
});

test("rejects duplicates and mismatched column layout before writing a preview", async () => {
  const baseline = input([row("r1", "text", "1")]);
  for (const [raw, reason] of [
    [{ ...baseline, rows: [baseline.rows[0], baseline.rows[0]] }, /S159_DUPLICATE_ROW/],
    [{ ...baseline, rules: [baseline.rules[0], baseline.rules[0]] }, /S159_DUPLICATE_RULE/],
    [input([{ rowId: "r1", cells: [{ column: "note", value: "one" }, { column: "note", value: "two" }] }]), /S159_DUPLICATE_CELL/],
    [input([{ rowId: "r1", cells: [{ column: "note", value: "one" }] }]), /S159_MISSING_EXPLICIT_CELL/],
    [input([{ rowId: "r1", cells: [{ column: "other", value: "one" }] }]), /S159_COLUMN_NOT_DECLARED/],
  ] as const) {
    const result = await invoke(raw);
    equal(result.exitCode, 1);
    match(result.stderr, reason);
    deepStrictEqual(result.files, []);
  }
});

test("validates bounded source and rule references, supported operations and synthetic use", () => {
  const valid = input([row("r1", "text", "1")]);
  for (const candidate of [
    { ...valid, syntheticOnly: false },
    { ...valid, dataset: { ...valid.dataset, sha256: "wrong" } },
    { ...valid, ruleset: { ...valid.ruleset, approved: true } },
    { ...valid, rules: [{ column: "note", operation: "overwrite-source" }] },
  ]) equal(DatasetCleanupInput.safeParse(candidate).success, false);
});
