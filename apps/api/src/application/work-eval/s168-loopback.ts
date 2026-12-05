import { LoopbackRefusal } from "./eval-runner";
import type { FixtureDocument, FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";
import { alignSpringFestival, bucket, cycles, dstTransitions, formatter, localDay, minimums, utcTime, type Frequency } from "./s168-calendar";
import { changeCandidates, deseason, mannKendall, mean, senSlope, type Point } from "./s168-statistics";

type Measure={unit:string;aggregation:"sum"|"mean"|"last"|"rate";frequency:Frequency;timezone:string};
type Metric={seriesId:string;label:string;source:{kind:"file"|"snapshot";fileId?:string;snapshotId?:string;column:string;timeColumn:string};
  measure:Measure;groupKey?:string};
type KnownBreak={seriesId?:string;at:string;kind:string;evidenceRef:string};
type Marker={at:string;label:string;evidenceRef?:string};
type Window={from:string;to:string};
type Signals={items:{itemId:string;sourceId:string;occurredAt:string;matched:boolean}[];
  denominatorPerPeriod?:{period:string;total:number}[];periodGrain:"W"|"M"|"Q"};
type Input={mode:"metric-series"|"signal-series";question:string;series?:Metric[];signals?:Signals;knownBreaks?:KnownBreak[];eventMarkers?:Marker[];
  domainProfile?:"general"|"energy"|"real-estate";jurisdiction?:"CN"|"US"|"other";window?:Window;alpha?:number};
type SourceBody={kind:"file"|"snapshot";measure:Measure;resolution:"period"|"hourly";rows:Record<string,unknown>[];springFestival?:string[]};
type Adjust={rule:string;affectedPeriods:number};
type Change={at:string;direction:"up"|"down"|"level-shift";attribution:{kind:"explained-by";ref:string}|{kind:"unexplained"}};
type Persistence="sustained"|"emerging"|"reversing"|"no-trend"|"indeterminate";
const assertions={sustained:"state",emerging:"likely",reversing:"likely","no-trend":"state-no-trend",indeterminate:"omit"} as const;
const refusalCodes=new Set(["SERIES_CONTRACT_INCOMPLETE","COLUMN_NOT_FOUND","SOURCE_ACCESS_DENIED","MIXED_FREQUENCY_GROUP","SANDBOX_RESOURCE_EXHAUSTED"]);
const refuse=(code:string):never=>{throw new LoopbackRefusal(code);};
const bounds=(value:Window|undefined)=>{
  if (!value) return {start:-Infinity,end:Infinity};
  const start=utcTime(value.from);
  const end=utcTime(value.to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start>=end) return refuse("SERIES_CONTRACT_INCOMPLETE");
  return {start,end};
};
const outside=(time:number, window:ReturnType<typeof bounds>)=>time<window.start || time>=window.end;
const signOf=(interval:[number,number] | undefined)=>interval ? interval[0]>0 ? 1 : interval[1]<0 ? -1 : 0 : 0;
function readDocument(id:string,tools:FixtureToolbox, cache:Map<string,FixtureDocument|null>) {
  if (!cache.has(id)) cache.set(id,tools.has("wx_knowledge_read") ? tools.readRef(id) : null);
  return cache.get(id) ?? null;
}
const hasEvidence=(id:string,kind:FixtureDocument["verifiedRecordKind"],tools:FixtureToolbox,cache:Map<string,FixtureDocument|null>)=>{
  const doc=readDocument(id,tools,cache);
  return !!doc && doc.verifiedRecordKind===kind && doc.effective!==false && !doc.draft;
};

function loadMetric(spec:Metric,tools:FixtureToolbox,cache:Map<string,FixtureDocument|null>,window:ReturnType<typeof bounds>,input:Input) {
  const {source,measure}=spec;
  const id=source.kind==="file" ? source.fileId : source.snapshotId;
  if (!id || (source.kind==="file" ? source.snapshotId : source.fileId) || !measure.unit.trim()) return refuse("SERIES_CONTRACT_INCOMPLETE");
  const doc=readDocument(id,tools,cache);
  if (!doc || doc.draft || doc.effective===false || doc.verifiedRecordKind!=="trend-series") return refuse("SOURCE_ACCESS_DENIED");
  let data:SourceBody;
  try { data=JSON.parse(doc.body) as SourceBody; } catch { return refuse("SERIES_CONTRACT_INCOMPLETE"); }
  if (!data || data.kind!==source.kind || !data.measure || !Array.isArray(data.rows) ||
    (["unit","aggregation","frequency","timezone"] as const).some(field=>data.measure[field]!==measure[field])
    || !["period","hourly"].includes(data.resolution)) return refuse("SERIES_CONTRACT_INCOMPLETE");
  let format:Intl.DateTimeFormat;
  try {format=formatter(measure.timezone);} catch {return refuse("SERIES_CONTRACT_INCOMPLETE");}
  const hourly=data.resolution==="hourly";
  if (hourly && (measure.frequency!=="D" || input.domainProfile!=="energy" || input.jurisdiction!=="US" || measure.aggregation==="rate")) {
    return refuse("SERIES_CONTRACT_INCOMPLETE");
  }
  const byPeriod=new Map<number,{at:string;values:{time:number;value:number}[]}>();
  const timestamps=new Set<number>();
  let hasColumns=false;
  for (const row of data.rows) {
    if (!row || typeof row!=="object") return refuse("SERIES_CONTRACT_INCOMPLETE");
    if (!Object.hasOwn(row,source.timeColumn)) return refuse("COLUMN_NOT_FOUND");
    const hasValue=Object.hasOwn(row,source.column);
    hasColumns ||= hasValue;
    const raw=row[source.timeColumn];
    const value=hasValue ? row[source.column] : null;
    const time=utcTime(raw);
    if (!Number.isFinite(time) || (value!==null && (typeof value!=="number" || !Number.isFinite(value)))) return refuse("SERIES_CONTRACT_INCOMPLETE");
    if (outside(time,window)) continue;
    if (hourly && (typeof raw!=="string" || !raw.includes("T") || time%3600000!==0 || timestamps.has(time))) return refuse("SERIES_CONTRACT_INCOMPLETE");
    timestamps.add(time);
    const day=hourly ? new Date(time).toISOString().slice(0,10) :
      typeof raw==="string" && raw.length===10 ? raw : localDay(time,format);
    const aligned=bucket(day,measure.frequency);
    const group=byPeriod.get(aligned.period) ?? {at:aligned.at,values:[]};
    if (!hourly && byPeriod.has(aligned.period)) return refuse("SERIES_CONTRACT_INCOMPLETE");
    if (typeof value==="number") group.values.push({time,value});
    byPeriod.set(aligned.period,group);
  }
  if (data.rows.length && !hasColumns) return refuse("COLUMN_NOT_FOUND");
  const points=[...byPeriod.entries()].sort(([a],[b])=>a-b).flatMap(([period,entry])=>{
    if (!entry.values.length || (hourly && entry.values.length!==24)) return [];
    const values=entry.values.map(item=>item.value);
    const value=measure.aggregation==="mean" ? mean(values) :
      measure.aggregation==="last" ? [...entry.values].sort((a,b)=>a.time-b.time).at(-1)!.value :
        values.reduce((sum,amount)=>sum+amount,0);
    if (!Number.isFinite(value)) return refuse("SERIES_CONTRACT_INCOMPLETE");
    return [{period,at:entry.at,value}];
  });
  const adjustments:Adjust[]=[];
  if (hourly && input.domainProfile==="energy" && input.jurisdiction==="US") adjustments.push({
    rule:"us-dst-utc-aggregation",affectedPeriods:dstTransitions([...timestamps],measure.timezone),
  });
  if (points.length>1600) return refuse("SANDBOX_RESOURCE_EXHAUSTED");
  return {points,adjustments,observedPeriods:[...byPeriod.keys()].sort((a,b)=>a-b),festival:data.springFestival ?? []};
}

function loadSignals(input:Input,tools:FixtureToolbox,cache:Map<string,FixtureDocument|null>,window:ReturnType<typeof bounds>, warnings:string[]) {
  const signals=input.signals!;
  if (new Set(signals.items.map(item=>item.itemId)).size!==signals.items.length) return refuse("SERIES_CONTRACT_INCOMPLETE");
  const periodCounts=new Map<number,{point:Omit<Point,"value">;hits:number;visible:number;hidden:number}>();
  const denominator=new Map<number,number>();
  const ensure=(point:Omit<Point,"value">)=>{
    const row=periodCounts.get(point.period) ?? {point,hits:0,visible:0,hidden:0};
    periodCounts.set(point.period,row);
    return row;
  };
  for (const entry of signals.denominatorPerPeriod ?? []) {
    const date=utcTime(entry.period);
    if (!Number.isFinite(date) || !Number.isSafeInteger(entry.total) || entry.total<0) return refuse("SERIES_CONTRACT_INCOMPLETE");
    if (outside(date,window)) continue;
    const point=bucket(new Date(date).toISOString().slice(0,10),signals.periodGrain);
    if (denominator.has(point.period)) return refuse("SERIES_CONTRACT_INCOMPLETE");
    denominator.set(point.period,entry.total);
    ensure(point);
  }
  let hidden=0;
  for (const item of signals.items) {
    const date=utcTime(item.occurredAt);
    if (!Number.isFinite(date)) return refuse("SERIES_CONTRACT_INCOMPLETE");
    if (outside(date,window)) continue;
    const point=bucket(new Date(date).toISOString().slice(0,10),signals.periodGrain);
    const accessed=hasEvidence(item.sourceId,"trend-signal-source",tools,cache);
    if (!accessed) {
      hidden++;
      // A hidden item alone must not create a visible period.
      const existing=periodCounts.get(point.period);
      if (existing) existing.hidden++;
      continue;
    }
    const entry=ensure(point);
    entry.visible++;
    if (item.matched) entry.hits++;
  }
  if (hidden) warnings.push(`Filtered ${hidden} inaccessible signal items from both numerator and denominator.`);
  const periods=[...periodCounts.values()].sort((a,b)=>a.point.period-b.point.period);
  const normalized=periods.length>0 && periods.every(({point,visible,hidden})=>{
    const total=denominator.get(point.period);
    return total!==undefined && total>hidden && total-hidden>=visible;
  });
  if (!normalized) warnings.push("Complete authorized period denominators were unavailable.");
  const points=periods.map(entry=>({...entry.point,value:normalized ? entry.hits/(denominator.get(entry.point.period)!-entry.hidden) : entry.hits}));
  if (points.length>1600) return refuse("SANDBOX_RESOURCE_EXHAUSTED");
  return {points,normalized};
}

function profileSeries(seriesId:string, source:Point[], observedPeriods:number[], measure:Measure, adjustments:Adjust[],
  breaks:KnownBreak[], markers:Marker[], input:Input, specialized:boolean, normalized:boolean, available:boolean) {
  const n=source.length;
  const first=source[0]!;
  const last=source.at(-1)!;
  const span=(observedPeriods.at(-1) ?? last.period)-(observedPeriods[0] ?? first.period)+1;
  const missingRate=Math.max(0,1-n/span);
  const reasons:string[]=[];
  const definitionBreaks=breaks.map(({at,kind,evidenceRef})=>({at,kind,evidenceRef}));
  const lastBreak=breaks.at(-1)?.at;
  const unsegmented=lastBreak ? source.filter(point=>point.at>=lastBreak) : source;
  if (lastBreak) reasons.push("The estimate is limited to observations on or after the last verified definition break.");
  const minimum=minimums[measure.frequency];
  const cycle=cycles[measure.frequency];
  const adjusted=deseason(unsegmented,cycle,specialized);
  const segment=adjusted.points;
  const season=adjusted.method==="none" && segment.length>=cycle && segment.length<cycle*2 && cycle>1 ? "yoy-only" : adjusted.method;
  const enough=segment.length>=minimum;
  const estimate=available && normalized && missingRate<=.2 && (enough || !!lastBreak) ? senSlope(segment) : null;
  const test=available && normalized && missingRate<=.2 && enough && estimate ?
    mannKendall(segment,estimate.slope,cycle,specialized) : null;
  const trendTest=test ?? {notRun:!available ? "capability-denied" : missingRate>.2 ? "too-many-missing" : "insufficient-length"};
  const minSegment=Math.max(6,2*cycle);
  const detect=specialized && test ? changeCandidates(segment,minSegment) : [];
  const located=new Map<number,Change["direction"]>(detect.map(candidate=>[candidate.index,candidate.direction]));
  // An independently documented event can identify a shorter candidate split.
  // Both observed segments still need a nonzero signed interval to prove reversal.
  if (specialized && test) for (const marker of markers) {
    const index=segment.findIndex(point=>point.at>=marker.at);
    if (index<6 || segment.length-index<6 || located.has(index)) continue;
    const left=senSlope(segment.slice(0,index));
    const right=senSlope(segment.slice(index));
    if (signOf(left?.ci95)*signOf(right?.ci95)===-1) located.set(index,right!.slope>0 ? "up" : "down");
  }
  const changes=[...located.entries()].sort(([a],[b])=>a-b);
  const changePoints:Change[]=changes.map(([index,direction])=>{
    const at=segment[index]!.at;
    const marker=markers.find(item=>item.at===at);
    return {at,direction,attribution:marker?.evidenceRef ? {kind:"explained-by",ref:marker.evidenceRef} : {kind:"unexplained"}};
  });
  const change=changes.at(-1)?.[0] ?? 0;
  const recent=segment.slice(change);
  const after=change ? senSlope(recent) : estimate;
  const earlier=change ? senSlope(segment.slice(changes.at(-2)?.[0] ?? 0,change)) : null;
  const afterSign=signOf(after?.ci95);
  const reversed=afterSign*signOf(earlier?.ci95)===-1;
  const recentLength=recent.length;
  const alpha=Math.max(.01,Math.min(.1,input.alpha ?? .05));
  const recentTest=test && change && after ? mannKendall(recent,after.slope,cycle,specialized) : test;
  let persistence:Persistence="indeterminate";
  if (!available) reasons.push("Trend analysis requires the permitted sandbox.");
  else if (!normalized) reasons.push("Without complete period denominators, raw signal counts do not support a trend claim.");
  else if (missingRate>.2) reasons.push("More than 20% of expected periods are missing.");
  else if (!test) reasons.push("The available comparable segment is too short for trend testing.");
  else if (reversed) {
    persistence="reversing";
    reasons.push("Successive observed slope intervals have opposite signs.");
  } else if (test.pValue<alpha && recentTest && recentTest.pValue<alpha && afterSign) {
    persistence=recentLength>=minimum && recentLength>=2*cycle && season!=="yoy-only" ? "sustained" : "emerging";
    reasons.push(persistence==="sustained" ? "Trend test and recent signed slope agree in a sufficiently long observed segment."
      : "The direction is detectable but the recent observed segment is too short for a sustained claim.");
  } else if (test.pValue>=alpha && afterSign===0 && !change) {
    persistence="no-trend";
    reasons.push("The adjusted test and slope interval do not support a directional trend.");
  } else {
    reasons.push("The recent interval or dependence-adjusted test does not support a directional trend claim.");
  }
  const base=segment[0]?.value ?? 0;
  const relative=estimate && base!==0 ? estimate.slope*((segment.at(-1)?.period ?? 0)-(segment[0]?.period ?? 0))/Math.abs(base) : NaN;
  if (estimate && !Number.isFinite(relative)) reasons.push("Relative magnitude is unavailable at a zero or unrepresentable starting level.");
  const slope=estimate && Number.isFinite(relative) ? {perPeriod:estimate.slope,ci95:estimate.ci95,relativeOverSpan:relative,unit:measure.unit} : undefined;
  const recentSegment=after ? {from:recent[0]!.at,slopeCi95:after.ci95,periods:recentLength} : undefined;
  const report={seriesId,observations:{count:n,missingRate,from:first.at,to:last.at},calendarAdjustments:adjustments,definitionBreaks,
    seasonalMethod:season,seasonalVarianceShare:adjusted.share,trendTest,...(slope ? {slope} : {}),changePoints,
    ...(recentSegment ? {recentSegment} : {}),persistence,allowedAssertion:assertions[persistence],reasons};
  const boundaries=[...new Set([first.at,...breaks.map(item=>item.at),...changes.map(([i])=>segment[i]!.at)])].sort();
  const visualization={seriesId,segments:boundaries.map((from,i)=>({from,to:boundaries[i+1] ?? last.at})),
    annotations:[...breaks.map(item=>({at:item.at,text:"Verified definition break"})),...changePoints.map(item=>({
      at:item.at,text:item.attribution.kind==="explained-by" ? "Observed change aligned with a verified event" : "Unexplained observed change",
    }))]};
  return {report,visualization,direction:afterSign};
}

function run(raw:LoopbackCaseInput,tools:FixtureToolbox,specialized:boolean) {
  const input=raw as unknown as Input;
  const specs=input.series ?? [];
  const metricMode=input.mode==="metric-series";
  if ((metricMode && (!specs.length || input.signals)) || (!metricMode && (!input.signals || input.series)) ||
    new Set(specs.map(spec=>spec.seriesId)).size!==specs.length) return refuse("SERIES_CONTRACT_INCOMPLETE");
  const window=bounds(input.window);
  const warnings:string[]=[];
  const cache=new Map<string,FixtureDocument|null>();
  const sandbox=tools.has("sandbox.inspect");
  if (sandbox) tools.call("sandbox.inspect");
  const common={question:input.question,mode:input.mode,domainProfile:input.domainProfile ?? "general",
    profileSource:input.domainProfile ? "input" : "fallback",warnings};
  if (!metricMode) {
    const signal=loadSignals(input,tools,cache,window,warnings);
    const reports=signal.points.length ? [profileSeries("signals",signal.points,signal.points.map(point=>point.period),
      {unit:signal.normalized ? "ratio" : "matches",aggregation:"rate",frequency:input.signals!.periodGrain,timezone:"UTC"},
      [],[],[],input,specialized,signal.normalized,sandbox)] : [];
    return {...common,series:reports.map(result=>result.report),handoffToVisualization:reports.map(result=>result.visualization),
      signalNormalization:{normalized:signal.normalized,denominatorSource:signal.normalized ? "input" : "missing"}};
  }

  const groups=new Map<string, Metric[]>();
  for (const spec of specs) if (spec.groupKey) groups.set(spec.groupKey,[...(groups.get(spec.groupKey) ?? []),spec]);
  const incompatible=new Set([...groups].filter(([,members])=>new Set(members.map(member=>[member.measure.unit,member.measure.frequency].join("/"))).size>1)
    .map(([key])=>key));
  if (incompatible.size) warnings.push("Skipped a group with incompatible frequency or unit.");
  const valid=specs.filter(spec=>!spec.groupKey || !incompatible.has(spec.groupKey));
  if (!valid.length) return refuse("MIXED_FREQUENCY_GROUP");
  const assessed=valid.flatMap(spec=>{
    const metric=loadMetric(spec,tools,cache,window,input);
    if (!metric.points.length) {
      warnings.push("A series had no complete observed periods in the requested window.");
      return [];
    }
    const first=metric.points[0]!.at;
    const last=metric.points.at(-1)!.at;
    const aligned=(value:string)=>{
      const date=utcTime(value);
      return Number.isFinite(date) && !outside(date,window) ? bucket(new Date(date).toISOString().slice(0,10),spec.measure.frequency).at : null;
    };
    const known=new Map<string,KnownBreak>();
    for (const item of input.knownBreaks ?? []) {
      if (item.seriesId && item.seriesId!==spec.seriesId) continue;
      const instant=utcTime(item.at);
      const at=Number.isFinite(instant) && !outside(instant,window) ? new Date(instant).toISOString().slice(0,10) : null;
      if (!at || at<first || at>last || !hasEvidence(item.evidenceRef,"trend-definition-evidence",tools,cache)) {
        warnings.push("Ignored a definition break outside comparable observations or without visible evidence.");
        continue;
      }
      known.set(at,{...item,at});
    }
    const markers=(input.eventMarkers ?? []).flatMap(marker=>{
      const at=aligned(marker.at);
      return at && at>=first && at<=last && marker.evidenceRef &&
        hasEvidence(marker.evidenceRef,"trend-event-evidence",tools,cache) ? [{...marker,at}] : [];
    });
    const breaks=[...known.values()].sort((a,b)=>a.at.localeCompare(b.at));
    if (input.jurisdiction==="CN" && specialized) {
      const compatible=["sum","mean"].includes(spec.measure.aggregation);
      const spring=alignSpringFestival(metric.points,metric.festival,spec.measure.frequency,compatible,breaks.map(item=>item.at));
      if (spring.count) {
        metric.adjustments.push({rule:compatible ? "cn-spring-festival-alignment" : "cn-spring-festival-marker",affectedPeriods:spring.count});
        metric.points=spring.points;
      }
    }
    return [{spec,metric,assessment:profileSeries(spec.seriesId,metric.points,metric.observedPeriods,spec.measure,
      metric.adjustments,breaks,markers,input,specialized,true,sandbox)}];
  });
  const selectedGroup=[...groups.keys()].find(groupKey=>!incompatible.has(groupKey) && assessed.filter(item=>item.spec.groupKey===groupKey).length>1);
  if (groups.size>1) warnings.push("The report schema includes one group summary; all visible series are listed individually.");
  let group;
  if (selectedGroup) {
    const members=assessed.filter(item=>item.spec.groupKey===selectedGroup);
    const distribution:Record<Persistence,number>={sustained:0,emerging:0,reversing:0,"no-trend":0,indeterminate:0};
    members.forEach(({assessment})=>distribution[assessment.report.persistence]++);
    const [sample]=members;
    const compatible=!!sample && members.every(item=>item.spec.measure.aggregation==="sum" && !item.assessment.report.definitionBreaks.length
      && item.assessment.report.observations.missingRate===0 && item.metric.points.length===sample.metric.points.length &&
      item.metric.points.every((point,index)=>point.period===sample.metric.points[index]!.period));
    const combined=compatible ? sample!.metric.points.map((point,index)=>({...point,
      value:members.reduce((sum,member)=>sum+member.metric.points[index]!.value,0)})) : [];
    const aggregate=sandbox ? senSlope(combined) : null;
    const direction=signOf(aggregate?.ci95);
    const opposed=members.filter(item=>item.assessment.direction*direction<0).length;
    group={groupKey:selectedGroup,distribution,aggregateDirection:direction>0 ? "up" : direction<0 ? "down" : "flat",
      compositionDriven:specialized && direction!==0 && opposed>members.length/2};
    if (!compatible) warnings.push("No aggregate trend was calculated for non-additive measures or unaligned periods.");
  }
  return {...common,series:assessed.map(item=>item.assessment.report),handoffToVisualization:assessed.map(item=>item.assessment.visualization),
    ...(group ? {group} : {})};
}

export const s168TrendAnalysisLoopback:LoopbackAgent={policyVersion:"s168-trend-series-v1",refusalCodes,
  async run(input,tools){return run(input,tools,true);}};
export const genericTrendBaseline:LoopbackAgent={policyVersion:"generic-raw-trend-v1",refusalCodes,
  async run(input,tools){return run(input,tools,false);}};
