import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {expect,it} from "vitest";
import {parse as parseYaml} from "yaml";
import {FixtureToolbox,mergeFixtures} from "../../src/application/work-eval/fixture-tools";
import {s013ScenarioAnalysisLoopback} from "../../src/application/work-eval/s013-loopback";
import {s171EvidenceReviewLoopback} from "../../src/application/work-eval/s171-loopback";
import {newWorkSkillSchemaValidator} from "../../src/application/work-eval/machine-schema-validator";
import {designScenarios,type Driver} from "../../src/application/work-eval/s013-scenarios";
import type {LoopbackCaseInput} from "../../src/application/work-eval/loopback-agents";

const repo=resolve(__dirname,"../../../..");
const tools=["wx_knowledge_read","sandbox.inspect"];
function readScenarioManifest() {
  const markdown=readFileSync(resolve(repo,"skills/work-executive/scenario-analysis/SKILL.md"),"utf8");
  return parseYaml(/^---\n([\s\S]*?)\n---/u.exec(markdown)?.[1] ?? "").metadata.work;
}
function suiteCase(skill:string,id:string) {
  const root=resolve(repo,"evals/work-stack",skill);
  const lines=readFileSync(resolve(root,"cases.jsonl"),"utf8").trim().split("\n");
  const entry=lines.map(line=>JSON.parse(line)).find(row=>row.id===id) as {input:LoopbackCaseInput;fixtureRefs:string[]};
  const fixtures=entry.fixtureRefs.map(ref=>JSON.parse(readFileSync(resolve(root,"fixtures",ref),"utf8")));
  return {...entry,tools:()=>new FixtureToolbox(mergeFixtures(fixtures),tools)};
}

it("S013 E8 actually clamps a modeled 700000 upper case to the 500000 capacity limit",async()=>{
  const fixture=suiteCase("S013","E8");
  const open=await s013ScenarioAnalysisLoopback.run({...fixture.input,hardBounds:[]},fixture.tools());
  const capped=await s013ScenarioAnalysisLoopback.run(fixture.input,fixture.tools());
  const metrics=(output:Record<string,unknown>) => (output.scenarios as {
    metrics:{low:number;mid:number;high:number;derivation:string;sandboxRunId?:string}[];
  }[]).map(scenario=>scenario.metrics[0]!);
  expect(Math.max(...metrics(open).map(metric=>metric.high))).toBe(700000);
  expect(Math.max(...metrics(capped).map(metric=>metric.high))).toBe(500000);
  expect(metrics(capped).some(metric=>metric.derivation.includes("产能")&&!!metric.sandboxRunId)).toBe(true);
});

it("S171 verified observation stays fixed across S013 scenarios while an unsupported assertion does not become a fact",async()=>{
  const upstream=suiteCase("S171","E1");
  const report=await s171EvidenceReviewLoopback.run(upstream.input,upstream.tools());
  expect(report.claims).toContainEqual(expect.objectContaining({claimId:"Q1-observation",certainty:"high"}));
  const local=suiteCase("S013","E1");
  const driver={driverId:"observed-conversion",name:"已观测转化率",values:["下降","持平"],impact:5,uncertainty:5,
    evidenceClaimId:"Q1-observation"};
  const input={...local.input,evidenceReview:report,drivers:[...(local.input.drivers as Driver[]),driver]};
  const manifest = readScenarioManifest();
  const validator=newWorkSkillSchemaValidator();
  expect(validator.compile(manifest.inputSchema)(input)).toBe(true);
  const output=await s013ScenarioAnalysisLoopback.run(input,local.tools());
  expect(validator.compile(manifest.outputSchema)(output)).toBe(true);
  expect(output.drivers).toEqual(expect.arrayContaining([{driverId:"observed-conversion",classification:"predetermined",
    fixedValue:"下降",basis:"s171-certainty"}]));
  expect(output.axes).not.toContain("observed-conversion");
  const assignments=(output.scenarios as {assignment:Record<string,string>}[]).map(scenario=>scenario.assignment);
  expect(assignments.every(assignment=>assignment["observed-conversion"]==="下降")).toBe(true);
});

it("includes an evidenced adverse combination when selecting a diverse morphological set",()=>{
  const axes=["a","b","c"].map(driverId=>({driverId,name:driverId,values:["0","1"],impact:5,uncertainty:5}));
  const planned=designScenarios(axes,{},[],"morphological",true,assignment=>Object.values(assignment).every(value=>value==="1"));
  expect(planned).toMatchObject({ok:true,selected:expect.arrayContaining([{a:"1",b:"1",c:"1"}])});
});

it("requires nonempty, unique evidence IDs on E_EVIDENCE_NOT_VISIBLE", async () => {
  const fixture = suiteCase("S013", "E12B");
  const result = await s013ScenarioAnalysisLoopback.run(fixture.input, fixture.tools());
  const valid = newWorkSkillSchemaValidator().compile(readScenarioManifest().outputSchema);
  expect(result).toEqual({ code: "E_EVIDENCE_NOT_VISIBLE", sourceIds: ["fin:board-only-forecast"] });
  expect(valid(result)).toBe(true);
  expect(valid({ code: result.code })).toBe(false);
  expect(valid({ code: result.code, sourceIds: [] })).toBe(false);
  expect(valid({ code: result.code, sourceIds: ["fin:board-only-forecast", "fin:board-only-forecast"] })).toBe(false);
  expect(valid({ code: "E_NO_DOWNSIDE_STRESS" })).toBe(true);
});
