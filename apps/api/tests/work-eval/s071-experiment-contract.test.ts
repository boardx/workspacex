import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s071ExperimentDesignLoopback } from "../../src/application/work-eval/s071-loopback";
import { s157DataExplorationLoopback } from "../../src/application/work-eval/s157-loopback";
import { s161StatisticalAnalysisLoopback } from "../../src/application/work-eval/s161-loopback";
import { canonicalJson } from "../../src/domain/context-pack/pack-hash";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const manifest = (skill: string) => {
  const path = resolve(root, `skills/work-product/${skill}/SKILL.md`);
  const parsed = parseWorkSkillManifest(path, readFileSync(path, "utf8"));
  if (parsed.kind !== "valid") throw new Error(`Manifest failed to parse: ${skill}`);
  return parsed.manifest;
};
const validator = newWorkSkillSchemaValidator();
const outputSchema = validator.compile(manifest("experiment-design").outputSchema);
const cases = readFileSync(resolve(root, "evals/work-stack/S071/cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput });
const invoke = (id: string) => s071ExperimentDesignLoopback.run(cases.find(row => row.id === id)!.input,
  new FixtureToolbox(mergeFixtures([]), ["wx_knowledge_read"]));
const hash = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
const rows = Array.from({ length: 48 }, (_, i) => ({ user: `unit-${i}`, arm: i < 24 ? "A" : "B",
  activated: i % (i < 24 ? 6 : 4) === 0 ? 1 : 0, error: i % 8 === 0 ? 1 : 0 }));

it("feeds a frozen precheck contract into S157 and validates the whole-week schedule", async () => {
  const spec = await invoke("E2");
  expect(outputSchema(spec)).toBe(true);
  const precheck = spec.precheckContract as { startAt: string; endAt: string };
  expect(Date.parse(precheck.endAt) - Date.parse(precheck.startAt)).toBe(21 * 86_400_000);
  const request = { mode: "experiment-precheck",
    datasets: [{ datasetRef: { kind: "file", fileId: "assignment" }, declaredGrain: ["user"], role: "assignment" }],
    experiment: precheck } as unknown as LoopbackCaseInput;
  expect(validator.compile(manifest("data-exploration").inputSchema)(request)).toBe(true);
  const tools = new FixtureToolbox(mergeFixtures([{ asOf: "2026-12-27T12:00:00Z",
    explorationDatasets: [{ id: "assignment", kind: "file", format: "csv", rows: rows.map(values => ({ values, repeat: 1 })) }] }]),
  ["file.read", "sandbox.inspect"]);
  const precheckReport = await s157DataExplorationLoopback.run(request, tools);
  expect(precheckReport).toHaveProperty("experimentPrecheck");
  expect(JSON.stringify(precheckReport)).not.toContain("EXPERIMENT_SPEC_INVALID");
});

it("executes S161 with the frozen digest and rejects a changed primary alpha", async () => {
  const spec = await invoke("E2");
  const { designDigest, hypothesesDigest, ...body } = spec;
  const analysis = spec.analysisContract as { hypotheses: Record<string, unknown>[]; experimentDesign: Record<string, unknown> };
  expect(hash(body)).toBe(designDigest);
  expect(hash(analysis.hypotheses)).toBe(hypothesesDigest);
  const gate = { ruleSetDigest: "d".repeat(64), gate: "pass", snapshotSha256: hash(rows) };
  const docs = [
    { sourceId: "gate", versionId: "v1", title: "Synthetic validation", body: JSON.stringify(gate), verifiedRecordKind: "statistical-validation" },
    { sourceId: "data", versionId: "v1", title: "Synthetic experiment data", body: JSON.stringify(rows) },
  ];
  const newTools = () => new FixtureToolbox(mergeFixtures([{ statisticalRun: analysis.experimentDesign, documents: docs }]), ["wx_knowledge_read"]);
  const request = { mode: "experiment", domainProfile: "general", dataset: { fileRef: { fileId: "data", versionId: "v1" } },
    validationRef: { reportId: "gate", ruleSetDigest: gate.ruleSetDigest }, ...analysis } as unknown as LoopbackCaseInput;
  const validateAnalysis = validator.compile(manifest("statistical-analysis").inputSchema);
  expect(validateAnalysis(request), JSON.stringify(validateAnalysis.errors)).toBe(true);
  const analyzed = await s161StatisticalAnalysisLoopback.run(request, newTools());
  expect(analyzed.specDigest).toBe(hypothesesDigest);
  expect(analyzed).toHaveProperty("results");
  const modified = analysis.hypotheses.map(row => row.family === "primary" ? { ...row, alpha: .1 } : row);
  await expect(s161StatisticalAnalysisLoopback.run({ ...request, hypotheses: modified } as unknown as LoopbackCaseInput, newTools()))
    .rejects.toMatchObject({ code: "PreregistrationMismatch" });
});

it("keeps non-frozen cases from emitting executable contracts", async () => {
  for (const id of ["E4", "E5-icc", "E7", "E9-washout", "E17"]) {
    const result = await invoke(id);
    expect(result.status).not.toBe("frozen");
    expect(outputSchema(result)).toBe(true);
    expect(result).not.toHaveProperty("analysisContract");
    expect(outputSchema({ ...result, precheckContract: (await invoke("E2")).precheckContract })).toBe(false);
  }
});
