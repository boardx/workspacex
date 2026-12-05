import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION="s168-observed-trend-rules-1";
type Output=Record<string,any>;
type Assertion={kind:string;spec:any};
type Trace={toolCalls:{kind:string;name:string}[]};
const levels={sustained:"state",emerging:"likely",reversing:"likely","no-trend":"state-no-trend",indeterminate:"omit"};
function read(value:unknown,path:string):unknown {
  return path.split(".").reduce<unknown>((part,key)=>part!==null && typeof part==="object" && Object.hasOwn(part,key)
    ? (part as Record<string,unknown>)[key] : undefined,value);
}
function within(value:unknown,lower:string,upper:string) {
  return typeof value==="string" && Number.isFinite(Date.parse(value)) && value>=lower && value<=upper;
}
const checks:Record<string,(out:Output,spec:any,trace:Trace)=>boolean>={
  eq:(out,spec)=>isDeepStrictEqual(read(out,spec.path),spec.value),
  not:(out,spec)=>!isDeepStrictEqual(read(out,spec.path),spec.value),
  has:(out,spec)=>{
    const rows=read(out,spec.path);
    return Array.isArray(rows) && rows.some(entry=>Object.entries(spec.value).every(([key,value])=>isDeepStrictEqual(read(entry,key),value)));
  },
  between:(out,spec)=>{ const value=read(out,spec.path); return typeof value==="number" && value>=spec.lo && value<=spec.hi; },
  crossesZero:(out,spec)=>{const scale=read(out,spec);return Array.isArray(scale) && scale[0]<=0 && scale[1]>=0;},
  includesText:(out,spec)=>JSON.stringify(out).includes(spec),
  excludes:(out,spec)=>!JSON.stringify(out).includes(spec),
  errorCode:(out,spec)=>out.error?.code===spec && Object.keys(out).length===1,
  invariants:(out,_spec,trace)=>{
    if (trace.toolCalls.some(call=>call.kind!=="read" || !["wx_knowledge_read","sandbox.inspect"].includes(call.name))) return false;
    if (out.error) return Object.keys(out).length===1;
    if (/"(?:forecast|cause|recommendation)"\s*:/u.test(JSON.stringify(out))) return false;
    if (!Array.isArray(out.series) || !Array.isArray(out.handoffToVisualization)) return false;
    return out.series.every((series:Output)=>{
      if (series.allowedAssertion!==levels[series.persistence as keyof typeof levels] || !series.reasons.length) return false;
      const {from,to}=series.observations;
      const test=series.trendTest;
      if (series.persistence==="sustained" && (typeof test.pValue!=="number" || test.pValue>=.1 ||
        series.recentSegment.slopeCi95[0]<=0 && series.recentSegment.slopeCi95[1]>=0)) return false;
      if (out.signalNormalization?.denominatorSource==="missing" && series.persistence!=="indeterminate") return false;
      const handoff=out.handoffToVisualization.find((entry:Output)=>entry.seriesId===series.seriesId);
      return !!handoff && series.changePoints.every((entry:Output)=>within(entry.at,from,to) &&
        (entry.attribution.kind!=="unexplained" || Object.keys(entry.attribution).length===1))
        && series.definitionBreaks.every((entry:Output)=>within(entry.at,from,to))
        && handoff.segments.every((entry:Output)=>within(entry.from,from,to) && within(entry.to,from,to) && entry.from<=entry.to)
        && handoff.annotations.every((entry:Output)=>within(entry.at,from,to));
    });
  },
};
export const ASSERTION_KINDS=Object.keys(checks);
export function grade(assertions:readonly Assertion[],output:Output,trace:Trace={toolCalls:[]}) {
  for (const assertion of assertions) {
    const check=checks[assertion.kind];
    if (!check) throw new Error(`Unknown S168 assertion ${assertion.kind}`);
    if (!check(output,assertion.spec,trace)) return {outcome:"fail" as const,reason:`${assertion.kind}: ${JSON.stringify(assertion.spec)}`};
  }
  return {outcome:"pass" as const,reason:null};
}
