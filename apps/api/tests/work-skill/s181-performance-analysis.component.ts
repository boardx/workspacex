import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { PerformanceAnalysisInput, PerformanceAnalysisOutput } from "@repo/contracts/performance-analysis-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-performance-analysis";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/compare.cjs");
ok(method);

type Input = ReturnType<typeof PerformanceAnalysisInput.parse>;
const series = (evidenceRef: string, latency: (index: number) => number | null, length = 20, workloadRef = "catalog-fixture") => ({
  evidenceRef, workloadRef, samples: Array.from({ length }, (_, index) => ({ sampleId: "sample-" + index, latencyMs: latency(index) })),
});
const input = (baseline: Input["baseline"], candidate: Input["candidate"], budgetP95Ms: number | null = 20): Input => ({
  syntheticOnly: true, operation: "catalog-list", budgetP95Ms, baseline, candidate,
});

const invoke = (raw: unknown) => {
  const input = PerformanceAnalysisInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { compare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compare.cjs'));",
      `const output = compare(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'latency-review-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["latency-review-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = PerformanceAnalysisOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S181_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S181_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("calculates nearest-rank p50 and p95 with evidence and an exact budget boundary", async () => {
  const original = input(series("baseline-run", index => 19 - index), series("candidate-run", index => 21 - index));
  const output = await run("comparison", original);
  deepStrictEqual(output.baseline, { evidenceRef: "baseline-run", workloadRef: "catalog-fixture", known: 20, missing: 0, p50Ms: 9, p95Ms: 18 });
  deepStrictEqual(output.candidate, { evidenceRef: "candidate-run", workloadRef: "catalog-fixture", known: 20, missing: 0, p50Ms: 11, p95Ms: 20 });
  equal(output.p95DeltaMs, 2);
  equal(output.budgetStatus, "within-budget");
  const over = await run("breach", { ...original, budgetP95Ms: 19 });
  equal(over.budgetStatus, "over-budget");
  equal(over.requiresHumanReview, true);
});

test("does not treat missing observations as zero or count an incomplete percentile", async () => {
  const output = await run("missing", input(series("baseline-run", () => 0), series("candidate-run", index => index === 0 ? null : 1)));
  equal(output.baseline.p50Ms, 0);
  equal(output.baseline.p95Ms, 0);
  equal(output.candidate.p95Ms, null);
  equal(output.candidate.missing, 1);
  equal(output.p95DeltaMs, null);
  equal(output.budgetStatus, "unverifiable");
  deepStrictEqual(output.blockers, ["incomplete-samples", "fewer-than-20-samples"]);
});

test("separates noncomparable workload, too few observations and missing budget", async () => {
  const output = await run("incomparable", input(series("baseline-run", () => 7, 19),
    series("candidate-run", () => 11, 20, "another-workload"), null));
  equal(output.p95DeltaMs, null);
  equal(output.candidate.p95Ms, 11);
  equal(output.budgetStatus, "unverifiable");
  deepStrictEqual(output.blockers, ["workload-mismatch", "fewer-than-20-samples", "missing-budget"]);
});

test("rejects reused evidence and duplicate sample identities before writing", async () => {
  const baseline = series("baseline-run", () => 1);
  const duplicate = series("candidate-run", () => 1);
  duplicate.samples[1] = duplicate.samples[0]!;
  for (const [raw, reason] of [
    [input(baseline, baseline), /S181_DISTINCT_EVIDENCE_REQUIRED/],
    [input(baseline, duplicate), /S181_DUPLICATE_SAMPLE/],
  ] as const) {
    const result = await invoke(raw);
    equal(result.exitCode, 1);
    match(result.stderr, reason);
    deepStrictEqual(result.files, []);
  }
});

test("rejects invalid latency, production claims and extra execution metadata", () => {
  const valid = input(series("baseline-run", () => 1), series("candidate-run", () => 1));
  for (const sample of [
    { ...valid, syntheticOnly: false }, { ...valid, approved: true }, { ...valid, targetUrl: "untrusted" },
    input(series("baseline-run", () => -1), valid.candidate), input(series("baseline-run", () => 0.5), valid.candidate),
  ]) equal(PerformanceAnalysisInput.safeParse(sample).success, false);
});
