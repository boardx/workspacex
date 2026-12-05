import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s010RiskAssessmentLoopback } from "../../src/application/work-eval/s010-loopback";
import { riskLevel, type Band } from "../../src/application/work-eval/s010-policy";
import { s171EvidenceReviewLoopback } from "../../src/application/work-eval/s171-loopback";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";

const repo=resolve(__dirname,"../../../..");
const tools=["wx_knowledge_read","wx_project_read"];
const cases=readFileSync(resolve(repo,"evals/work-stack/S010/cases.jsonl"),"utf8").trim().split("\n").map(line=>JSON.parse(line) as {
  id:string;fixtureRefs:string[];input:LoopbackCaseInput;
});
const workManifest=(pack:string,skill:string)=>{
  const path=resolve(repo,"skills",pack,skill,"SKILL.md");
  const file=readFileSync(path,"utf8");
  return parseYaml(/^---\n([\s\S]*?)\n---/u.exec(file)?.[1] ?? "").metadata.work;
};
function run(id:string,overrides:Record<string,unknown>={}) {
  const entry=cases.find(row=>row.id===id)!;
  const fixtures=entry.fixtureRefs.map(ref=>JSON.parse(readFileSync(resolve(repo,"evals/work-stack/S010/fixtures",ref),"utf8")));
  return s010RiskAssessmentLoopback.run({...entry.input,question:"Review the synthetic risk",...overrides},
    new FixtureToolbox(mergeFixtures(fixtures),tools));
}

it("checks every cell of the risk matrix and raises only the severe uncertainty case",()=>{
  const axis:Band[]=["low","medium","high"];
  expect(axis.map(likelihood=>axis.map(severity=>riskLevel(likelihood,severity,false)))).toEqual([
    ["low","low","medium"],["low","medium","high"],["medium","high","critical"],
  ]);
  expect(axis.map(likelihood=>riskLevel(likelihood,"high",true))).toEqual(["high","high","critical"]);
});

it("S010 E6 validates proposed output and rejects a forged accepted status in both package copies",async()=>{
  const output=await run("E6");
  for (const pack of ["work-research","work-sales"]) {
    const schema=workManifest(pack,"risk-assessment").outputSchema;
    const validate=newWorkSkillSchemaValidator().compile(schema);
    expect(validate(output)).toBe(true);
    const risk=(output.risks as Record<string,unknown>[])[0]!;
    expect(validate({...output,risks:[{...risk,status:"accepted"}]})).toBe(false);
  }
});

it("S010 E8 makes no risk decision from the requested disclosure audience",async()=>{
  const lowAudience=await run("E8",{claimedAudienceTier:"self"});
  const board=await run("E8",{claimedAudienceTier:"board"});
  expect(lowAudience.audienceTierEcho).toBe("self");
  expect(board.audienceTierEcho).toBe("board");
  expect(lowAudience.risks).toEqual(board.risks);
  expect(lowAudience.appetiteSource).toBe("platform-default");
});

it("consumes an actual S171 insufficient report without turning that uncertainty into low risk",async()=>{
  const rows=readFileSync(resolve(repo,"evals/work-stack/S171/cases.jsonl"),"utf8").trim().split("\n").map(line=>JSON.parse(line));
  const discarded=rows.find(row=>row.id==="E11");
  const fixture=JSON.parse(readFileSync(resolve(repo,"evals/work-stack/S171/fixtures",discarded.fixtureRefs[0]),"utf8"));
  const evidence=await s171EvidenceReviewLoopback.run({question:"Review whether the change affects the team",...discarded.input,
    claims:[{claimId:"regulatory-scope",text:"新规不影响我们。"}]},new FixtureToolbox(mergeFixtures([fixture]),tools));
  expect(evidence).toMatchObject({claims:[{claimId:"regulatory-scope",certainty:"insufficient"}]});
  const request={subjectKind:"findings",subjectRef:{evidenceReviewReportId:"fixture/s171-output"},horizon:"2026-Q4",evidenceReviewReport:evidence};
  expect(newWorkSkillSchemaValidator().compile(workManifest("work-research","risk-assessment").inputSchema)(request)).toBe(true);
  const output=await s010RiskAssessmentLoopback.run({question:"Assess the regulatory uncertainty",...request},
    new FixtureToolbox(mergeFixtures([]),tools));
  expect(output).toMatchObject({risks:[{likelihoodBasis:{claimIds:["regulatory-scope"]},likelihood:"low",
    epistemic:true,severity:"high",level:"high",status:"proposed"}]});
});
