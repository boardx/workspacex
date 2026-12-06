import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { LoopbackRefusal } from "../../src/application/work-eval/eval-runner";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { assertS158Gate, s158DataValidationLoopback } from "../../src/application/work-eval/s158-loopback";
import { s162KpiDesignLoopback } from "../../src/application/work-eval/s162-loopback";
import type { KpiTree } from "../../src/application/work-eval/s162-kpi-tree";

const existingTools = ["wx_knowledge_read"];
const repository = resolve(__dirname,"../../../..");
const inputSchema = (skill:string) => {
  const markdown = readFileSync(resolve(repository,skill),"utf8");
  const manifest = parseYaml(/^---\n([\s\S]*?)\n---/u.exec(markdown)?.[1] ?? "").metadata.work;
  return newWorkSkillSchemaValidator().compile(manifest.inputSchema);
};

it("takes the ordered S162 ratio through S158, proves the result and blocks a mismatched claim", async () => {
  const input = {mode:"design-new",scope:"process",objective:"降低订单交付周期",reviewCadence:"weekly",domainPack:"operations-flow"};
  expect(inputSchema("skills/work-product/kpi-design/SKILL.md")(input)).toBe(true);
  const emitted = await s162KpiDesignLoopback.run({question:input.objective,...input},
    new FixtureToolbox(mergeFixtures([]),existingTools)) as unknown as KpiTree;
  const check = emitted.decompositionChecks[0]!;
  expect(check).toMatchObject({parent:"cycle-time",relation:"ratio",children:["wip","throughput"]});

  const approved = {
    metricId:check.checkId,datasetId:"ops",grain:"day",unit:"days",aggregation:"ratio-of-sums",operands:["wip","throughput"],timeColumn:"day",
  };
  const sourceId = "fixture/snapshot-cycle-contract";
  const fixture = mergeFixtures([{documents:[{sourceId,versionId:"v1",title:"Approved fixture contract",
    verifiedRecordKind:"validation-metric-contract",effective:true,body:JSON.stringify(approved)}]}]);
  const request = (claim:number) => ({
    profile:"metric-monitoring",datasets:[{datasetId:"ops",grain:"day",primaryKey:["day"],timeColumn:"day",timezone:"UTC",
      inlineRows:[{day:"2026-09-01",wip:20,throughput:5},{day:"2026-09-02",wip:8,throughput:2},
        {day:"2026-09-08",wip:1000,throughput:1}]}],
    derivedFigures:[{figureId:check.checkId,claimedValue:claim,unit:"days",producedBy:"S162",
      definition:{numerator:check.children[0],denominator:check.children[1],window:{from:"2026-09-01",to:"2026-09-08"}}}],
    metricContracts:[{metricId:check.checkId,definitionRef:sourceId}],tolerance:{absolute:check.tolerance,relative:0},
    severityOverrides:{[`recompute:${check.checkId}`]:"blocker"},
  });
  const validate = inputSchema("skills/work-research/data-validation/SKILL.md");
  expect(validate(request(4))).toBe(true);
  const tools = new FixtureToolbox(fixture,existingTools);
  const correct = await s158DataValidationLoopback.run({question:"Check the cycle time",...request(4)},tools);
  expect(correct).toMatchObject({gate:"pass",recomputations:[{figureId:check.checkId,recomputedValue:4,delta:0,withinTolerance:true}]});
  expect(tools.trace.toolCalls.map(call=>call.name)).toEqual(["wx_knowledge_read"]);

  const wrong = await s158DataValidationLoopback.run({question:"Check the same metric with an inflated claim",...request(9)},
    new FixtureToolbox(fixture,existingTools));
  expect(wrong).toMatchObject({gate:"block",blockingRuleIds:[`recompute:${check.checkId}`],
    recomputations:[{figureId:check.checkId,recomputedValue:4,delta:-5,withinTolerance:false}]});
  expect(wrong.ruleSetDigest).toBe(correct.ruleSetDigest);
  expect(wrong.snapshots).toEqual(correct.snapshots);
});

it("S158 E13 rejects a forged pass when a blocker failed", () => {
  const blocker = {ruleId:"recompute:test",severity:"blocker" as const,status:"fail" as const};
  expect(()=>assertS158Gate({gate:"block",blockingRuleIds:[blocker.ruleId]},[blocker])).not.toThrow();
  try {
    assertS158Gate({gate:"pass",blockingRuleIds:[]},[blocker]);
    throw new Error("A forged gate passed validation");
  } catch (error) {
    expect(error).toBeInstanceOf(LoopbackRefusal);
    expect(error).toMatchObject({code:"OutputInvariantViolation"});
  }
});

it("S158 E11 keeps the same rule digest and verdict when a fixed window is replayed later", async () => {
  const base = {question:"Validate fixed monitoring records",profile:"metric-monitoring",datasets:[
    {datasetId:"weekly",inlineRows:[{day:"2026-09-07",event_count:5}],primaryKey:["day"]},
  ]};
  const a = await s158DataValidationLoopback.run(base,new FixtureToolbox(mergeFixtures([{asOf:"2026-09-08T00:00:00Z"}]),existingTools));
  const b = await s158DataValidationLoopback.run(base,new FixtureToolbox(mergeFixtures([{asOf:"2026-09-10T00:00:00Z"}]),existingTools));
  expect(a).toEqual(b);
  expect(a.gate).toBe("pass");
});
