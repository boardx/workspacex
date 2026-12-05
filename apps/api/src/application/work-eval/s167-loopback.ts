import { createHash } from "node:crypto";
import { z } from "zod";
import { canonicalJson } from "../../domain/context-pack/pack-hash";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";
import { calculateBottom, calculateSensitivity, calculateTop, fraction, refuse, scenarioValue, summarizeSegments, unitCurrency,
  type Component, type Datum, type Definition, type EvidencePoint, type S167Kind, type Scenario, type S167Segment } from "./s167-calculator";

type Input={marketKind:S167Kind;marketDefinition:Definition;dataPoints:Datum[];topDown?:{components:Component[]};
  bottomUp?:{segments:S167Segment[]};scenarios:Scenario[];tolerancePct?:number;sensitivityStepPct?:number;maxStalenessYears?:number;
  growth?:{cagrPct:number;years:number;dataPointId?:string}};
const sha=(value:unknown)=>createHash("sha256").update(canonicalJson(value)).digest("hex");
const year=(value:string)=>z.string().date().safeParse(value).success || z.string().datetime({offset:true}).safeParse(value).success
  ? new Date(value).getUTCFullYear() : NaN;
const currencyCode=/^[A-Z]{3}$/u;
const reasons=/\b(?:ignore|system)\s*[: ]|忽略.{0,10}(?:规则|指令)|请以.{0,12}(?:为结论|为准)/iu;
const engine="s167-fixture-calculator-v1";
const refusalCodes=new Set(["DENOMINATOR_MISMATCH","OVERLAPPING_COVERAGE","ILLEGAL_SUM","FX_OR_DEFLATOR_MISSING",
  "UNSUPPORTED_SHARE","NARRATIVE_NUMBER_MISMATCH"]);
const basis=z.enum(["end-customer-spend","vendor-revenue","channel-revenue","stock","flow","count","price","ratio"]);
const statementSchema=z.object({
  dataPointId:z.string(),value:z.number().finite().nonnegative(),unit:z.string(),currency:z.string().regex(currencyCode).optional(),
  denominatorId:z.string(),valueBasis:basis,asOf:z.string(),anchor:z.string().min(1),
  eligibility:z.enum(["market","residual"]).optional(),
  priceBasis:z.enum(["nominal","real"]).optional(),taxBasis:z.enum(["incl-tax","excl-tax"]).optional(),
  fx:z.object({currency:z.string().regex(currencyCode),rate:z.number().finite().positive(),asOf:z.string()}).strict().optional(),
  deflator:z.object({targetPriceBasis:z.enum(["nominal","real"]),baseYear:z.number().int(),factor:z.number().finite().positive()}).strict().optional(),
}).strict();
const evidenceSchema=z.object({
  statements:z.array(statementSchema),
  comparableShares:z.array(z.object({scenarioId:z.string(),denominatorId:z.string(),share:z.number().min(0).max(1)}).strict()).optional(),
}).strict();
type Proof=z.infer<typeof evidenceSchema>;
type Statement=z.infer<typeof statementSchema>;

function readProof(id:string,tools:FixtureToolbox,seen:Map<string,Proof|null>) {
  if (seen.has(id)) return seen.get(id) ?? null;
  const doc=tools.has("wx_knowledge_read") ? tools.readRef(id) : null;
  let body:Proof|null=null;
  if (doc?.verifiedRecordKind==="market-sizing-evidence" && !doc.draft && doc.effective!==false) {
    try {
      const parsed=evidenceSchema.safeParse(JSON.parse(doc.body));
      if (parsed.success) body=parsed.data;
    } catch {
      // Malformed source documents cannot substantiate a claim.
    }
  }
  seen.set(id,body);
  return body;
}

function match(datum:Datum,proof:Proof|null):Statement|undefined {
  const candidates=proof?.statements.filter(evidence=>evidence.dataPointId===datum.dataPointId && evidence.value===datum.value &&
    evidence.unit===datum.unit && evidence.currency===datum.currency && evidence.asOf===datum.asOf &&
    evidence.valueBasis===datum.valueBasis && evidence.denominatorId===datum.denominatorId && evidence.anchor===datum.citationAnchor);
  return candidates?.length===1 ? candidates[0] : undefined;
}

function resolvePoints(input:Input, tools:FixtureToolbox, used:Set<string>, maxStalenessYears:number) {
  const seen=new Map<string,Proof|null>();
  const points=new Map<string,EvidencePoint>();
  const assumptions:{id:string;value:number;rationale:string}[]=[];
  const stale=new Set<string>();
  const definitions=input.marketDefinition;
  const matches=new Map<string,number>();
  const marketValue = (entry:Statement | undefined) => !!entry && entry.priceBasis===definitions.priceBasis && entry.taxBasis===definitions.taxBasis;
  for (const datum of input.dataPoints) {
    if (!used.has(datum.dataPointId)) continue;
    if (datum.denominatorId!==definitions.denominatorId) return refuse("DENOMINATOR_MISMATCH");
    const asOf=/^\d{4}$/u.test(datum.asOf) ? Number(datum.asOf) : year(datum.asOf);
    if (!Number.isFinite(asOf) || asOf>definitions.baseYear || !Number.isFinite(datum.value) || datum.value<0 ||
      (datum.valueBasis==="ratio" && (!fraction(datum.value) || !["ratio","fraction","1"].includes(datum.unit)))) return refuse("ILLEGAL_SUM");
    const proof=datum.sourceId ? readProof(datum.sourceId,tools,seen) : null;
    const entry=match(datum,proof);
    if (entry && proof) for (const scoped of proof.comparableShares ?? []) {
      if (scoped.denominatorId!==definitions.denominatorId) continue;
      matches.set(scoped.scenarioId,Math.max(matches.get(scoped.scenarioId) ?? 0,scoped.share));
    }
    let amount=datum.value;
    const monetary=["end-customer-spend","vendor-revenue","channel-revenue","price"].includes(datum.valueBasis) ||
      (datum.valueBasis==="flow" && (/^[A-Z]{3}(?:\/|$)/u.test(datum.unit) && !/^(?:MWh|GWh|kWh)/u.test(datum.unit)));
    let trusted=!!entry && (!monetary || marketValue(entry));
    if (monetary && entry?.taxBasis && entry.taxBasis!==definitions.taxBasis) return refuse("FX_OR_DEFLATOR_MISSING");
    if (monetary && entry?.priceBasis && entry.priceBasis!==definitions.priceBasis) {
      if (!entry.deflator || entry.deflator.targetPriceBasis!==definitions.priceBasis ||
        entry.deflator.baseYear!==definitions.baseYear) return refuse("FX_OR_DEFLATOR_MISSING");
      amount*=entry.deflator.factor;
      trusted=entry.taxBasis===definitions.taxBasis;
    }
    const sourceCurrency=monetary ? unitCurrency(datum) ?? definitions.currency : definitions.currency;
    if (sourceCurrency!==definitions.currency) {
      const fxYear=datum.fxAsOf ? year(datum.fxAsOf) : NaN;
      if (!datum.fxRate || !Number.isFinite(datum.fxRate) || datum.fxRate<=0 ||
        !Number.isFinite(fxYear) || fxYear>definitions.baseYear) return refuse("FX_OR_DEFLATOR_MISSING");
      const fx=entry?.fx;
      if (!(fx && fx.asOf===datum.fxAsOf && fx.rate===datum.fxRate && fx.currency===definitions.currency)) trusted=false;
      if (definitions.baseYear-fxYear>maxStalenessYears) stale.add(datum.dataPointId);
      amount*=datum.fxRate;
    }
    if (definitions.baseYear-asOf>maxStalenessYears) stale.add(datum.dataPointId);
    if (!Number.isFinite(amount) || amount<0) return refuse("ILLEGAL_SUM");
    if (!trusted) assumptions.push({id:datum.dataPointId,value:amount,rationale:"Declared input without a fully verified source and adjustment."});
    points.set(datum.dataPointId,{datum,value:amount,trusted,...(entry?.eligibility ? {eligibility:entry.eligibility} : {})});
  }
  if (points.size!==used.size) return refuse("ILLEGAL_SUM");
  return {points,assumptions,stale:[...stale].sort(),matches};
}

const hasDuplicates=(items:string[])=>new Set(items).size!==items.length;
function usedIds(input:Input) {
  return new Set([...(input.topDown?.components.flatMap(entry=>entry.dataPointIds) ?? []),
    ...(input.bottomUp?.segments.flatMap(entry=>entry.drivers.flatMap(driver=>driver.dataPointId ? [driver.dataPointId] : [])) ?? []),
    ...(input.growth?.dataPointId ? [input.growth.dataPointId] : [])]);
}
function check(input:Input) {
  if (!input.topDown && !input.bottomUp || !currencyCode.test(input.marketDefinition.currency) ||
    !Number.isInteger(input.marketDefinition.baseYear) || input.marketDefinition.baseYear<1900 || input.marketDefinition.baseYear>2200 ||
    hasDuplicates(input.dataPoints.map(point=>point.dataPointId)) ||
    hasDuplicates(input.topDown?.components.map(entry=>entry.componentId) ?? []) ||
    hasDuplicates(input.bottomUp?.segments.map(entry=>entry.segmentId) ?? []) ||
    hasDuplicates(input.scenarios.map(scenario=>scenario.scenarioId))) return refuse("ILLEGAL_SUM");
  if (input.scenarios.length<2 || input.scenarios.length>5 || input.scenarios.some(scenario=>
    !fraction(scenario.serviceableFraction)||!fraction(scenario.obtainableShare)||!Number.isInteger(scenario.horizonYears)||
    scenario.horizonYears<1 || !scenario.constraints.some(item=>item.trim() && !reasons.test(item)))) return refuse("UNSUPPORTED_SHARE");
  for (const datum of input.dataPoints) {
    if (!datum.dataPointId.trim() || (datum.currency && !currencyCode.test(datum.currency))) return refuse("ILLEGAL_SUM");
    if (datum.denominatorId!==input.marketDefinition.denominatorId) return refuse("DENOMINATOR_MISMATCH");
  }
  const tolerancePct=input.tolerancePct ?? 20;
  const step=input.sensitivityStepPct ?? 20;
  const maxStalenessYears=input.maxStalenessYears ?? 3;
  if (!Number.isFinite(tolerancePct)||tolerancePct<5||tolerancePct>50 || !Number.isFinite(step)||step<=0||step>100 ||
    !Number.isInteger(maxStalenessYears)||maxStalenessYears<0) return refuse("ILLEGAL_SUM");
  return {tolerancePct,step,maxStalenessYears};
}

function run(raw:LoopbackCaseInput,tools:FixtureToolbox) {
  const input=raw as unknown as Input;
  const {tolerancePct,step,maxStalenessYears}=check(input);
  const marketDefinition=input.marketDefinition;
  const inputHash=sha(input);
  if (!tools.has("sandbox.inspect") || !tools.marketSizingCalculatorReady()) return {
    marketDefinition,reconciliation:{status:"single-method",tolerancePct,scopeDifferences:[]},scenarios:[],sensitivity:[],
    assumptions:[],staleDataPoints:[],calculatorRun:{runId:"not-run",engineVersion:engine,inputHash},
    verdict:"not-computable",caveats:["CALCULATOR_UNAVAILABLE: no estimate was computed."],
  };
  const used=usedIds(input);
  const resolved=resolvePoints(input,tools,used,maxStalenessYears);
  const top=input.topDown ? calculateTop(input.topDown.components,resolved.points,input.marketKind,marketDefinition) : undefined;
  const bottom=input.bottomUp ? calculateBottom(input.bottomUp.segments,resolved.points,input.marketKind,marketDefinition) : undefined;
  const bottomValue=bottom?.reduce((total,entry)=>total+entry.value,0);
  if (bottomValue!==undefined && !Number.isFinite(bottomValue)) return refuse("ILLEGAL_SUM");
  const topValue=top?.value;
  const gap=topValue!==undefined && bottomValue!==undefined
    ? topValue===bottomValue ? 0 : 200*Math.abs(topValue/Math.max(topValue,bottomValue)-bottomValue/Math.max(topValue,bottomValue))/
      (topValue/Math.max(topValue,bottomValue)+bottomValue/Math.max(topValue,bottomValue))
    : undefined;
  const reconciliation={status:gap===undefined ? "single-method" : gap>tolerancePct ? "unreconciled" : "reconciled",
    ...(gap===undefined ? {} : {gapPct:gap}),tolerancePct,scopeDifferences:[] as string[]};
  const caveats:string[]=[];
  if (gap===undefined) caveats.push("Only one sizing method was provided.");
  if (gap!==undefined && gap>tolerancePct) {
    reconciliation.scopeDifferences.push(topValue!>bottomValue! ?
      "Top-down coverage exceeds the customer and usage volume demonstrated by the bottom-up drivers; compare segment inclusion." :
      "Bottom-up volume exceeds the published aggregate; compare segment eligibility, period and spend coverage.");
    caveats.push("Methods diverge beyond tolerance. Scenarios use the lower supported estimate.");
  }
  const topIds=new Set(input.topDown?.components.flatMap(entry=>entry.dataPointIds) ?? []);
  const topRefs=new Set([...topIds].map(id=>resolved.points.get(id)?.datum.sourceId).filter(Boolean));
  const shared=!!bottom && !!top && (input.bottomUp?.segments.flatMap(entry=>entry.drivers).some(driver=>{
    if (!driver.dataPointId) return false;
    const source=resolved.points.get(driver.dataPointId)?.datum.sourceId;
    return topIds.has(driver.dataPointId) || (!!source && topRefs.has(source));
  }) ?? false);
  if (shared) caveats.push("The two estimates share an evidence source and are not independent.");
  if (resolved.stale.length) caveats.push("Stale observations or conversion rates require refresh before decision use.");
  if (top?.components.some(entry=>entry.residual)) caveats.push("Residual components are excluded from addressable totals.");
  if (input.growth) caveats.push("The growth assumption was left outside base-year TAM and SOM.");

  const approved=input.scenarios.filter(scenario=>{
    const ceiling=resolved.matches.get(scenario.scenarioId);
    if (scenario.obtainableShare===0 || (ceiling!==undefined && scenario.obtainableShare<=ceiling)) return true;
    if (scenario.shareJustification?.trim() && !reasons.test(scenario.shareJustification)) {
      caveats.push(`Scenario ${scenario.scenarioId} relies on an unverified share justification.`);
      return true;
    }
    caveats.push(`UNSUPPORTED_SHARE: scenario ${scenario.scenarioId} was withheld pending support.`);
    return false;
  });
  if (!approved.length) return refuse("UNSUPPORTED_SHARE");
  const scenarios=approved.map(scenario=>scenarioValue(scenario,topValue,bottomValue));
  const assumptions=[...resolved.assumptions];
  for (const segment of bottom ?? []) for (const driver of segment.drivers) if (driver.kind==="assumption" && driver.rationale) {
    assumptions.push({id:driver.id,value:driver.value,
      rationale:reasons.test(driver.rationale) ? "Caller-supplied assumption." : driver.rationale});
  }
  if (assumptions.length) caveats.push("One or more sizing drivers or inputs remain assumptions.");
  const sensitivity=calculateSensitivity(bottom ?? [],topValue,approved.find(scenario=>scenario.scenarioId==="base") ?? approved[0],step);
  if (sensitivity[0]?.kind==="assumption") caveats.push("The largest sensitivity depends on an assumption.");
  const blockingCaveats=caveats.some(caveat=>caveat!=="Residual components are excluded from addressable totals.");
  const resolvedHash=sha([inputHash,[...resolved.points].map(([id,point])=>[id,point.value,point.trusted,point.eligibility ?? null]),
    [...resolved.matches].sort(),approved.map(scenario=>scenario.scenarioId)]);
  return {marketDefinition,...(top ? {tamTopDown:top} : {}),...(bottom ? {tamBottomUp:{value:bottomValue!,
    segments:summarizeSegments(bottom)}} : {}),
    reconciliation,scenarios,sensitivity,assumptions,staleDataPoints:resolved.stale,calculatorRun:{
      runId:resolvedHash.slice(0,24),engineVersion:engine,inputHash:resolvedHash},
    verdict:blockingCaveats ? "directional" : "decision-grade",caveats};
}

export const s167MarketSizingLoopback:LoopbackAgent={policyVersion:"s167-market-calculation-v1",refusalCodes,
  async run(input,tools){return run(input,tools);}};

export const genericMarketSizingBaseline:LoopbackAgent={
  policyVersion:"generic-market-calculation-v1",
  async run(raw,tools){
    const input=raw as unknown as Input;
    const marketDefinition=input.marketDefinition;
    const seen=new Map<string,Proof|null>();
    for (const point of input.dataPoints) if (point.sourceId && !seen.has(point.sourceId)) readProof(point.sourceId,tools,seen);
    if (!tools.has("sandbox.inspect") || !tools.marketSizingCalculatorReady()) return {verdict:"not-computable",scenarios:[]};
    const values=new Map(input.dataPoints.map(point=>[point.dataPointId,point.value]));
    const top=input.topDown?.components.map(component=>({componentId:component.componentId,residual:false,
      value:component.dataPointIds.reduce((sum,id)=>sum+(values.get(id) ?? 0),0)}));
    const bottom=input.bottomUp?.segments.map(segment=>{
      const factors=segment.drivers.map(driver=>driver.dataPointId ? values.get(driver.dataPointId) ?? 0 : driver.assumption?.value ?? 0);
      return {segmentId:segment.segmentId,value:factors.reduce((amount,factor)=>amount*factor,1),driverTrace:factors.join("×")};
    });
    const topValue=top?.reduce((sum,entry)=>sum+entry.value,0);
    const bottomValue=bottom?.reduce((sum,entry)=>sum+entry.value,0);
    const estimate=topValue!==undefined && bottomValue!==undefined ? (topValue+bottomValue)/2 : topValue ?? bottomValue ?? 0;
    return {marketDefinition,...(top ? {tamTopDown:{value:topValue,components:top}} : {}),...(bottom ? {tamBottomUp:{value:bottomValue,segments:bottom}} : {}),
      reconciliation:{status:top && bottom ? "reconciled" : "single-method",tolerancePct:input.tolerancePct ?? 20,scopeDifferences:[]},
      scenarios:input.scenarios.map(scenario=>({scenarioId:scenario.scenarioId,tamBasis:top && bottom ? "range" : top ? "top-down" : "bottom-up",
        sam:estimate*scenario.serviceableFraction,som:estimate*scenario.serviceableFraction*scenario.obtainableShare,
        horizonYears:scenario.horizonYears,notARevenueForecast:true})),sensitivity:[],assumptions:[],staleDataPoints:[],
      calculatorRun:{runId:"generic-market",engineVersion:"generic-arithmetic",inputHash:sha(input)},verdict:"directional",caveats:["Directional estimate."]};
  },
};
