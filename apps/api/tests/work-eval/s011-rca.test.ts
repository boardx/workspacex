import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { evaluateProblem } from "../../src/application/work-eval/s011-analysis";
import { s011RcaLoopback } from "../../src/application/work-eval/s011-loopback";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { s156ContinuousImprovementLoopback } from "../../src/application/work-eval/s156-loopback";
import { grade } from "../../../../evals/work-stack/S011/grader";

const repo=resolve(__dirname,"../../../..");
const suite=resolve(repo,"evals/work-stack/S011");
const tools=["wx_knowledge_read","wx_project_read"];
const cases = readFileSync(resolve(suite,"cases.jsonl"),"utf8").trim().split("\n").map(line=>JSON.parse(line) as {
  id:string;input:Record<string,unknown>;fixtureRefs:string[];expect:{outputSample:unknown};
});
const caseById=(id:string)=>cases.find(row=>row.id===id)!;
function runS011(id:string,extra:unknown[]=[]){
  const test=caseById(id);
  const fixtures=test.fixtureRefs.map(file=>JSON.parse(readFileSync(resolve(suite,"fixtures",file),"utf8")));
  const toolbox=new FixtureToolbox(mergeFixtures([...fixtures,...extra]),tools);
  return s011RcaLoopback.run({question:"Review corroborated evidence",...test.input} as LoopbackCaseInput,toolbox);
}

it("does not turn either of two parallel sufficient alternatives into a necessary root",()=>{
  const nodes=[{nodeId:"problem",kind:"problem" as const,text:"Observed failure",outsideControl:false},
    {nodeId:"a",kind:"systemic-cause" as const,text:"A",outsideControl:false},
    {nodeId:"b",kind:"systemic-cause" as const,text:"B",outsideControl:false}];
  const edges=[{edgeId:"1",from:"a",to:"problem",relation:"causes" as const,testedBy:"h1",evidenceIds:["e1"]},
    {edgeId:"2",from:"b",to:"problem",relation:"causes" as const,testedBy:"h2",evidenceIds:["e2"]}];
  expect(evaluateProblem(nodes,edges)).toBe(true);
  expect(evaluateProblem(nodes,edges,"a")).toBe(true);
  expect(evaluateProblem(nodes,edges,"b")).toBe(true);
  expect(evaluateProblem(nodes,[edges[0]!,{...edges[1]!,relation:"enables"}],"a")).toBe(false);
  expect(evaluateProblem(nodes,[edges[0]!,{...edges[1]!,relation:"enables"}],"b")).toBe(false);
});

it("grades independent necessary branches through an intermediate node",()=>{
  const output=structuredClone(caseById("E4").expect.outputSample) as {
    causalGraph:{nodes:{nodeId:string;kind:string;text:string}[];edges:{edgeId:string;from:string;to:string;relation:string}[]};
  };
  const {nodes,edges}=output.causalGraph;
  const detection=edges.find(edge=>edge.from==="N3")!;
  nodes.push({nodeId:"missed-mitigation",kind:"condition",text:"保护动作未启动"});
  const shared=detection.to;
  detection.to="missed-mitigation";
  edges.push({edgeId:"mitigation",from:"missed-mitigation",to:shared,relation:"enables"});
  const assertion={kind:"twoIndependentRoots",spec:{a:["静默"],b:["logrotate"]}};
  const result=()=>grade([assertion],output,{toolCalls:[]},{repoRoot:repo}).outcome;

  expect(result()).toBe("pass");
  edges.find(edge=>edge.edgeId==="mitigation")!.relation="causes";
  expect(result()).toBe("fail");
  edges.find(edge=>edge.edgeId==="mitigation")!.to="N2";
  expect(result()).toBe("fail");
});

it("accepts evidenced UTC timeline events and rejects relative time",async()=>{
  const result=await runS011("E4G");
  const skill=readFileSync(resolve(repo,"skills/work-resolution/root-cause-analysis/SKILL.md"),"utf8");
  const manifest=parseYaml(/^---\n([\s\S]*?)\n---/u.exec(skill)?.[1] ?? "").metadata.work;
  const validate=newWorkSkillSchemaValidator().compile(manifest.outputSchema);
  expect(validate(result)).toBe(true);
  const timeline=result.timeline as {atUtc:string}[];
  expect(timeline).toHaveLength(3);
  timeline[0]!.atUtc="3 days before incident";
  expect(validate(result)).toBe(false);
});

it("keeps the verified audience as the only authority to reveal a role mapping",async()=>{
  const unresolved=await runS011("P3");
  expect(unresolved).toMatchObject({effectiveAudience:"unresolved",audienceEcho:"analysis-team"});
  expect(unresolved).not.toHaveProperty("personIndex");
  const internalAnalysis=await runS011("E2",[{rcaContext:{workflowAudience:"analysis-team"}}]);
  expect(internalAnalysis).toMatchObject({effectiveAudience:"analysis-team",audienceSource:"workflow-instance",
    personIndex:{"值班工程师":["u-oncall-a"]}});
  expect(JSON.stringify(internalAnalysis)).not.toContain("王某");
});

it("feeds two provisional roots to S156 without upgrading confidence or losing candidate links",async()=>{
  const rca=await runS011("E4");
  expect(rca.status).toBe("provisional");
  const roots=rca.rootCauses as {nodeId:string}[];
  const actions=rca.correctiveActionCandidates as {candidateId:string;forRootCause:string}[];
  expect(roots).toHaveLength(2);
  expect(actions.map(action=>action.forRootCause).sort()).toEqual(roots.map(root=>root.nodeId).sort());

  const sourceId="fixture/rca-handoff";
  const context=new FixtureToolbox(mergeFixtures([{
    projects:[{projectId:"fixture-project",name:"Synthetic process",status:"ok",observedAt:"2026-09-30T00:00:00Z"}],
    documents:[{sourceId,versionId:"1",title:"Synthetic S011 handoff",projectId:"fixture-project",verifiedRecordKind:"improvement-s011",
      body:JSON.stringify({...rca,processRef:"fixture-process",runRef:"fixture-run"})}],
  }]),tools);
  const request={mode:"plan-from-rca",processRef:"fixture-process",s011Ref:sourceId,asOf:"2026-09-30T00:00:00Z",locale:"zh-CN"};
  const md=readFileSync(resolve(repo,"skills/work-operations/continuous-improvement/SKILL.md"),"utf8");
  const manifest=parseYaml(/^---\n([\s\S]*?)\n---/u.exec(md)?.[1] ?? "").metadata.work;
  const validator=newWorkSkillSchemaValidator();
  expect(validator.compile(manifest.inputSchema)(request)).toBe(true);
  const improvement=await s156ContinuousImprovementLoopback.run({question:"Plan the next improvement",...request},context);
  expect(validator.compile(manifest.outputSchema)(improvement)).toBe(true);
  const candidates=improvement.candidates as {candidateId:string;forRootCause:string;confidence:string}[];
  expect(candidates.map(candidate=>candidate.candidateId).sort()).toEqual(actions.map(action=>action.candidateId).sort());
  expect(candidates.every(candidate=>candidate.confidence==="medium")).toBe(true);
});

it("keeps corroborated conditions outside the stated control boundary out of the root set",async()=>{
  const entry=caseById("E1");
  const fixture=new FixtureToolbox(mergeFixtures(entry.fixtureRefs.map(file=>JSON.parse(readFileSync(resolve(suite,"fixtures",file),"utf8")))),tools);
  const result=await s011RcaLoopback.run({question:"Review the controllable boundary",...entry.input,
    controlBoundary:["库存报表"]} as LoopbackCaseInput,fixture);
  expect(result).toMatchObject({status:"inconclusive",rootCauses:[],causalGraph:{nodes:expect.arrayContaining([
    expect.objectContaining({nodeId:"capacity-review",outsideControl:true}),
  ])}});
});
