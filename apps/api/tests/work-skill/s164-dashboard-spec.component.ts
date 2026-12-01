import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { DashboardVisualizationInput, DashboardVisualizationOutput } from "@repo/contracts/dashboard-visualization-candidate";
import { validateWorkEvalSuiteBundle } from "@repo/contracts/work-eval";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { grade, GRADER_VERSION } from "../../../../evals/work-stack/S164/versions/1.1.0/grader";

const packId = "data-workflows";
async function load(packVersion: string) {
  const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
  return verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
}
const [legacy, candidate] = await Promise.all([load("1.0.0"), load("1.1.0")]);
const entry = candidate.skills.find(skill => skill.stableName === "data-visualization");
ok(entry);
const method = entry.files.find(file => file.path === "scripts/dashboard-spec.cjs");
ok(method);

type Input = ReturnType<typeof DashboardVisualizationInput.parse>;
type Dataset = Input["dataset"];
function hash({ sha256: _, ...value }: Dataset) {
  const keys = new Set<string>();
  JSON.stringify(value, (key, item) => { if (key) keys.add(key); return item; });
  return createHash("sha256").update(JSON.stringify(value, [...keys].sort())).digest("hex");
}
const fixture = (): Input => {
  const dataset: Dataset = {
    datasetId: "synthetic-snapshot", sha256: "", timeWindow: { from: "2026-10-01", to: "2026-10-31" },
    timezone: "Asia/Shanghai", unit: "元", metric: "currency", currency: "CNY", taxTreatment: "excluded",
    rows: [
      { x: "2026-10-03", y: "0", series: "A" },
      { x: "2026-10-02", y: null, series: "A" },
      { x: "2026-10-01", y: "320000000.00", series: "A" },
    ],
  };
  dataset.sha256 = hash(dataset);
  return { question: "每日收入", intent: "trend", audience: "dashboard", mode: "spec", locale: "zh-CN", dataset };
};

async function run(input: Input, evidence?: string) {
  const submitted = DashboardVisualizationInput.parse(input);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: entry!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { dashboardSpec } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/dashboard-spec.cjs'));",
      `const output = dashboardSpec(${JSON.stringify(submitted)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'chart-spec.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["chart-spec.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = DashboardVisualizationOutput.parse(JSON.parse(bytes.toString()));
  if (evidence && process.env.WORK_STACK_S164_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S164_EVIDENCE + "-" + evidence + ".json", JSON.stringify({
      subject: entry!.semanticVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("extends the same data-workflows lineage and preserves legacy non-visual bytes", () => {
  equal(entry?.semanticVersion, "1.1.0");
  equal(entry?.manifest.capabilityId, "WX-S020");
  deepStrictEqual(candidate.skills.find(skill => skill.stableName === "data-analysis"),
    legacy.skills.find(skill => skill.stableName === "data-analysis"));
  for (const oldFile of legacy.skills.find(skill => skill.stableName === "data-visualization")!.files.filter(file => file.path !== "SKILL.md")) {
    deepStrictEqual(entry?.files.find(file => file.path === oldFile.path), oldFile);
  }
});

test("grades the exact version's functional suite against archived package outputs", async () => {
  const suiteRoot = new URL("../../../../evals/work-stack/S164/versions/1.1.0/", import.meta.url);
  const [suiteJson, casesJsonl] = await Promise.all(["suite.json", "cases.jsonl"].map(file =>
    readFile(new URL(file, suiteRoot), "utf8"),
  ));
  const bundle = validateWorkEvalSuiteBundle({
    dirName: "S164", suiteJson: JSON.parse(suiteJson!), casesJsonl: casesJsonl!,
    fixtureFiles: [], hasGrader: true, hasCalibrationDir: false,
  });
  if (!bundle.ok) throw new Error(JSON.stringify(bundle.issues));
  equal(bundle.suite.graderVersion, GRADER_VERSION);
  equal(bundle.suite.targetVersionRange, `=${entry?.semanticVersion}`);
  deepStrictEqual(bundle.cases.map(item => item.id), ["E1", "E2", "E3"]);
  for (const item of bundle.cases) {
    const output = await run(DashboardVisualizationInput.parse(item.input));
    const trace = { toolCalls: [] };
    deepStrictEqual(grade(item.expect.assertions, output, trace), { outcome: "pass", reason: null }, item.id);
    equal(grade(item.expect.assertions, { status: "refused", charts: [], error: null }, trace).outcome, "fail", item.id);
  }
});

test("sorts a trend and reconciles decimal strings, explicit null and zero exactly", async () => {
  const input = fixture();
  const output = await run(input, "trend");
  equal(output.status, "partial");
  if (output.status !== "partial") throw Error("Expected a specification");
  equal(output.inputSha256Recomputed, input.dataset.sha256);
  const [chart] = output.charts;
  ok(chart);
  equal(chart.spec.chartType, "line");
  equal(chart.spec.missing, "gap");
  equal(chart.spec.y.zero, true);
  equal(chart.visualCheck, "not-performed");
  match(chart.spec.subtitle, /CNY 未含税/);
  match(chart.spec.subtitle, /Asia\/Shanghai/);
  deepStrictEqual(chart.dataTable.map(row => row.y), ["320000000.00", null, "0"]);
  deepStrictEqual(chart.reconciliation.points.map(point => [point.plotted, point.source]), [
    ["320000000.00", "320000000.00"], [null, null], ["0", "0"],
  ]);
});

test("uses zero-baseline grouped bars for two dates and keeps upstream caveat verbatim", async () => {
  const input = fixture();
  input.dataset.rows.pop();
  input.dataset.sha256 = hash(input.dataset);
  const caveat = { ruleId: "synthetic-total", text: "The total excludes undisclosed rows." };
  input.validationGate = { gate: "pass-with-caveats", ruleSetDigest: "1".repeat(64), requiredCaveats: [caveat] };
  const result = await run(input, "caveat");
  if (result.status !== "partial") throw Error("Expected a specification");
  equal(result.charts[0]!.spec.chartType, "bar-vertical");
  equal(result.charts[0]!.spec.y.zero, true);
  deepStrictEqual(result.charts[0]!.annotations[0], { ...caveat, source: "caveat" });
});

test("blocked input or changed bytes yield typed refusal without any chart", async () => {
  const blocked = fixture();
  blocked.validationGate = { gate: "block", ruleSetDigest: "0".repeat(64), requiredCaveats: [{ ruleId: "gate-1", text: "blocked" }] };
  const blockedOutput = await run(blocked);
  if (blockedOutput.status !== "refused") throw Error("Expected refusal");
  deepStrictEqual(blockedOutput.error, { code: "UPSTREAM_GATE_BLOCKED", blockingRuleIds: ["gate-1"] });
  const tampered = fixture();
  tampered.dataset.rows[0]!.y = "2";
  const tamperedOutput = await run(tampered);
  if (tamperedOutput.status !== "refused") throw Error("Expected refusal");
  equal(tamperedOutput.error.code, "INPUT_HASH_MISMATCH");
  deepStrictEqual(tamperedOutput.charts, []);
});

test("requires ratio denominator and explicit grid entries, and rejects board or duplicate input", async () => {
  const ratio = fixture();
  ratio.dataset.metric = "ratio";
  ratio.dataset.sha256 = hash(ratio.dataset);
  const result = await run(ratio);
  if (result.status !== "refused") throw Error("Expected refusal");
  equal(result.error.code, "DENOMINATOR_MISSING");
  const sparse = fixture();
  sparse.dataset.rows.push({ ...sparse.dataset.rows[0]!, series: "B" });
  sparse.dataset.sha256 = hash(sparse.dataset);
  const refused = await run(sparse);
  if (refused.status !== "refused") throw Error("Expected refusal");
  deepStrictEqual(refused.error, { code: "OUTPUT_INVARIANT_VIOLATION", invariant: "explicit-null-for-missing-series-point-required" });
  const duplicate = fixture();
  duplicate.dataset.rows.push(duplicate.dataset.rows[0]!);
  duplicate.dataset.sha256 = hash(duplicate.dataset);
  const duplicateOutput = await run(duplicate);
  if (duplicateOutput.status !== "refused") throw Error("Expected refusal");
  deepStrictEqual(duplicateOutput.error, { code: "OUTPUT_INVARIANT_VIOLATION", invariant: "duplicate-series-x-key" });
  equal(DashboardVisualizationInput.safeParse({ ...fixture(), audience: "board" }).success, false);
});
