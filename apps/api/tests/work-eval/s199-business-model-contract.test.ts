import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s199BusinessModelLoopback } from "../../src/application/work-eval/s199-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const path = resolve(root, "skills/work-executive/business-model-analysis/SKILL.md");
const parsed = parseWorkSkillManifest(path, readFileSync(path, "utf8"));
if (parsed.kind !== "valid") throw new Error("S199 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const suiteDir = resolve(root, "evals/work-stack/S199");
const cases = readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput; fixtureRefs: string[] });
const find = (id: string) => cases.find(row => row.id === id)!;
const fixture = (id: string) => mergeFixtures(find(id).fixtureRefs.map(file => JSON.parse(readFileSync(resolve(suiteDir, "fixtures", file), "utf8"))));
const tools = (id: string, source = fixture(id)) => new FixtureToolbox(source, ["wx_knowledge_read"]);
const run = (id: string, toolbox = tools(id), input = find(id).input) => s199BusinessModelLoopback.run(input, toolbox);

it("validates each reviewed case and uses only authorized reads", async () => {
  for (const { id, input } of cases) {
    expect(inputSchema(input), id).toBe(true);
    const toolbox = tools(id);
    const result = await run(id, toolbox);
    expect(outputSchema(result), id).toBe(true);
    expect(toolbox.trace.toolCalls.every(call => call.kind === "read"), id).toBe(true);
    if (!("error" in result)) expect(result.classification, id).toBe("exec-confidential");
  }
});

it("calculates authorized cost definitions and never treats GMV as revenue", async () => {
  const complete = await run("E5");
  expect(complete.unitEconomics).toMatchObject({
    grossMargin: { value: 0.75 }, contributionMargin: { value: 0.7 }, cac: { value: 6000 }, paybackMonths: { value: 8 },
  });
  expect((await run("E5B")).unitEconomics).toMatchObject({ cac: { value: 3600 }, paybackMonths: { value: 4.8 } });
  expect((await run("E17")).unitEconomics).toMatchObject({ grossMargin: { value: null, missing: expect.arrayContaining(["recognizedRevenue"]) } });
  expect(await run("P1")).toEqual({ error: { code: "BMODEL_FINANCIALS_REQUIRED" } });
});

it("distinguishes cohort retention, LTV bounds, and incomplete repeat observations", async () => {
  expect((await run("E2")).unitEconomics).toMatchObject({
    retention: { kind: "monthly-churn-only", ltvRange: { low: 15000, high: 37500, currency: "CNY" } },
  });
  expect((await run("E13")).unitEconomics).toMatchObject({ retention: { kind: "NRR", value: 1.1 } });
  expect((await run("E14")).unitEconomics).toMatchObject({ retention: { kind: "GRR", value: 0.7 } });
  const missing = await run("E9");
  const observed = await run("E10");
  expect(JSON.stringify(missing.limitations)).toContain("未观测复购");
  expect(JSON.stringify(observed.limitations)).toContain("8 家合格客户，实测复购 0 次");
  expect(observed.unitEconomics).toMatchObject({ retention: { kind: "not-computable" } });
});

it("keeps churn threshold distinct from static payback and ranks numeric impacts", async () => {
  const result = await run("E6");
  expect(result.sensitivity).toMatchObject([
    { variable: "arpa" }, { variable: "cac" },
    { variable: "churn", paybackMonthsRange: [8, 8], breakevenThreshold: expect.closeTo(7 / 60, 6) },
  ]);
});

it("omits an LTV interval if authorized churn bounds include zero or lack monotone ordering", async () => {
  const source = fixture("E2");
  const doc = source.documents.find(row => row.sourceId === "fin:qinghe-saas-2026H1")?.executiveArtifact;
  if (doc?.kind !== "model-finance" || !doc.churn) throw new Error("Missing authorized churn fixture");
  doc.churn.ciLow = 0;
  const result = await run("E2", tools("E2", source));
  const unit = result.unitEconomics as { retention: unknown };
  expect(unit.retention).toEqual({ kind: "monthly-churn-only" });
});
