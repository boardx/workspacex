import { LoopbackRefusal } from "./eval-runner";

export type S167Kind = "product-or-service"|"real-estate-submarket"|"energy-commodity-or-service";
export type Basis = "end-customer-spend"|"vendor-revenue"|"channel-revenue"|"stock"|"flow"|"count"|"price"|"ratio";
export type Definition = {
  buyer:string;offering:string;geography:string;jurisdiction:string;currency:string;baseYear:number;
  priceBasis:"nominal"|"real";taxBasis:"incl-tax"|"excl-tax";unit:string;denominatorId:string;taxonomy?:{scheme:string;code:string};
};
export type Datum = {dataPointId:string;value:number;unit:string;currency?:string;denominatorId:string;valueBasis:Basis;
  asOf:string;sourceId?:string;citationAnchor?:string;fxRate?:number;fxAsOf?:string};
export type Component = {componentId:string;coverageKey:string;dataPointIds:string[]};
export type Driver = {driverId:string;role:"count"|"addressable"|"quantity"|"price";dataPointId?:string;assumption?:{value:number;rationale:string}};
export type S167Segment = {segmentId:string;coverageKey:string;drivers:Driver[]};
export type EvidencePoint = {datum:Datum;value:number;eligibility?:"market"|"residual";trusted:boolean;priceBasis?:Definition["priceBasis"]};
export type ResolvedDriver = {id:string;value:number;role:Driver["role"];kind:"source"|"assumption";unit?:string;basis?:Basis;rationale?:string};
export type CalculatedSegment = {id:string;value:number;drivers:ResolvedDriver[]};
export type Scenario = {scenarioId:string;label:string;serviceableFraction:number;obtainableShare:number;horizonYears:number;
  constraints:string[];shareJustification?:string};

export const refuse = (code:string):never=>{throw new LoopbackRefusal(code);};
export const fraction = (value:number)=>Number.isFinite(value) && value>=0 && value<=1;
const safe = (number:number)=>{if (!Number.isFinite(number) || number<0) return refuse("ILLEGAL_SUM");return number;};
const normalized= (value:string)=>value.normalize("NFKC").trim().toLowerCase();
const moneyBases=new Set<Basis>(["end-customer-spend","vendor-revenue","channel-revenue"]);
const overlap=(left:string,right:string)=>left===right || left.startsWith(right+"/") || right.startsWith(left+"/");

export function checkCoverage(entries:{coverageKey:string}[]) {
  const paths=entries.map(entry=>normalized(entry.coverageKey));
  if (!paths.length || paths.some((path,index)=>!path || paths.slice(0,index).some(previous=>overlap(previous,path)))) {
    return refuse("OVERLAPPING_COVERAGE");
  }
}

export function unitCurrency(datum:Datum) {
  const fromUnit=/^([A-Z]{3})(?:\/|$)/u.exec(datum.unit)?.[1];
  if (datum.currency && fromUnit && fromUnit!==datum.currency) return refuse("FX_OR_DEFLATOR_MISSING");
  return datum.currency ?? fromUnit;
}

function monetaryUnit(datum:Datum, definition:Definition) {
  const currency=unitCurrency(datum) ?? definition.currency;
  const unit=normalized(datum.unit);
  return unit===normalized(currency) || unit===normalized(currency+"/year") ||
    (currency===definition.currency && unit===normalized(definition.unit));
}

function pricedEnergy(rows:EvidencePoint[], definition:Definition) {
  const volume=rows.find(entry=>entry.datum.valueBasis==="flow");
  const price=rows.find(entry=>entry.datum.valueBasis==="price");
  if (rows.length!==2 || !volume || !price) return refuse("ILLEGAL_SUM");
  const quantity=volume.datum.unit.trim().toLowerCase();
  const pricing=normalized(price.datum.unit);
  const currency=normalized(unitCurrency(price.datum) ?? definition.currency);
  if (!volume.eligibility) return refuse("ILLEGAL_SUM");
  if (!["mwh","mw"].includes(quantity) || ![currency+"/"+quantity,currency+"/"+quantity+"/year"].includes(pricing)) {
    return refuse("ILLEGAL_SUM");
  }
  if (quantity==="mw" && !pricing.endsWith("/year")) return refuse("ILLEGAL_SUM");
  return safe(volume.value*price.value);
}

export function calculateTop(components:Component[], points:Map<string,EvidencePoint>, kind:S167Kind, definition:Definition) {
  checkCoverage(components);
  const amountInputs=new Set<string>();
  const allMoney=new Set<Basis>();
  const result=components.map(component=>{
    if (!component.dataPointIds.length || new Set(component.dataPointIds).size!==component.dataPointIds.length) return refuse("ILLEGAL_SUM");
    const rows=component.dataPointIds.map(id=>points.get(id) ?? refuse("ILLEGAL_SUM"));
    const records=rows.filter(entry=>entry.datum.valueBasis!=="ratio" && entry.datum.valueBasis!=="price");
    for (const entry of records) {
      const id=entry.datum.dataPointId;
      if (amountInputs.has(id)) return refuse("OVERLAPPING_COVERAGE");
      amountInputs.add(id);
    }
    const flags=new Set(records.map(entry=>entry.eligibility ?? "market"));
    if (flags.size>1) return refuse("ILLEGAL_SUM");
    const residual=flags.has("residual");
    const bases=new Set(rows.map(entry=>entry.datum.valueBasis));
    if (bases.has("stock") || bases.has("count")) return refuse("ILLEGAL_SUM");
    let amount:number;
    if (bases.has("flow") && bases.has("price") && kind==="energy-commodity-or-service") {
      amount=pricedEnergy(rows,definition);
    } else {
      const ratios=rows.filter(entry=>entry.datum.valueBasis==="ratio");
      const amounts=rows.filter(entry=>entry.datum.valueBasis!=="ratio");
      if (ratios.length>1 || !amounts.length || (ratios.length && amounts.length!==1) ||
        amounts.some(entry=>!monetaryUnit(entry.datum,definition) ||
          (!moneyBases.has(entry.datum.valueBasis) && !(kind!=="product-or-service" && entry.datum.valueBasis==="flow")))) {
        return refuse("ILLEGAL_SUM");
      }
      const amountBases=new Set(amounts.map(entry=>entry.datum.valueBasis));
      if (amountBases.size>1) return refuse("ILLEGAL_SUM");
      if (!residual) for (const basis of amountBases) allMoney.add(basis);
      amount=safe(amounts.reduce((sum,entry)=>sum+entry.value,0)*(ratios[0]?.value ?? 1));
    }
    return {componentId:component.componentId,value:amount,residual};
  });
  if (allMoney.size>1) return refuse("ILLEGAL_SUM");
  return {value:safe(result.filter(entry=>!entry.residual).reduce((sum,entry)=>sum+entry.value,0)),components:result};
}

function checkDriverUnits(drivers:ResolvedDriver[], kind:S167Kind, currency:string) {
  const count=drivers.find(entry=>entry.role==="count");
  const price=drivers.find(entry=>entry.role==="price");
  const quantity=drivers.find(entry=>entry.role==="quantity");
  const address=drivers.find(entry=>entry.role==="addressable");
  if (!count || !price || (kind==="product-or-service" && (!quantity || !address))) return refuse("ILLEGAL_SUM");
  if (address?.basis && address.basis!=="ratio") return refuse("ILLEGAL_SUM");
  if (price.basis && price.basis!=="price") return refuse("ILLEGAL_SUM");
  if (quantity?.basis && !["count","flow","ratio"].includes(quantity.basis)) return refuse("ILLEGAL_SUM");
  if (kind==="product-or-service") {
    if (count.basis && count.basis!=="count") return refuse("ILLEGAL_SUM");
    const priceUnit=price.unit ? normalized(price.unit) : undefined;
    if (priceUnit && ![currency+"/seat",currency+"/seat/year",currency+"/unit",currency+"/unit/year"].includes(priceUnit)) {
      return refuse("ILLEGAL_SUM");
    }
    if (quantity?.unit && !["seat/account/year","unit/account/year"].includes(normalized(quantity.unit))) return refuse("ILLEGAL_SUM");
    if (count.unit && !["account","accounts"].includes(normalized(count.unit))) return refuse("ILLEGAL_SUM");
    if (priceUnit && quantity?.unit && !priceUnit.includes("/"+quantity.unit.split("/")[0]!)) return refuse("ILLEGAL_SUM");
  } else if (kind==="real-estate-submarket") {
    if (count.basis==="stock" && !address) return refuse("ILLEGAL_SUM");
    if (count.basis && !["stock","flow"].includes(count.basis)) return refuse("ILLEGAL_SUM");
    if (count.unit && !["m2","m2/year"].includes(normalized(count.unit))) return refuse("ILLEGAL_SUM");
    if (price.unit && normalized(price.unit)!==currency+"/m2/year") return refuse("ILLEGAL_SUM");
    if (quantity && quantity.basis && quantity.basis!=="ratio") return refuse("ILLEGAL_SUM");
  } else if (kind==="energy-commodity-or-service") {
    if (count.basis && count.basis!=="flow") return refuse("ILLEGAL_SUM");
    const volume=count.unit ? normalized(count.unit) : null;
    if (volume && !["mwh","mw"].includes(volume)) return refuse("ILLEGAL_SUM");
    if (price.unit && volume && ![currency+"/"+volume+"/year",...(volume==="mwh" ? [currency+"/mwh"] : [])].includes(normalized(price.unit))) {
      return refuse("ILLEGAL_SUM");
    }
    if (quantity && quantity.basis && quantity.basis!=="ratio") return refuse("ILLEGAL_SUM");
  }
}

export function calculateBottom(segments:S167Segment[], points:Map<string,EvidencePoint>, kind:S167Kind, definition:Definition) {
  checkCoverage(segments);
  const ids=new Set<string>();
  const populations=new Set<string>();
  return segments.map(segment=>{
    const roles=new Set<Driver["role"]>();
    const drivers=segment.drivers.map((driver):ResolvedDriver=>{
      if (!driver.driverId.trim() || roles.has(driver.role) || ids.has(driver.driverId) ||
        (!!driver.dataPointId === !!driver.assumption)) return refuse("ILLEGAL_SUM");
      roles.add(driver.role);
      ids.add(driver.driverId);
      const proof=driver.dataPointId ? points.get(driver.dataPointId) ?? refuse("ILLEGAL_SUM") : undefined;
      if (driver.role==="count" && proof) {
        if (populations.has(proof.datum.dataPointId)) return refuse("OVERLAPPING_COVERAGE");
        populations.add(proof.datum.dataPointId);
      }
      const value=safe(proof?.value ?? driver.assumption!.value);
      if (driver.role==="addressable" && !fraction(value)) return refuse("ILLEGAL_SUM");
      if (proof?.eligibility==="residual" || (kind==="energy-commodity-or-service" && proof && driver.role==="count" && !proof.eligibility)) {
        return refuse("ILLEGAL_SUM");
      }
      const sourceCurrency=proof && driver.role==="price" ? unitCurrency(proof.datum) : undefined;
      const unit=proof && sourceCurrency && proof.datum.unit.startsWith(sourceCurrency+"/")
        ? definition.currency+proof.datum.unit.slice(sourceCurrency.length) : proof?.datum.unit;
      return {id:driver.driverId,role:driver.role,value,kind:proof?.trusted ? "source" : "assumption",
        ...(proof ? {unit,basis:proof.datum.valueBasis} : {rationale:driver.assumption!.rationale})};
    });
    checkDriverUnits(drivers,kind,definition.currency.toLowerCase());
    return {id:segment.segmentId,drivers,value:safe(drivers.reduce((amount,driver)=>amount*driver.value,1))};
  });
}

export const selectTam = (top:number|undefined,bottom:number|undefined):{value:number;basis:"top-down"|"bottom-up"} =>
  top===undefined || (bottom!==undefined && bottom<=top) ? {value:bottom ?? 0,basis:"bottom-up"} : {value:top,basis:"top-down"};

export function scenarioValue(scenario:Scenario, top:number|undefined,bottom:number|undefined) {
  const {value,basis}=selectTam(top,bottom);
  const sam=safe(value*scenario.serviceableFraction);
  return {scenarioId:scenario.scenarioId,tamBasis:basis,sam,som:safe(sam*scenario.obtainableShare),horizonYears:scenario.horizonYears,
    notARevenueForecast:true as const};
}

export function calculateSensitivity(segments:CalculatedSegment[], top:number|undefined,scenario:Scenario|undefined,step:number) {
  const present=segments.reduce((sum,segment)=>sum+segment.value,0);
  if (!scenario || !segments.length) return [];
  const base=scenarioValue(scenario,top,present).som;
  if (!(base>0)) return [];
  const percent=(som:number)=>Number(((som/base-1)*100).toFixed(9));
  return segments.flatMap(segment=>segment.drivers.map(driver=>{
    const perturb=(multiplier:number)=>{
      const proposed=Math.max(0,driver.value*multiplier);
      const replacement=driver.role==="addressable" ? Math.min(1,proposed) : proposed;
      const adjusted=segment.drivers.reduce((amount,other)=>amount*(other===driver ? replacement : other.value),1);
      return percent(scenarioValue(scenario,top,Math.max(0,present-segment.value+adjusted)).som);
    };
    return {driverId:driver.id,kind:driver.kind,somDeltaPctDown:perturb(1-step/100),somDeltaPctUp:perturb(1+step/100)};
  })).sort((a,b)=>{
    const influence=(driver:typeof a)=>Math.max(Math.abs(driver.somDeltaPctDown),Math.abs(driver.somDeltaPctUp));
    return influence(b)-influence(a) || (a.kind===b.kind ? a.driverId.localeCompare(b.driverId) : a.kind==="assumption" ? -1 : 1);
  }).slice(0,5);
}

export function verifyNarrativeValues(calculated:{id:string;value:number}[], statements:{id:string;value:number}[]):void {
  const expected=new Map(calculated.map(entry=>[entry.id,entry.value]));
  if (statements.some(statement=>expected.get(statement.id)!==statement.value)) return refuse("NARRATIVE_NUMBER_MISMATCH");
}

export function summarizeSegments(segments:CalculatedSegment[]) {
  return segments.map(segment=>{
    const driverTrace=segment.drivers.map(driver=>driver.value).join("×");
    const derived=driverTrace.split("×").map(Number).reduce((product,factor)=>product*factor,1);
    verifyNarrativeValues([{id:segment.id,value:segment.value}],[{id:segment.id,value:derived}]);
    return {segmentId:segment.id,value:segment.value,driverTrace};
  });
}
