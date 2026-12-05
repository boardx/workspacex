import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { verifyNarrativeValues } from "../../src/application/work-eval/s167-calculator";
import { s167MarketSizingLoopback } from "../../src/application/work-eval/s167-loopback";

const tools = ["sandbox.inspect","wx_knowledge_read"];
const suite = resolve(__dirname,"../../../../evals/work-stack/S167");
const readFixture = (name:string) => JSON.parse(readFileSync(resolve(suite,"fixtures",name),"utf8"));
function caseInput(id:string) {
  const entries: {id:string;input:Record<string,unknown>}[] = readFileSync(resolve(suite,"cases.jsonl"),"utf8").trim()
    .split("\n").map(line=>JSON.parse(line));
  return {question:"Verify the synthetic market estimate",...entries.find(entry=>entry.id===id)!.input} as LoopbackCaseInput;
}

it("S167 E7 rejects the drafted 1.2 billion claim and accepts the computed 120 million value",async()=>{
  const output=await s167MarketSizingLoopback.run(caseInput("E7"),new FixtureToolbox(mergeFixtures([]),tools));
  const authoritative=(output.scenarios as {scenarioId:string;som:number}[]).map(row=>({id:row.scenarioId,value:row.som}));
  expect(authoritative[0]).toEqual({id:"base",value:120_000_000});
  try {
    verifyNarrativeValues(authoritative,[{id:"base",value:1_200_000_000}]);
    throw new Error("Narrative presented an uncomputed claim");
  } catch (error) {
    expect(error).toMatchObject({code:"NARRATIVE_NUMBER_MISMATCH"});
  }
  expect(()=>verifyNarrativeValues(authoritative,[{id:"base",value:120_000_000}])).not.toThrow();
});

it("changes the calculation hash when the verified foreign exchange basis changes",async()=>{
  const input=caseInput("P5");
  const original=readFixture("fx.json");
  const current=await s167MarketSizingLoopback.run(input,new FixtureToolbox(mergeFixtures([original]),tools));
  const changed=structuredClone(original);
  const facts=JSON.parse(changed.documents[0].body);
  facts.statements[0].fx.rate=7.4;
  changed.documents[0].body=JSON.stringify(facts);
  const drifted=await s167MarketSizingLoopback.run(input,new FixtureToolbox(mergeFixtures([changed]),tools));
  expect(current).toMatchObject({tamTopDown:{value:7_200_000},assumptions:[]});
  expect(drifted).toMatchObject({tamTopDown:{value:7_200_000},assumptions:[{id:"fx-spend",value:7_200_000}],verdict:"directional"});
  expect(drifted.calculatorRun).not.toEqual(current.calculatorRun);
});
