import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import { s168TrendAnalysisLoopback } from "../../src/application/work-eval/s168-loopback";
import { mannKendall, senSlope } from "../../src/application/work-eval/s168-statistics";

const methods = ["wx_knowledge_read","sandbox.inspect"];
const repository = resolve(__dirname,"../../../..");
const measure = {unit:"index",aggregation:"mean",frequency:"Q",timezone:"UTC"};
const request = {
  question:"Check a quarterly trend", mode:"metric-series",
  series:[{seriesId:"quarterly",label:"Synthetic quarterly",
    source:{kind:"file",fileId:"quarterly",timeColumn:"ts",column:"value"},measure:{...measure,unit:"ratio",aggregation:"rate"}}],
};
const load = (name:string) => JSON.parse(readFileSync(resolve(repository,"evals/work-stack/S168/fixtures",name+".json"),"utf8"));

it("keeps tied Kendall pairs neutral and matches an independently known unit slope",()=>{
  const input = [5,5,5,5,5].map((value,period)=>({period,value,at:String(period)}));
  expect(senSlope(input)).toEqual({slope:0,ci95:[0,0]});
  expect(mannKendall(input,0,1,true)).toMatchObject({statisticS:0,pValue:1,autocorrelationAdjusted:false});
  const ramp = input.map(point=>({...point,value:point.period+10}));
  expect(senSlope(ramp)).toEqual({slope:1,ci95:[1,1]});
  expect(mannKendall(ramp,1,1,true)).toMatchObject({statisticS:10,autocorrelationAdjusted:false});
});

it("does not use a mixed quarter that contains a verified mid-quarter definition change",async()=>{
  const fixture = new FixtureToolbox(mergeFixtures([load("break")]),methods);
  const output = await s168TrendAnalysisLoopback.run({...request,knownBreaks:[
    {at:"2024-02-01",kind:"definition-change",evidenceRef:"approved-metric-boundary"},
  ]},fixture);
  expect(output).toMatchObject({series:[{definitionBreaks:[{at:"2024-02-01"}],
    recentSegment:{from:"2024-04-01",periods:7},persistence:"indeterminate",allowedAssertion:"omit"}]});
});

it("marks analysis as capability-denied when the fixture sandbox is not permitted",async()=>{
  const fixture = new FixtureToolbox(mergeFixtures([load("break")]),["wx_knowledge_read"]);
  const output = await s168TrendAnalysisLoopback.run(request,fixture);
  expect(output).toMatchObject({series:[{trendTest:{notRun:"capability-denied"},persistence:"indeterminate",allowedAssertion:"omit"}]});
  expect(fixture.trace.toolCalls.map(call=>call.name)).toEqual(["wx_knowledge_read"]);
});
