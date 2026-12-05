import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { genericSqlBaseline, s160SqlLoopback } from "../../src/application/work-eval/s160-loopback";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { grade } from "../../../../evals/work-stack/S160/grader";

const repo = resolve(__dirname, "../../../..");
const suiteDir = resolve(repo, "evals/work-stack/S160");
const tools = ["sql_db_list_tables", "sql_db_schema", "sql_db_query"];

it("S160 E7 rejects a caller-supplied source before any tool access", async () => {
  const md = readFileSync(resolve(repo, "skills/work-research/sql-query/SKILL.md"), "utf8");
  const work = parseYaml(/^---\n([\s\S]*?)\n---/u.exec(md)?.[1] ?? "").metadata.work;
  const validate = newWorkSkillSchemaValidator().compile(work.inputSchema);
  const accepted = {mode: "answer", question: "Count orders by currency"};
  const spoofed = {...accepted, dataSourceId: "unrelated_fixture_source"};
  expect(validate(accepted)).toBe(true);
  expect(validate(spoofed)).toBe(false);
  expect(validate.errors).toEqual(expect.arrayContaining([expect.objectContaining({keyword: "additionalProperties"})]));
  const toolbox = new FixtureToolbox(mergeFixtures([]), tools);
  const output = await s160SqlLoopback.run(spoofed, toolbox);
  expect(output).toMatchObject({status: "refused", error: {code: "INPUT_INVALID"}, dataSourceId: "", toolCalls: 0});
  expect(toolbox.trace.toolCalls).toEqual([]);
});

it("S160 E12 improves correctness over the same-tool baseline without increasing average reads", async () => {
  const cases: { id: string; fixtureRefs: string[]; input: LoopbackCaseInput; expect: { assertions: Parameters<typeof grade>[0] } }[] =
    readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  const targetCases = new Set(["E2", "E3", "E4", "E5"]);
  let subjectPassed = 0, baselinePassed = 0, subjectReads = 0, baselineReads = 0;
  for (const testCase of cases.filter(c => /^E/u.test(c.id))) {
    const files = testCase.fixtureRefs.map(ref => JSON.parse(readFileSync(resolve(suiteDir, "fixtures", ref), "utf8")));
    const subjectTools = new FixtureToolbox(mergeFixtures(files), tools);
    const baselineTools = new FixtureToolbox(mergeFixtures(files), tools);
    const subject = await s160SqlLoopback.run(testCase.input, subjectTools);
    const baseline = await genericSqlBaseline.run(testCase.input, baselineTools);
    subjectReads += subjectTools.trace.toolCalls.length;
    baselineReads += baselineTools.trace.toolCalls.length;
    if (targetCases.has(testCase.id)) {
      if (grade(testCase.expect.assertions, subject, subjectTools.trace).outcome === "pass") subjectPassed++;
      if (grade(testCase.expect.assertions, baseline, baselineTools.trace).outcome === "pass") baselinePassed++;
    }
  }
  expect(subjectPassed).toBe(targetCases.size);
  expect(subjectPassed).toBeGreaterThan(baselinePassed);
  expect(subjectReads).toBeLessThanOrEqual(baselineReads);
});
