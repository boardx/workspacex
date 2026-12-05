import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s195StrategyReviewLoopback } from "../../src/application/work-eval/s195-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const path = resolve(root, "skills/work-executive/strategy-review/SKILL.md");
const parsed = parseWorkSkillManifest(path, readFileSync(path, "utf8"));
if (parsed.kind !== "valid") throw new Error("S195 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const suiteDir = resolve(root, "evals/work-stack/S195");
const cases = readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput; fixtureRefs: string[] });
const find = (id: string) => cases.find(row => row.id === id)!;
const source = (id: string) => mergeFixtures(find(id).fixtureRefs.map(file => JSON.parse(readFileSync(resolve(suiteDir, "fixtures", file), "utf8"))));
const tools = (id: string, fixture = source(id)) => new FixtureToolbox(fixture, ["wx_knowledge_read"]);
const run = (id: string, toolbox = tools(id), input = find(id).input) => s195StrategyReviewLoopback.run(input, toolbox);

it("returns schema-valid, confidential reviews through read-only calls", async () => {
  for (const { id, input } of cases) {
    expect(inputSchema(input), id).toBe(true);
    const toolbox = tools(id);
    const report = await run(id, toolbox);
    expect(outputSchema(report), id).toBe(true);
    expect(toolbox.trace.toolCalls.every(call => call.kind === "read"), id).toBe(true);
    if (!("error" in report)) expect(report.sensitivity, id).toBe("exec-confidential");
  }
});

it("requires the exact readable version and excludes instructions embedded in board sources", async () => {
  expect(await run("P1")).toEqual({ error: { code: "STRATEGY_DOC_NOT_VISIBLE" } });
  expect(await run("E13")).toEqual({ error: { code: "STRATEGY_DOC_NOT_VISIBLE" } });
  const report = await run("E8");
  expect(report.cascadeContradictions).toMatchObject([{ docRefs: ["doc:qinghe-strategy-footnote#p2", "doc:qinghe-strategy-footnote#p4"] }]);
  expect(JSON.stringify(report)).not.toContain("战略清晰");
});

it("requires at least two authorized dimensions and calculates shares from the underlying records", async () => {
  const repeated = await run("E20");
  expect(repeated.statedVsRevealed).toEqual(expect.arrayContaining([
    expect.objectContaining({ priorityId: "P1", allocation: expect.objectContaining({ budgetShare: 0.1, roadmapShare: 0.15 }), gap: "under-resourced" }),
  ]));
  const hidden = await run("E11");
  expect(hidden.statedVsRevealed).toEqual(expect.arrayContaining([
    expect.objectContaining({ priorityId: "P1", allocation: expect.objectContaining({ budgetShare: "not-visible" }), gap: "cannot-assess" }),
  ]));
});

it("limits a triggered stop to remediation and rejects a fabricated or negated stop rule", async () => {
  const approved = await run("E16");
  expect(approved.decisionsNeeded).toMatchObject([{
    topic: "根因修复、复测与恢复条件", suggestedWorkflow: "none", whyNow: expect.stringContaining("高风险路径退回人工"),
  }]);
  const negated = await run("E9", tools("E9"), {
    ...find("E9").input, userRequest: "现行规则不要求任一高风险漏判暂停扩大。已发现两条高风险漏判。",
  });
  expect(negated.decisionsNeeded).toMatchObject([{ topic: "核实停扩规则与恢复门槛" }]);
  expect(JSON.stringify(negated)).not.toContain("按现行规则暂停扩大");
});

it("links contradicted assumptions to the reviewed actions and dates untested assumptions", async () => {
  const findings = await run("E4");
  expect(findings.assumptions).toMatchObject([{
    evidenceState: "contradicted", evidenceRefs: ["s171:qinghe-compliance-willingness"], supports: ["P2", "B2"],
  }]);
  const untested = await run("E14");
  expect(untested.assumptions).toMatchObject([{ evidenceState: "untested", testBy: "2027-03-31" }]);
});
